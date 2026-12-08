import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { collectMemoryState } from "../src/data/memory-ipc.js";
import {
  collectServiceInventory,
  parseServiceInventory,
} from "../src/data/service-ipc.js";
import { unavailableState } from "../src/data/state.js";
import { escapeHtml } from "../src/ui.js";
import { serviceCandidates } from "../src/data/service-plan.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const readJson = (path) => JSON.parse(read(path));

const tauriConfig = readJson("../src-tauri/tauri.conf.json");
const capability = readJson("../src-tauri/capabilities/memory-snapshot.json");
const buildRs = read("../src-tauri/build.rs");
const mainRs = read("../src-tauri/src/main.rs");
const commandsRs = read("../src-tauri/src/commands.rs");
const cargoToml = read("../src-tauri/Cargo.toml");
const memoryIpc = read("../src/data/memory-ipc.js");
const serviceIpc = read("../src/data/service-ipc.js");

test("Tauri main window is local-only with explicit narrow capability", () => {
  assert.equal(tauriConfig.app.withGlobalTauri, false);
  assert.deepEqual(tauriConfig.app.security.capabilities, ["memory-snapshot"]);
  assert.equal(tauriConfig.build.devUrl, "http://127.0.0.1:5173");
  assert.equal(tauriConfig.app.windows.length, 1);
  const [mainWindow] = tauriConfig.app.windows;
  assert.equal(mainWindow.label, "main");
  assert.equal(mainWindow.url, undefined);
  assert.equal("remote" in tauriConfig.app, false);

  assert.equal(capability.identifier, "memory-snapshot");
  assert.equal(capability.local, true);
  assert.deepEqual(capability.windows, ["main"]);
  assert.deepEqual(capability.permissions, [
    "allow-collect-system-snapshot",
    "allow-collect-service-candidates",
  ]);
  assert.equal("remote" in capability, false);
});

test("desktop IPC surface exposes only the two read-only commands", () => {
  assert.match(
    buildRs,
    /\.commands\(&\["collect_system_snapshot", "collect_service_candidates"\]\)/,
  );
  assert.match(mainRs, /commands::collect_system_snapshot/);
  assert.match(mainRs, /commands::collect_service_candidates/);
  assert.doesNotMatch(mainRs, /plugin|shell|fs|dialog|http|clipboard/);

  // Command handlers are argument-free and return only snapshot/service data.
  assert.match(
    commandsRs,
    /pub async fn collect_system_snapshot\(\) -> Result<SystemSnapshotV1, SnapshotError>/,
  );
  assert.match(
    commandsRs,
    /pub async fn collect_service_candidates\(\s*\) -> Result<Option<Vec<krz_telemetry::services::ServiceObservation>>, SnapshotError>/,
  );
  assert.doesNotMatch(commandsRs, /\bpath\b|\burl\b|\bcommand\b\s*:/i);
  assert.doesNotMatch(
    commandsRs,
    /std::process|Command::new|tauri_plugin_shell/,
  );
});

test("Tauri dependencies do not include shell/filesystem/remote IPC plugins", () => {
  assert.doesNotMatch(cargoToml, /tauri-plugin-shell/);
  assert.doesNotMatch(cargoToml, /tauri-plugin-fs/);
  assert.doesNotMatch(cargoToml, /tauri-plugin-http/);
  assert.doesNotMatch(cargoToml, /tauri-plugin-dialog/);
  assert.doesNotMatch(cargoToml, /tauri-plugin-process/);
  // Keep the shell minimal and avoid enabling broad default features.
  assert.match(cargoToml, /default-features = false/);
});

