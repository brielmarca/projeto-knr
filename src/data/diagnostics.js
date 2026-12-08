/**
 * Pure interpretation of an already-validated DashboardState. Values come only
 * from the startup snapshot: this never samples hardware, estimates FPS, or
 * changes system state. Heuristic levels are hints, never bottleneck proofs.
 */

/** @typedef {{cpuElevatedPercent: number, cpuHighPercent: number, memoryElevatedPercent: number, memoryHighPercent: number, storageFreeLowPercent: number, storageFreeCriticalPercent: number}} Thresholds */
/** @typedef {'native' | 'mock' | 'not-connected' | 'missing'} DiagnosticReason */
/** @typedef {'measured' | 'unavailable'} MeasurementStatus */
/** @typedef {'observed' | 'unavailable'} ObservationStatus */
/** @typedef {'normal' | 'elevated' | 'high' | 'unknown'} LoadLevel */
/** @typedef {'adequate' | 'low' | 'critical' | 'unknown'} FreeSpaceLevel */
/** @typedef {{status: MeasurementStatus, reason: DiagnosticReason, value: number | null, level: LoadLevel, note: string}} LoadReport */
/** @typedef {{status: MeasurementStatus, reason: DiagnosticReason, freePercent: number | null, freeBytes: number | null, level: FreeSpaceLevel, note: string}} StorageReport */
/** @typedef {{status: ObservationStatus, reason: DiagnosticReason, count: number | null, vramBytes: (number | null)[] | null, note: string}} GpuReport */
/** @typedef {{status: ObservationStatus, reason: DiagnosticReason, count: number | null, note: string}} ProcessReport */
/** @typedef {{source: import('./state.js').DashboardState['source'], thresholds: Thresholds, cpu: LoadReport, memory: LoadReport, storage: StorageReport, gpus: GpuReport, processes: ProcessReport, disclaimer: string}} DiagnosticReport */

/** Explicit, reviewable cutoffs; every comparison is inclusive at its boundary. */
export const DIAGNOSTIC_THRESHOLDS = Object.freeze({
  cpuElevatedPercent: 70,
  cpuHighPercent: 90,
  memoryElevatedPercent: 80,
  memoryHighPercent: 95,
  storageFreeLowPercent: 15,
  storageFreeCriticalPercent: 5,
});

/** @param {unknown} value @returns {value is number} */
function isPercent(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 100
  );
}

/** @param {unknown} value @returns {value is number} */
function isNonNegativeSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** @param {unknown} value @returns {value is number} */
function isPositiveSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * @param {number} value
 * @param {number} elevated
 * @param {number} high
 * @returns {'normal' | 'elevated' | 'high'}
 */
function loadLevel(value, elevated, high) {
  if (value >= high) return "high";
  if (value >= elevated) return "elevated";
  return "normal";
}

/**
 * @param {number} freePercent
 * @param {number} low
 * @param {number} critical
 * @returns {'adequate' | 'low' | 'critical'}
 */
function freeLevel(freePercent, low, critical) {
  if (freePercent <= critical) return "critical";
  if (freePercent <= low) return "low";
  return "adequate";
}

/**
 * Interpret only native measurements. Mock values are never treated as
 * measurements, and absent or malformed fields stay unknown with no level.
 * @param {import('./state.js').DashboardState | null | undefined} state
 * @returns {DiagnosticReport}
 */
