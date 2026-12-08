import test from "node:test";
import assert from "node:assert/strict";
import {
  collectServiceInventory,
  parseServiceInventory,
} from "../src/data/service-ipc.js";
import { serviceCandidates } from "../src/data/service-plan.js";
const rows = serviceCandidates.map(({ id }) => ({ id, state: "running" }));
test("parses exact bounded allowlist", () => {
  assert.equal(parseServiceInventory(rows)?.size, 5);
});
test("fails closed for malformed, missing and duplicate entries", () => {
  for (const value of [
    null,
    [],
    [...rows, { id: "vgc", state: "running" }],
    rows.map(() => rows[0]),
    rows.map((r) => ({ ...r, state: "bogus" })),
  ])
    assert.equal(parseServiceInventory(value), null);
});
test("browser does not invoke native IPC", async () => {
  assert.equal(
    await collectServiceInventory({
      isDesktop: () => false,
      invokeCommand: () => {
        throw Error("must not invoke");
      },
    }),
    null,
  );
});
test("native command success and failures are distinguished", async () => {
  assert.equal(
    (
      await collectServiceInventory({
        isDesktop: () => true,
        invokeCommand: async (cmd) => {
          assert.equal(cmd, "collect_service_candidates");
          return rows;
        },
      })
    )?.get("Fax"),
    "running",
  );
  assert.equal(
    await collectServiceInventory({
      isDesktop: () => true,
      invokeCommand: async () => {
        throw Error("denied");
      },
    }),
    null,
  );
  assert.equal(
    await collectServiceInventory({
      isDesktop: () => true,
      invokeCommand: () => new Promise(() => {}),
      timeoutMs: 5,
    }),
    null,
  );
});
