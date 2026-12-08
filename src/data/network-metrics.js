/**
 * Pure network measurement summary from explicit bounded RTT samples.
 *
 * No probes are sent, no routing is performed, and no external URLs are
 * contacted. This module only summarizes caller-supplied samples.
 */

/** Maximum accepted RTT sample in milliseconds (explicit upper bound). */
export const MAX_RTT_MS = 10000;

/** Minimum successful RTT samples required for successive RTT difference. */
export const MIN_SUCCESSFUL_RTT_SAMPLES = 2;

/** @typedef {"available" | "unavailable"} NetworkMetricsStatus */

/**
 * @typedef {Object} NetworkMetricsAvailable
 * @property {"available"} status
 * @property {number} sampleCount
 * @property {number} successfulCount
 * @property {number} lostCount
 * @property {number} lossRate
 * @property {number | null} medianRttMs
 * @property {number | null} p95RttMs
 * @property {number | null} meanAbsoluteSuccessiveRttDifferenceMs
 * @property {string} successiveDifferenceDefinition
 */

/**
 * @typedef {Object} NetworkMetricsUnavailable
 * @property {"unavailable"} status
 * @property {string} reason
 */

/** @typedef {NetworkMetricsAvailable | NetworkMetricsUnavailable} NetworkMetricsSummary */

const SUCCESSIVE_DIFFERENCE_DEFINITION =
  "Mean absolute successive RTT difference is computed over consecutive successful RTT samples in input order; lost probes (null) are excluded and do not form differences. It is null when fewer than 2 successful RTT samples are present.";

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isBoundedRtt(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_RTT_MS
  );
}

/**
 * @param {readonly number[]} sortedAscending
 * @returns {number | null}
 */
function median(sortedAscending) {
  if (sortedAscending.length === 0) {
    return null;
  }
  const mid = Math.floor(sortedAscending.length / 2);
  if (sortedAscending.length % 2 === 0) {
    return (sortedAscending[mid - 1] + sortedAscending[mid]) / 2;
  }
  return sortedAscending[mid];
}

/**
 * Nearest-rank percentile on ascending-sorted values.
 *
 * @param {readonly number[]} sortedAscending
 * @param {number} percentile
 * @returns {number | null}
 */
function nearestRankPercentile(sortedAscending, percentile) {
  if (sortedAscending.length === 0) {
    return null;
  }
  const rank = Math.ceil((percentile / 100) * sortedAscending.length);
  const index = Math.min(sortedAscending.length - 1, Math.max(0, rank - 1));
  return sortedAscending[index];
}

/**
 * @param {readonly number[]} successfulInOrder
 * @returns {number | null}
 */
function meanAbsoluteSuccessiveDifference(successfulInOrder) {
  const differences = successfulInOrder.length - 1;
  if (differences < 1) {
    return null;
  }
  let total = 0;
  for (let index = 1; index < successfulInOrder.length; index += 1) {
    total += Math.abs(successfulInOrder[index] - successfulInOrder[index - 1]);
  }
  return total / differences;
}

/**
 * Calculates a compact summary from explicit bounded RTT samples.
 *
 * Each sample is either a positive finite RTT in milliseconds (<= MAX_RTT_MS)
 * or `null` representing an explicitly lost probe. Invalid values are not
 * coerced or filtered.
 *
 * @param {readonly unknown[]} samples
 * @returns {NetworkMetricsSummary}
 */
export function calculateNetworkMetrics(samples) {
  if (!Array.isArray(samples)) {
    return {
      status: "unavailable",
      reason:
        "RTT samples must be an array of bounded millisecond values or null for lost probes.",
    };
  }

  if (samples.length === 0) {
    return {
      status: "unavailable",
      reason: "At least one RTT sample is required; received 0.",
    };
  }

  /** @type {number[]} */
  const successfulInOrder = [];
  let lostCount = 0;

  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    if (sample === null) {
      lostCount += 1;
      continue;
    }
    if (!isBoundedRtt(sample)) {
      return {
        status: "unavailable",
        reason: `Invalid RTT sample at index ${index}: expected a positive finite number <= ${MAX_RTT_MS} ms, or null for a lost probe.`,
      };
    }
    successfulInOrder.push(sample);
  }

  const ascending = [...successfulInOrder].sort((a, b) => a - b);

  return {
    status: "available",
    sampleCount: samples.length,
    successfulCount: successfulInOrder.length,
    lostCount,
    lossRate: lostCount / samples.length,
    medianRttMs: median(ascending),
    p95RttMs: nearestRankPercentile(ascending, 95),
    meanAbsoluteSuccessiveRttDifferenceMs:
      meanAbsoluteSuccessiveDifference(successfulInOrder),
    successiveDifferenceDefinition: SUCCESSIVE_DIFFERENCE_DEFINITION,
  };
}
