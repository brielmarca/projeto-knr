import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessDiagnostics,
  DIAGNOSTIC_THRESHOLDS,
} from "../src/data/diagnostics.js";

/** Complete native state shape, including fields the assessment must ignore. */
function baseState() {
  return {
    source: "native",
    cpu: {
      model: "Example CPU",
      physicalCoreCount: 4,
      logicalCoreCount: 8,
      usagePercent: 30,
      sampleDurationMs: 250,
    },
    storage: {
      volume: "C:",
      totalBytes: 1000,
      freeBytes: 250,
      usedBytes: 750,
      freePercent: 25,
    },
    gpus: [
      {
        name: "Example GPU",
        manufacturer: "Example",
        vramBytes: 8 * 1024 ** 3,
      },
    ],
    processes: [{ pid: 4, name: "cs2.exe", workingSetBytes: 1024 }],
    hardware: [
      { label: "CPU", name: "Example CPU", value: "", detail: "", percent: 30 },
      { label: "GPU", name: "Example GPU", value: "", detail: "", percent: 1 },
      {
        label: "Memory",
        name: "Physical memory",
        value: "",
        detail: "",
        percent: 40,
      },
      { label: "Storage", name: "C:", value: "", detail: "", percent: 25 },
      { label: "Network", name: "", value: "", detail: "", percent: null },
    ],
    memoryTelemetry: {
      status: "ready",
      message: "One-time startup snapshot.",
      collectedAt: "2026-10-07T12:00:00.000Z",
    },
    impacts: ["—", "—", "—"],
    audit: "",
    findings: "",
    restore: "Not verified",
    results: [],
  };
}

test("native measurements come from snapshot fields with explicit levels", () => {
  const report = assessDiagnostics(baseState());
  assert.equal(report.source, "native");
  assert.deepEqual(report.thresholds, DIAGNOSTIC_THRESHOLDS);
  assert.deepEqual(
    [report.cpu.status, report.cpu.reason, report.cpu.value, report.cpu.level],
    ["measured", "native", 30, "normal"],
  );
  assert.deepEqual(
    [
      report.memory.status,
      report.memory.reason,
      report.memory.value,
      report.memory.level,
    ],
    ["measured", "native", 40, "normal"],
  );
  assert.deepEqual(
    [
      report.storage.status,
      report.storage.reason,
      report.storage.freePercent,
      report.storage.freeBytes,
      report.storage.level,
    ],
    ["measured", "native", 25, 250, "adequate"],
  );
});

test("levels come from snapshot fields, not display metrics", () => {
  const state = baseState();
  state.cpu.usagePercent = 12;
  state.storage.freePercent = 60;
  state.hardware[0].percent = 99;
  state.hardware[2].percent = 13;
  state.hardware[3].percent = 1;
  const report = assessDiagnostics(state);
  assert.deepEqual(
    [
      report.cpu.value,
      report.cpu.level,
      report.memory.value,
      report.memory.level,
      report.storage.freePercent,
      report.storage.level,
    ],
    [12, "normal", 13, "normal", 60, "adequate"],
  );
});

test("CPU and memory levels switch at the documented inclusive thresholds", () => {
  const t = DIAGNOSTIC_THRESHOLDS;
  for (const [usagePercent, level] of [
    [0, "normal"],
    [t.cpuElevatedPercent - 0.1, "normal"],
    [t.cpuElevatedPercent, "elevated"],
    [t.cpuHighPercent - 0.1, "elevated"],
    [t.cpuHighPercent, "high"],
    [100, "high"],
  ]) {
    const state = baseState();
    state.cpu.usagePercent = usagePercent;
    const { cpu } = assessDiagnostics(state);
    assert.equal(cpu.value, usagePercent);
    assert.equal(cpu.level, level);
  }
  for (const [usagePercent, level] of [
    [0, "normal"],
    [t.memoryElevatedPercent - 0.1, "normal"],
    [t.memoryElevatedPercent, "elevated"],
    [t.memoryHighPercent - 0.1, "elevated"],
    [t.memoryHighPercent, "high"],
    [100, "high"],
  ]) {
    const state = baseState();
    state.hardware[2].percent = usagePercent;
    const { memory } = assessDiagnostics(state);
    assert.equal(memory.value, usagePercent);
    assert.equal(memory.level, level);
  }
});