test("frontend IPC callers use fixed command names and never expose raw errors", async () => {
  assert.match(memoryIpc, /invokeCommand\("collect_system_snapshot"\)/);
  assert.doesNotMatch(memoryIpc, /invokeCommand\([^"']/);
  assert.match(serviceIpc, /invokeCommand\("collect_service_candidates"\)/);
  assert.doesNotMatch(serviceIpc, /invokeCommand\([^"']/);

  for (const error of [
    { code: "GPU_API", message: "<script>private</script>", hresult: -1 },
    { code: "WINDOWS_API", win32Code: 5, detail: "C:\\Users\\secret" },
    "C:\\secret\\path",
    new Error("private stack/path"),
  ]) {
    const state = await collectMemoryState({
      isDesktop: () => true,
      invokeCommand: async () => {
        throw error;
      },
    });
    assert.equal(state.source, "unavailable");
    assert.deepEqual(state.hardware, unavailableState().hardware);
    assert.doesNotMatch(
      state.memoryTelemetry?.message ?? "",
      /private|script|stack|C:\\|secret/i,
    );
  }
});

test("forged/invalid memory snapshot payloads fail closed", async () => {
  const valid = {
    schemaVersion: 1,
    collectedAt: "2026-10-07T12:00:00.000Z",
    memory: {
      totalBytes: 16,
      availableBytes: 4,
      usedBytes: 12,
      usagePercent: 75,
    },
  };
  for (const response of [
    { ...valid, extra: "field" },
    { ...valid, schemaVersion: "1" },
    { ...valid, collectedAt: "not-a-date" },
    { ...valid, memory: { ...valid.memory, totalBytes: "16" } },
    { ...valid, memory: { ...valid.memory, __proto__: { polluted: true } } },
    {
      schemaVersion: 1,
      collectedAt: valid.collectedAt,
      memory: null,
      cpu: {
        model: "x",
        logicalCoreCount: 1,
        physicalCoreCount: 2,
        usagePercent: 1,
        sampleDurationMs: 1,
      },
    },
  ]) {
    const state = await collectMemoryState({
      isDesktop: () => true,
      invokeCommand: async () => response,
    });
    assert.equal(state.memoryTelemetry?.status, "error");
    assert.equal(
      state.memoryTelemetry?.message,
      "The native snapshot failed validation.",
    );
    assert.deepEqual(state.hardware, unavailableState().hardware);
  }
});

test("service inventory parsing fails closed for forged or unsafe payloads", () => {
  const valid = serviceCandidates.map(({ id }) => ({ id, state: "running" }));
  for (const value of [
    null,
    {},
    "running",
    [{ id: "../Fax", state: "running" }],
    [{ id: "Fax", state: "running", extra: true }],
    valid.map((row) =>
      row.id === "Fax" ? { ...row, id: "C:\\Windows" } : row,
    ),
    valid.map((row) =>
      row.id === "Fax" ? { ...row, state: "rm -rf /" } : row,
    ),
    [...valid, { id: "Fax", state: "running" }],
  ]) {
    assert.equal(parseServiceInventory(value), null);
  }

  assert.notEqual(parseServiceInventory(valid), null);
});

test("service inventory IPC returns null on timeout, malformed data, or errors", async () => {
  for (const invokeCommand of [
    async () => "not-json-shape",
    async () => [{ id: "Fax", state: "running" }], // incomplete allowlist
    async () => {
      throw new Error("private");
    },
    () => new Promise(() => {}),
  ]) {
    const result = await collectServiceInventory({
      isDesktop: () => true,
      invokeCommand,
      timeoutMs: 5,
    });
    assert.equal(result, null);
  }
});

test("HTML escaping neutralizes script/style injection in interpolated strings", () => {
  const payload = `<img src=x onerror=alert(1)>&"'</style><script>alert(1)</script>`;
  const escaped = escapeHtml(payload);
  assert.equal(
    escaped,
    "&lt;img src=x onerror=alert(1)&gt;&amp;&quot;&#39;&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
  );
  assert.doesNotMatch(escaped, /<|>|"|'/);
});

test("production CSP and dev CSP are present (weaknesses documented separately)", () => {
  const csp = tauriConfig.app.security.csp;
  const devCsp = tauriConfig.app.security.devCsp;
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost/);
  assert.match(csp, /img-src 'self'/);
  assert.match(csp, /style-src 'self' 'unsafe-inline'/);
  assert.match(devCsp, /script-src 'self' 'unsafe-eval'/);
  // Evidence for the security review: production connect-src is broader than local-only IPC.
  // The bare scheme sources (`http:` / `https:`) allow outbound connections to any remote origin.
  const connectSrc = csp.match(/connect-src[^;]*/)?.[0] ?? "";
  assert.match(connectSrc, /(^|\s)http:(\s|$)/);
  assert.match(connectSrc, /(^|\s)https:(\s|$)/);
  // Documented weakness: style-src allows unsafe-inline (no nonce/hash).
  assert.match(csp, /style-src[^;]*'unsafe-inline'/);
  // Dev-only relaxation stays isolated to devCsp.
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.doesNotMatch(csp, /127\.0\.0\.1:5173/);
});
