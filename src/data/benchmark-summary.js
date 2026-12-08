/**
 * Pure frame-time benchmark summary calculations.
 *
 * Input samples are frame times in milliseconds. Every sample must be an
 * explicitly supplied positive finite number. Invalid or insufficient input is
 * never filtered or invented; the result is an explicit unavailable value.
 */

/** Minimum number of frame-time samples required for a stable summary. */
export const MIN_BENCHMARK_SAMPLE_COUNT = 20;

/** @typedef {"available" | "unavailable"} BenchmarkStatus */

/**
 * @typedef {Object} BenchmarkSummaryAvailable
 * @property {"available"} status
 * @property {number} sampleCount
 * @property {number} meanFrameTimeMs
 * @property {number} medianFrameTimeMs
 * @property {number} p95FrameTimeMs
 * @property {number} averageFps
 * @property {number} onePercentLowFps
 * @property {string} onePercentLowDefinition
 */

/**
 * @typedef {Object} BenchmarkUnavailable
 * @property {"unavailable"} status
 * @property {string} reason
 */

/** @typedef {BenchmarkSummaryAvailable | BenchmarkUnavailable} BenchmarkSummary */

/**
 * @typedef {Object} BenchmarkRunMetadata
 * @property {string} game
 * @property {string} scene
 * @property {number} durationMs
 * @property {string} settings
 * @property {string} resolution
 * @property {string} sampleSource
 */

/**
 * @typedef {Object} BenchmarkRun
 * @property {BenchmarkRunMetadata} metadata
 * @property {readonly number[]} frameTimesMs
 */

/**
 * @typedef {Object} BenchmarkComparisonAvailable
 * @property {"available"} status
 * @property {BenchmarkSummaryAvailable} before
 * @property {BenchmarkSummaryAvailable} after
 * @property {number} deltaAverageFps
 * @property {number} deltaP95FrameTimeMs
 * @property {number} deltaOnePercentLowFps
 * @property {readonly string[]} limitations
 */

/** @typedef {BenchmarkComparisonAvailable | BenchmarkUnavailable} BenchmarkComparison */

const ONE_PERCENT_LOW_DEFINITION =
  "1% low FPS = 1000 / mean(frame times of the slowest ceil(1% of frames), sorted by frame time descending).";

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isPositiveFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * @param {unknown} value
 * @returns {value is BenchmarkRunMetadata}
 */
function isValidMetadata(value) {
  if (!value || typeof value !== "object") {
    return false;
  }
  const metadata = /** @type {Record<string, unknown>} */ (value);
  return (
    isNonEmptyString(metadata.game) &&
    isNonEmptyString(metadata.scene) &&
    isPositiveFiniteNumber(metadata.durationMs) &&
    isNonEmptyString(metadata.settings) &&
    isNonEmptyString(metadata.resolution) &&
    isNonEmptyString(metadata.sampleSource)
  );
}

/**
 * @param {readonly number[]} values
 * @returns {number}
 */
function mean(values) {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total / values.length;
}

/**
 * @param {readonly number[]} sortedAscending
 * @returns {number}
 */
function median(sortedAscending) {
  const mid = Math.floor(sortedAscending.length / 2);
  if (sortedAscending.length % 2 === 0) {
    return (sortedAscending[mid - 1] + sortedAscending[mid]) / 2;
  }
  return sortedAscending[mid];
}

/**
 * Nearest-rank percentile on ascending-sorted values.
 * p95 means 95% of samples are less than or equal to this frame time.
 *
 * @param {readonly number[]} sortedAscending
 * @param {number} percentile
 * @returns {number}
 */
function nearestRankPercentile(sortedAscending, percentile) {
  const rank = Math.ceil((percentile / 100) * sortedAscending.length);
  const index = Math.min(sortedAscending.length - 1, Math.max(0, rank - 1));
  return sortedAscending[index];
}

/**
 * Calculates a frame-time summary from explicitly supplied frame times.
 *
 * @param {readonly unknown[]} frameTimesMs
 * @returns {BenchmarkSummary}
 */