test("disk free capacity uses free percent, and zero bytes is a measurement", () => {
  const t = DIAGNOSTIC_THRESHOLDS;
  for (const [freePercent, level] of [
    [100, "adequate"],
    [t.storageFreeLowPercent + 0.1, "adequate"],
    [t.storageFreeLowPercent, "low"],
    [t.storageFreeCriticalPercent + 0.1, "low"],
    [t.storageFreeCriticalPercent, "critical"],
    [0, "critical"],
  ]) {
    const state = baseState();
    state.storage.freePercent = freePercent;
    const { storage } = assessDiagnostics(state);
    assert.equal(storage.freePercent, freePercent);
    assert.equal(storage.level, level);
  }
  const state = baseState();
  state.storage = {
    ...state.storage,
    freeBytes: 0,
    usedBytes: state.storage.totalBytes,
    freePercent: 0,
  };
  const { storage } = assessDiagnostics(state);
  assert.equal(storage.status, "measured");
  assert.equal(storage.freeBytes, 0);
  assert.equal(storage.level, "critical");

  const missingBytes = baseState();
  missingBytes.storage.freeBytes = null;
  const partial = assessDiagnostics(missingBytes).storage;
  assert.equal(partial.status, "measured");
  assert.equal(partial.freeBytes, null);
  assert.equal(partial.level, "adequate");

  for (const freeBytes of [-1, 1.5, NaN, Infinity, "250", null, undefined]) {
    const state = baseState();
    state.storage.freeBytes = freeBytes;
    const report = assessDiagnostics(state).storage;
    assert.equal(report.status, "measured");
    assert.equal(report.freeBytes, null);
  }
  const inheritedBytes = Object.create({ freeBytes: 250 });
  inheritedBytes.freePercent = 25;
  const inherited = baseState();
  inherited.storage = inheritedBytes;
  assert.equal(assessDiagnostics(inherited).storage.freeBytes, null);
  assert.equal(Object.isFrozen(DIAGNOSTIC_THRESHOLDS), true);
});

test("invalid, missing and inherited telemetry stays unavailable and unknown", () => {
  for (const cpu of [
    null,
    undefined,
    {},
    { usagePercent: -1 },
    { usagePercent: 101 },
    { usagePercent: NaN },
    { usagePercent: Infinity },
    { usagePercent: "70" },
    Object.create({ usagePercent: 70 }),
  ]) {
    const state = baseState();
    state.cpu = cpu;
    const report = assessDiagnostics(state);
    assert.deepEqual(
      [
        report.cpu.status,
        report.cpu.reason,
        report.cpu.value,
        report.cpu.level,
      ],
      ["unavailable", "missing", null, "unknown"],
    );
    assert.equal(report.memory.status, "measured");
  }

  for (const patch of [
    { memoryTelemetry: null },
    { memoryTelemetry: { status: "unavailable" } },
    { memoryTelemetry: { status: "error" } },
    { memoryTelemetry: { status: "loading" } },
  ]) {
    const state = baseState();
    Object.assign(state, patch);
    const report = assessDiagnostics(state);
    assert.deepEqual(
      [
        report.memory.status,
        report.memory.reason,
        report.memory.value,
        report.memory.level,
      ],
      ["unavailable", "missing", null, "unknown"],
    );
    assert.equal(report.cpu.status, "measured");
  }

  const noMemoryMetric = baseState();
  noMemoryMetric.hardware = noMemoryMetric.hardware.filter(
    (metric) => metric.label !== "Memory",
  );
  assert.equal(assessDiagnostics(noMemoryMetric).memory.status, "unavailable");

  const inheritedPercent = Object.create({ percent: 40 });
  inheritedPercent.label = "Memory";
  for (const percent of [null, NaN, -1, 101, "40", inheritedPercent]) {
    const state = baseState();
    state.hardware[2] =
      typeof percent === "object" ? percent : { ...state.hardware[2], percent };
    const { memory } = assessDiagnostics(state);
    assert.equal(memory.status, "unavailable");
    assert.equal(memory.value, null);
    assert.equal(memory.level, "unknown");
  }

  for (const storage of [
    null,
    undefined,
    { freePercent: NaN },
    { freePercent: 101 },
    { freePercent: -1 },
    { freePercent: "25" },
    Object.create({ freePercent: 25 }),
  ]) {
    const state = baseState();
    state.storage = storage;
    const report = assessDiagnostics(state);
    assert.deepEqual(
      [
        report.storage.status,
        report.storage.reason,
        report.storage.freePercent,
        report.storage.freeBytes,
        report.storage.level,
      ],
      ["unavailable", "missing", null, null, "unknown"],
    );
    assert.equal(report.memory.status, "measured");
  }
});