export function assessDiagnostics(state) {
  const native = state?.source === "native";
  const mock = state?.source === "mock";
  /** @type {'mock' | 'missing' | 'not-connected'} */
  const noDataReason = mock ? "mock" : native ? "missing" : "not-connected";
  const thresholds = DIAGNOSTIC_THRESHOLDS;

  /** @type {number | null} */
  let cpuValue = null;
  if (native && state) {
    const cpu = state.cpu;
    if (
      cpu &&
      Object.hasOwn(cpu, "usagePercent") &&
      isPercent(cpu.usagePercent)
    ) {
      cpuValue = cpu.usagePercent;
    }
  }
  /** @type {LoadLevel} */
  const cpuLevel =
    cpuValue === null
      ? "unknown"
      : loadLevel(
          cpuValue,
          thresholds.cpuElevatedPercent,
          thresholds.cpuHighPercent,
        );

  /** @type {number | null} */
  let memoryValue = null;
  if (
    native &&
    state != null &&
    state.memoryTelemetry?.status === "ready" &&
    Array.isArray(state.hardware)
  ) {
    const metric = state.hardware.find((entry) => entry?.label === "Memory");
    if (
      metric &&
      Object.hasOwn(metric, "percent") &&
      isPercent(metric.percent)
    ) {
      memoryValue = metric.percent;
    }
  }
  /** @type {LoadLevel} */
  const memoryLevel =
    memoryValue === null
      ? "unknown"
      : loadLevel(
          memoryValue,
          thresholds.memoryElevatedPercent,
          thresholds.memoryHighPercent,
        );

  /** @type {number | null} */
  let storagePercent = null;
  /** @type {number | null} */
  let storageFreeBytes = null;
  if (native && state) {
    const storage = state.storage;
    if (
      storage &&
      Object.hasOwn(storage, "freePercent") &&
      isPercent(storage.freePercent)
    ) {
      storagePercent = storage.freePercent;
      if (
        Object.hasOwn(storage, "freeBytes") &&
        isNonNegativeSafeInteger(storage.freeBytes)
      ) {
        storageFreeBytes = storage.freeBytes;
      }
    }
  }

  const gpuList =
    native && state && Array.isArray(state.gpus) ? state.gpus : null;
  const processList =
    native && state && Array.isArray(state.processes) ? state.processes : null;

  /** @type {DiagnosticReport} */
  return {
    source: state?.source ?? "unavailable",
    thresholds,
    cpu: {
      status: cpuValue === null ? "unavailable" : "measured",
      reason: cpuValue === null ? noDataReason : "native",
      value: cpuValue,
      level: cpuLevel,
      note:
        cpuValue === null
          ? "CPU usage unavailable; no heuristic applied."
          : "CPU usage is a one-time averaged reading; heuristic only, not proof of a bottleneck.",
    },
    memory: {
      status: memoryValue === null ? "unavailable" : "measured",
      reason: memoryValue === null ? noDataReason : "native",
      value: memoryValue,
      level: memoryLevel,
      note:
        memoryValue === null
          ? "Physical memory measurement unavailable; no heuristic applied."
          : "Physical memory usage comes from the startup snapshot; heuristic only, not proof of a bottleneck.",
    },
    storage: {
      status: storagePercent === null ? "unavailable" : "measured",
      reason: storagePercent === null ? noDataReason : "native",
      freePercent: storagePercent,
      freeBytes: storageFreeBytes,
      level:
        storagePercent === null
          ? "unknown"
          : freeLevel(
              storagePercent,
              thresholds.storageFreeLowPercent,
              thresholds.storageFreeCriticalPercent,
            ),
      note:
        storagePercent === null
          ? "System-drive free capacity unavailable; no heuristic applied."
          : "System-drive free capacity comes from the startup snapshot; heuristic only, not proof of a bottleneck.",
    },
    gpus: {
      status: gpuList ? "observed" : "unavailable",
      reason: gpuList ? "native" : noDataReason,
      count: gpuList ? gpuList.length : null,
      vramBytes: gpuList
        ? gpuList.map((gpu) =>
            gpu &&
            Object.hasOwn(gpu, "vramBytes") &&
            isPositiveSafeInteger(gpu.vramBytes)
              ? gpu.vramBytes
              : null,
          )
        : null,
      note: gpuList
        ? "Dedicated VRAM capacity is descriptive; it does not prove a bottleneck."
        : "GPU enumeration unavailable; no capacity reported.",
    },
    processes: {
      status: processList ? "observed" : "unavailable",
      reason: processList ? "native" : noDataReason,
      count: processList ? processList.length : null,
      note: processList
        ? "Process presence is descriptive; it does not prove a bottleneck."
        : "Process enumeration unavailable; no presence reported.",
    },
    disclaimer:
      "Startup snapshot only: heuristic thresholds are hints, not proof of a bottleneck. No live measurement, FPS estimate, or system changes.",
  };
}