export function calculateBenchmarkSummary(frameTimesMs) {
  if (!Array.isArray(frameTimesMs)) {
    return {
      status: "unavailable",
      reason:
        "Frame-time samples must be an array of positive finite millisecond values.",
    };
  }

  if (frameTimesMs.length < MIN_BENCHMARK_SAMPLE_COUNT) {
    return {
      status: "unavailable",
      reason: `At least ${MIN_BENCHMARK_SAMPLE_COUNT} frame-time samples are required; received ${frameTimesMs.length}.`,
    };
  }

  for (let index = 0; index < frameTimesMs.length; index += 1) {
    if (!isPositiveFiniteNumber(frameTimesMs[index])) {
      return {
        status: "unavailable",
        reason: `Invalid frame-time sample at index ${index}: expected a positive finite millisecond value.`,
      };
    }
  }

  const samples = /** @type {readonly number[]} */ (frameTimesMs);
  const ascending = [...samples].sort((a, b) => a - b);
  const descending = [...samples].sort((a, b) => b - a);
  const slowestCount = Math.ceil(samples.length * 0.01);
  const slowest = descending.slice(0, slowestCount);
  const meanFrameTimeMs = mean(samples);
  const slowestMeanFrameTimeMs = mean(slowest);

  return {
    status: "available",
    sampleCount: samples.length,
    meanFrameTimeMs,
    medianFrameTimeMs: median(ascending),
    p95FrameTimeMs: nearestRankPercentile(ascending, 95),
    averageFps: 1000 / meanFrameTimeMs,
    onePercentLowFps: 1000 / slowestMeanFrameTimeMs,
    onePercentLowDefinition: ONE_PERCENT_LOW_DEFINITION,
  };
}

/**
 * @param {BenchmarkRunMetadata} before
 * @param {BenchmarkRunMetadata} after
 * @returns {boolean}
 */
function metadataMatches(before, after) {
  return (
    before.game === after.game &&
    before.scene === after.scene &&
    before.durationMs === after.durationMs &&
    before.settings === after.settings &&
    before.resolution === after.resolution &&
    before.sampleSource === after.sampleSource
  );
}

/**
 * Compares two benchmark runs. Comparison is available only when both runs have
 * valid summaries and identical comparison metadata (game, scene, duration,
 * settings, resolution, sample source).
 *
 * @param {unknown} beforeRun
 * @param {unknown} afterRun
 * @returns {BenchmarkComparison}
 */
export function compareBenchmarkRuns(beforeRun, afterRun) {
  if (
    !beforeRun ||
    typeof beforeRun !== "object" ||
    !afterRun ||
    typeof afterRun !== "object"
  ) {
    return {
      status: "unavailable",
      reason:
        "Both before and after runs must be objects with metadata and frameTimesMs.",
    };
  }

  const before = /** @type {Record<string, unknown>} */ (beforeRun);
  const after = /** @type {Record<string, unknown>} */ (afterRun);

  if (!isValidMetadata(before.metadata) || !isValidMetadata(after.metadata)) {
    return {
      status: "unavailable",
      reason:
        "Both runs must include comparable metadata: game, scene, positive finite durationMs, settings, resolution, and sampleSource.",
    };
  }

  const beforeMetadata = /** @type {BenchmarkRunMetadata} */ (before.metadata);
  const afterMetadata = /** @type {BenchmarkRunMetadata} */ (after.metadata);
  if (!metadataMatches(beforeMetadata, afterMetadata)) {
    return {
      status: "unavailable",
      reason:
        "Runs are not comparable: game, scene, durationMs, settings, resolution, and sampleSource must match exactly.",
    };
  }

  const beforeSummary = calculateBenchmarkSummary(
    /** @type {readonly unknown[]} */ (before.frameTimesMs),
  );
  if (beforeSummary.status !== "available") {
    return {
      status: "unavailable",
      reason: `Before run is unavailable: ${beforeSummary.reason}`,
    };
  }

  const afterSummary = calculateBenchmarkSummary(
    /** @type {readonly unknown[]} */ (after.frameTimesMs),
  );
  if (afterSummary.status !== "available") {
    return {
      status: "unavailable",
      reason: `After run is unavailable: ${afterSummary.reason}`,
    };
  }

  return {
    status: "available",
    before: beforeSummary,
    after: afterSummary,
    deltaAverageFps: afterSummary.averageFps - beforeSummary.averageFps,
    deltaP95FrameTimeMs:
      afterSummary.p95FrameTimeMs - beforeSummary.p95FrameTimeMs,
    deltaOnePercentLowFps:
      afterSummary.onePercentLowFps - beforeSummary.onePercentLowFps,
    limitations: Object.freeze([
      "Comparison is only valid for identical game, scene, durationMs, settings, resolution, and sampleSource.",
      "Frame-time samples are treated as explicitly supplied measurements; this module does not capture data or verify runtime conditions.",
      "FPS values are derived from frame-time means (1000/ms), not from an engine-reported FPS counter.",
      "This comparison does not prove a real-world performance gain; it only describes frame pacing differences in the supplied samples.",
    ]),
  };
}