test("mock and disconnected sources never present values as measurements", () => {
  const mock = assessDiagnostics({ ...baseState(), source: "mock" });
  for (const field of [mock.cpu, mock.memory, mock.storage]) {
    assert.equal(field.status, "unavailable");
    assert.equal(field.reason, "mock");
    assert.equal(field.level, "unknown");
  }
  assert.equal(mock.cpu.value, null);
  assert.equal(mock.memory.value, null);
  assert.equal(mock.storage.freePercent, null);
  assert.equal(mock.storage.freeBytes, null);
  assert.equal(mock.gpus.status, "unavailable");
  assert.equal(mock.gpus.count, null);
  assert.equal(mock.gpus.vramBytes, null);
  assert.equal(mock.processes.status, "unavailable");
  assert.equal(mock.processes.count, null);

  const disconnected = { ...baseState(), source: "unavailable" };
  const report = assessDiagnostics(disconnected);
  for (const field of [
    report.cpu,
    report.memory,
    report.storage,
    report.gpus,
    report.processes,
  ]) {
    assert.equal(field.reason, "not-connected");
  }
  assert.equal(report.source, "unavailable");
});

test("GPU capacity and process presence are descriptive, never bottleneck proof", () => {
  const state = baseState();
  state.gpus = [
    { name: "A", manufacturer: "A", vramBytes: 1024 },
    { name: "B", manufacturer: null, vramBytes: null },
  ];
  state.processes = [];
  const report = assessDiagnostics(state);
  assert.equal(report.gpus.status, "observed");
  assert.equal(report.gpus.reason, "native");
  assert.equal(report.processes.reason, "native");
  assert.equal(report.gpus.count, 2);
  assert.deepEqual(report.gpus.vramBytes, [1024, null]);
  assert.match(report.gpus.note, /descriptive/);
  assert.match(report.gpus.note, /does not prove a bottleneck/);
  assert.equal(report.processes.status, "observed");
  assert.equal(report.processes.count, 0);
  assert.match(report.processes.note, /descriptive/);
  assert.equal(Object.hasOwn(report.gpus, "level"), false);
  assert.equal(Object.hasOwn(report.processes, "level"), false);

  for (const field of ["gpus", "processes"]) {
    const missing = baseState();
    missing[field] = null;
    const absent = assessDiagnostics(missing)[field];
    assert.equal(absent.status, "unavailable");
    assert.equal(absent.reason, "missing");
    assert.equal(absent.count, null);

    const omitted = baseState();
    delete omitted[field];
    assert.equal(assessDiagnostics(omitted)[field].status, "unavailable");
  }

  const malformed = baseState();
  malformed.gpus = [
    null,
    42,
    { vramBytes: -1 },
    { vramBytes: NaN },
    { vramBytes: 512 },
  ];
  assert.deepEqual(assessDiagnostics(malformed).gpus.vramBytes, [
    null,
    null,
    null,
    null,
    512,
  ]);

  const zeroVram = baseState();
  zeroVram.gpus = [{ name: "A", manufacturer: null, vramBytes: 0 }];
  assert.deepEqual(assessDiagnostics(zeroVram).gpus.vramBytes, [null]);

  for (const field of ["gpus", "processes"]) {
    for (const value of [{}, "x", 42]) {
      const state = baseState();
      state[field] = value;
      const report = assessDiagnostics(state)[field];
      assert.equal(report.status, "unavailable");
      assert.equal(report.reason, "missing");
      assert.equal(report.count, null);
    }
  }

  const inheritedVram = Object.create({ vramBytes: 1024 });
  const inheritedGpu = baseState();
  inheritedGpu.gpus = [inheritedVram];
  assert.deepEqual(assessDiagnostics(inheritedGpu).gpus.vramBytes, [null]);
});

test("assessment is pure, deterministic, and explicit about its limits", () => {
  const state = baseState();
  const before = structuredClone(state);
  const first = assessDiagnostics(state);
  const second = assessDiagnostics(state);
  assert.deepEqual(state, before);
  assert.deepEqual(first, second);
  assert.match(first.disclaimer, /heuristic/i);
  assert.match(first.disclaimer, /not proof of a bottleneck/i);
  assert.match(first.disclaimer, /No live measurement/i);

  for (const invalid of [null, undefined, {}]) {
    const report = assessDiagnostics(invalid);
    assert.equal(report.source, "unavailable");
    for (const field of [report.cpu, report.memory, report.storage]) {
      assert.equal(field.status, "unavailable");
      assert.equal(field.level, "unknown");
    }
    assert.equal(report.cpu.value, null);
    assert.equal(report.memory.value, null);
    assert.equal(report.storage.freePercent, null);
    assert.equal(report.storage.freeBytes, null);
  }
});
