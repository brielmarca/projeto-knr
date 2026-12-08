import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectGameDetails,
  detectGames,
  hasValidatedIdentity,
} from "../src/data/game-detection.js";

const native = (...names) => ({
  source: "native",
  processes: names.map((name, pid) => ({ name, pid, workingSetBytes: 0 })),
});
const statuses = (state) => detectGames(state).map(({ status }) => status);

test("roadmap names yield one candidate per profile in roadmap order", () => {
  const state = native(
    "CS2.EXE",
    "cs2.exe",
    "fortniteclient-WIN64-shipping.Exe",
    "Valorant-Win64-Shipping.exe",
  );
  assert.deepEqual(detectGames(state), [
    { id: "valorant", title: "VALORANT", status: "candidate" },
    { id: "fortnite", title: "Fortnite", status: "candidate" },
    { id: "cs2", title: "Counter-Strike 2", status: "candidate" },
  ]);
});

test("only the full ASCII name counts, independently for each profile", () => {
  const state = native(
    "VALORANT.exe",
    "FortniteClient-Win64-Shipping.exe.bak",
    "C:\\Games\\cs2.exe",
    " cs2.exe",
    "cs2.exe\n",
    "csgo.exe",
    "mycs2.exe",
    "cs2.exe.exe",
    "cſ2.exe",
    "ｃｓ２.exe",
  );
  assert.deepEqual(statuses(state), Array(3).fill("not-observed"));
  assert.deepEqual(statuses(native("cs2.exe")), [
    "not-observed",
    "not-observed",
    "candidate",
  ]);
});

test("an empty native list differs from missing or non-native telemetry", () => {
  assert.deepEqual(statuses(native()), Array(3).fill("not-observed"));
  for (const state of [
    { source: "native" },
    { source: "native", processes: null },
    { ...native("cs2.exe"), source: "mock" },
    { ...native("cs2.exe"), source: "unavailable" },
  ]) {
    assert.deepEqual(statuses(state), Array(3).fill("unavailable"));
  }
});

test("detail model exposes the watched executable and always leaves match unknown", () => {
  assert.deepEqual(detectGameDetails(native("CS2.EXE")), [
    {
      id: "valorant",
      title: "VALORANT",
      executable: "VALORANT-Win64-Shipping.exe",
      status: "not-observed",
      activeMatch: "unknown",
    },
    {
      id: "fortnite",
      title: "Fortnite",
      executable: "FortniteClient-Win64-Shipping.exe",
      status: "not-observed",
      activeMatch: "unknown",
    },
    {
      id: "cs2",
      title: "Counter-Strike 2",
      executable: "cs2.exe",
      status: "candidate",
      activeMatch: "unknown",
    },
  ]);
});

test("a name match never becomes verified without validated identity evidence", () => {
  const state = native("cs2.exe");
  state.processes[0] = {
    ...state.processes[0],
    path: "C:\\Games\\cs2.exe",
    signer: "Valve",
    activeMatch: true,
  };
  const cs2 = detectGameDetails(state).find(({ id }) => id === "cs2");
  assert.equal(cs2?.status, "candidate");
  assert.equal(cs2?.activeMatch, "unknown");
  assert.ok(
    detectGameDetails(state).every(({ status }) => status !== "verified"),
  );
});

test("duplicate process names and input order cannot duplicate or reorder cards", () => {
  const first = detectGameDetails(
    native(
      "CS2.EXE",
      "cs2.exe",
      "Valorant-Win64-Shipping.exe",
      "FortniteClient-Win64-Shipping.exe",
      "cs2.exe",
    ),
  );
  const second = detectGameDetails({
    ...native(
      "FortniteClient-Win64-Shipping.exe",
      "cs2.exe",
      "Valorant-Win64-Shipping.exe",
    ),
  });
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.map(({ id, status }) => [id, status]),
    [
      ["valorant", "candidate"],
      ["fortnite", "candidate"],
      ["cs2", "candidate"],
    ],
  );
});

test("malformed process telemetry cannot fabricate a match", () => {
  for (const processes of ["cs2.exe", {}]) {
    const state = { source: "native", processes };
    assert.ok(
      detectGameDetails(state).every(
        ({ status, activeMatch }) =>
          status === "unavailable" && activeMatch === "unknown",
      ),
    );
  }
  for (const processes of [
    [null],
    [{ name: 42, pid: 1, workingSetBytes: 0 }],
  ]) {
    const state = { source: "native", processes };
    assert.ok(
      detectGameDetails(state).every(
        ({ status, activeMatch }) =>
          status === "not-observed" && activeMatch === "unknown",
      ),
    );
  }
});

