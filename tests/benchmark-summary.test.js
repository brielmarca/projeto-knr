import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_BENCHMARK_SAMPLE_COUNT,
  calculateBenchmarkSummary,
  compareBenchmarkRuns,
} from "../src/data/benchmark-summary.js";

/**
 * @param {number} value
 * @param {number} expected
 */
function assertClose(value, expected) {
  assert.ok(
    Math.abs(value - expected) < 1e-9,
    `expected ${value} to be close to ${expected}`,
  );
}

const knownSamples = Object.freeze([
  10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10, 20, 10,
  50,
]);

const baseMetadata = Object.freeze({
  game: "Example Game",
  scene: "Built-in benchmark",
  durationMs: 60000,
  settings: "High",
  resolution: "1920x1080",
  sampleSource: "manual frame-time capture",
});

test("minimum sample count is explicit", () => {
  assert.equal(MIN_BENCHMARK_SAMPLE_COUNT, 20);
});

test("calculates known frame-time summary values", () => {
  const summary = calculateBenchmarkSummary(knownSamples);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.sampleCount, 20);
  assertClose(summary.meanFrameTimeMs, 16.5);
  assertClose(summary.medianFrameTimeMs, 15);
  assertClose(summary.p95FrameTimeMs, 20);
  assertClose(summary.averageFps, 1000 / 16.5);
  assertClose(summary.onePercentLowFps, 20);
  assert.match(summary.onePercentLowDefinition, /slowest ceil\(1% of frames\)/);
  assert.match(summary.onePercentLowDefinition, /mean/);
});

test("uses slowest 1% frame-time window by rounded-up count", () => {
  const samples = [];
  for (let index = 0; index < 100; index += 1) {
    samples.push(10);
  }
  samples[99] = 50; // slowest frame

  const summary = calculateBenchmarkSummary(samples);
  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  // ceil(1% of 100) = 1, so only the 50ms frame is used.
  assertClose(summary.onePercentLowFps, 20);
  assertClose(summary.averageFps, 1000 / 10.4);
});

test("returns unavailable for insufficient samples", () => {
  const summary = calculateBenchmarkSummary([16.6, 16.7, 16.6]);

  assert.deepEqual(summary, {
    status: "unavailable",
    reason: `At least ${MIN_BENCHMARK_SAMPLE_COUNT} frame-time samples are required; received 3.`,
  });
});

test("returns unavailable for invalid samples without filtering them out", () => {
  const invalidCases = [
    [0, ...knownSamples.slice(1)],
    [-1, ...knownSamples.slice(1)],
    [Number.NaN, ...knownSamples.slice(1)],
    [Number.POSITIVE_INFINITY, ...knownSamples.slice(1)],
    ["16.6", ...knownSamples.slice(1)],
    [null, ...knownSamples.slice(1)],
    [undefined, ...knownSamples.slice(1)],
  ];

  for (const samples of invalidCases) {
    const summary = calculateBenchmarkSummary(samples);
    assert.equal(summary.status, "unavailable");
    if (summary.status === "unavailable") {
      assert.match(summary.reason, /Invalid frame-time sample at index 0/);
    }
  }
});

test("returns unavailable when input is not an array", () => {
  const summary = calculateBenchmarkSummary(
    /** @type {any} */ ("not-an-array"),
  );
  assert.equal(summary.status, "unavailable");
});

test("compares compatible before/after runs and states limitations", () => {
  const afterSamples = knownSamples.map((value) => (value === 50 ? 25 : value));
  const comparison = compareBenchmarkRuns(
    { metadata: baseMetadata, frameTimesMs: knownSamples },
    { metadata: baseMetadata, frameTimesMs: afterSamples },
  );

  assert.equal(comparison.status, "available");
  if (comparison.status !== "available") {
    return;
  }

  assert.equal(comparison.before.status, "available");
  assert.equal(comparison.after.status, "available");
  assertClose(comparison.deltaP95FrameTimeMs, 0);
  assert.ok(comparison.deltaAverageFps > 0);
  assert.ok(comparison.deltaOnePercentLowFps > 0);
  assert.ok(comparison.limitations.length >= 3);
  assert.ok(
    comparison.limitations.some((line) =>
      line.includes(
        "identical game, scene, durationMs, settings, resolution, and sampleSource",
      ),
    ),
  );
  assert.ok(
    comparison.limitations.some((line) => line.includes("does not prove")),
  );
});

test("returns unavailable for incomparable runs", () => {
  const comparison = compareBenchmarkRuns(
    { metadata: baseMetadata, frameTimesMs: knownSamples },
    {
      metadata: { ...baseMetadata, settings: "Low" },
      frameTimesMs: knownSamples,
    },
  );

  assert.deepEqual(comparison, {
    status: "unavailable",
    reason:
      "Runs are not comparable: game, scene, durationMs, settings, resolution, and sampleSource must match exactly.",
  });
});

test("returns unavailable when comparison metadata is missing or invalid", () => {
  const comparison = compareBenchmarkRuns(
    {
      metadata: { ...baseMetadata, durationMs: 0 },
      frameTimesMs: knownSamples,
    },
    { metadata: baseMetadata, frameTimesMs: knownSamples },
  );

  assert.equal(comparison.status, "unavailable");
  if (comparison.status === "unavailable") {
    assert.match(comparison.reason, /comparable metadata/);
  }
});

test("returns unavailable when a compared run has invalid samples", () => {
  const beforeTooShort = compareBenchmarkRuns(
    { metadata: baseMetadata, frameTimesMs: knownSamples.slice(0, 5) },
    { metadata: baseMetadata, frameTimesMs: knownSamples },
  );

  assert.equal(beforeTooShort.status, "unavailable");
  if (beforeTooShort.status === "unavailable") {
    assert.match(beforeTooShort.reason, /Before run is unavailable/);
    assert.match(beforeTooShort.reason, /At least 20/);
  }

  const afterInvalid = compareBenchmarkRuns(
    { metadata: baseMetadata, frameTimesMs: knownSamples },
    { metadata: baseMetadata, frameTimesMs: [0, ...knownSamples.slice(1)] },
  );
  assert.equal(afterInvalid.status, "unavailable");
  if (afterInvalid.status === "unavailable") {
    assert.match(afterInvalid.reason, /After run is unavailable/);
    assert.match(afterInvalid.reason, /Invalid frame-time sample/);
  }
});

test("returns unavailable when run objects are missing", () => {
  const comparison = compareBenchmarkRuns(null, {
    metadata: baseMetadata,
    frameTimesMs: knownSamples,
  });
  assert.equal(comparison.status, "unavailable");
  if (comparison.status === "unavailable") {
    assert.match(comparison.reason, /must be objects/);
  }
});