test("uppercase ASCII names with I stay detectable without locale folding", () => {
  assert.deepEqual(
    statuses(
      native(
        "VALORANT-WIN64-SHIPPING.EXE",
        "FORTNITECLIENT-WIN64-SHIPPING.EXE",
        "CS2.EXE",
      ),
    ),
    ["candidate", "candidate", "candidate"],
  );
});

test("unicode ligatures, dotless i and fullwidth names are not candidates", () => {
  const state = native(
    "VALORANT-Win64-Shﬁpping.exe",
    "FortniteClient-Win64-Shipıng.exe",
    "ＣＳ２.EXE",
    "сs2.exe",
  );
  assert.deepEqual(statuses(state), Array(3).fill("not-observed"));
  assert.ok(
    detectGameDetails(state).every(
      ({ activeMatch }) => activeMatch === "unknown",
    ),
  );
});

test("crafted identity-like fields cannot verify any profile", () => {
  const executables = [
    "VALORANT-Win64-Shipping.exe",
    "FortniteClient-Win64-Shipping.exe",
    "cs2.exe",
  ];
  for (const executable of executables) {
    for (const patch of [
      { path: `C:\\Games\\${executable}`, signer: "Publisher" },
      { activeMatch: true },
      { verified: true },
      { identityVerified: true },
      { kind: "executable-identity" },
    ]) {
      const state = native("observer.exe", executable);
      state.processes[1] = { ...state.processes[1], ...patch };
      Object.assign(state, patch);
      assert.deepEqual(
        detectGameDetails(state).map(({ status, activeMatch }) => [
          status,
          activeMatch,
        ]),
        executables.map((name) => [
          name === executable ? "candidate" : "not-observed",
          "unknown",
        ]),
      );
      assert.ok(
        detectGames(state).every(({ status }) => status !== "verified"),
      );
    }
  }
});

test("validated identity evidence verifies only its own process and never a match", () => {
  const state = native("observer.exe", "cs2.exe");
  const evidence = {
    source: "native",
    kind: "executable-identity",
    pid: 1,
    executable: "CS2.EXE",
  };
  const details = detectGameDetails(state, evidence);
  assert.deepEqual(
    details.map(({ id, status }) => [id, status]),
    [
      ["valorant", "not-observed"],
      ["fortnite", "not-observed"],
      ["cs2", "verified"],
    ],
  );
  assert.ok(details.every(({ activeMatch }) => activeMatch === "unknown"));
  assert.ok(
    detectGames(state).every(({ status }) => status !== "verified"),
    "the evidence-free compatibility view stays candidate-only",
  );
});

test("identity evidence requires the exact validated shape, PID and name", () => {
  const process = { pid: 7, name: "cs2.exe", workingSetBytes: 0 };
  const evidence = {
    source: "native",
    kind: "executable-identity",
    pid: 7,
    executable: "CS2.EXE",
  };
  assert.equal(hasValidatedIdentity(process, "cs2.exe", evidence), true);
  for (const invalid of [
    null,
    "cs2.exe",
    [],
    {},
    { ...evidence, pid: 8 },
    { ...evidence, pid: 0 },
    { ...evidence, kind: "name-match" },
    { ...evidence, source: "mock" },
    { ...evidence, extra: true },
    { ...evidence, executable: "cs2.exe.exe" },
    { ...evidence, executable: "CS2" },
    Object.create(evidence),
  ]) {
    assert.equal(hasValidatedIdentity(process, "cs2.exe", invalid), false);
  }
  assert.equal(
    hasValidatedIdentity({ ...process, pid: 8 }, "cs2.exe", evidence),
    false,
  );
  assert.equal(hasValidatedIdentity(undefined, "cs2.exe", evidence), false);
});

test("inherited names cannot fabricate a match", () => {
  const inherited = Object.create({ name: "cs2.exe" });
  inherited.pid = 4;
  inherited.workingSetBytes = 0;
  for (const processes of [[undefined, null, { name: "" }, inherited]]) {
    assert.ok(
      detectGameDetails({ source: "native", processes }).every(
        ({ status, activeMatch }) =>
          status === "not-observed" && activeMatch === "unknown",
      ),
    );
  }
});

test("detail fields stay fixed and truthful for empty and unavailable telemetry", () => {
  for (const [state, expected] of [
    [{ source: "unavailable" }, "unavailable"],
    [native(), "not-observed"],
  ]) {
    assert.equal(detectGameDetails(state).length, 3);
    for (const game of detectGameDetails(state)) {
      assert.equal(game.status, expected);
      assert.equal(game.activeMatch, "unknown");
      assert.ok(game.id);
      assert.ok(game.title);
      assert.ok(game.executable);
    }
  }
});
