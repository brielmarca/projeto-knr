import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RTT_MS,
  MIN_SUCCESSFUL_RTT_SAMPLES,
  calculateNetworkMetrics,
} from "../src/data/network-metrics.js";

test("exports explicit bounds", () => {
  assert.equal(MAX_RTT_MS, 10000);
  assert.equal(MIN_SUCCESSFUL_RTT_SAMPLES, 2);
});

test("calculates known summary with exact arithmetic", () => {
  // successful in order: 10,20,30,40,50 => median 30, p95 nearest-rank 50
  // successive diffs: |10|,|10|,|10|,|10| => mean 10
  // loss: 1 null of 6 => 1/6
  const summary = calculateNetworkMetrics([10, 20, null, 30, 40, 50]);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.sampleCount, 6);
  assert.equal(summary.successfulCount, 5);
  assert.equal(summary.lostCount, 1);
  assert.equal(summary.lossRate, 1 / 6);
  assert.equal(summary.medianRttMs, 30);
  assert.equal(summary.p95RttMs, 50);
  assert.equal(summary.meanAbsoluteSuccessiveRttDifferenceMs, 10);
  assert.match(
    summary.successiveDifferenceDefinition,
    /consecutive successful/,
  );
  assert.match(summary.successiveDifferenceDefinition, /lost probes/);
});

test("median uses average of middle two for even successful counts", () => {
  const summary = calculateNetworkMetrics([40, 10, 30, 20]);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.medianRttMs, 25);
  assert.equal(summary.p95RttMs, 40);
  // order preserved for successive diffs: | -30 |, |20|, | -10 | => (30+20+10)/3
  assert.equal(summary.meanAbsoluteSuccessiveRttDifferenceMs, 20);
});

test("p95 uses nearest-rank on sorted successful RTTs (not max for this fixture)", () => {
  // 20 distinct successful RTTs in non-sorted input order.
  // Sorted: 1..20. Nearest-rank p95 => ceil(0.95*20)=19th value => 19.
  const summary = calculateNetworkMetrics([
    20, 1, 19, 2, 18, 3, 17, 4, 16, 5, 15, 6, 14, 7, 13, 8, 12, 9, 11, 10,
  ]);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.sampleCount, 20);
  assert.equal(summary.successfulCount, 20);
  assert.equal(summary.lostCount, 0);
  assert.equal(summary.lossRate, 0);
  assert.equal(summary.medianRttMs, 10.5);
  assert.equal(summary.p95RttMs, 19);
  // successive diffs in input order: 19,18,17,...,1 => mean 10
  assert.equal(summary.meanAbsoluteSuccessiveRttDifferenceMs, 10);
});

test("lost probes are counted but excluded from RTT/jitter math", () => {
  // successful in order around losses: 10, 30, 20
  // successive diffs cross the lost probe boundary by sequence of successful samples only: |20|, | -10 | => 15
  const summary = calculateNetworkMetrics([null, 10, null, 30, null, 20, null]);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.sampleCount, 7);
  assert.equal(summary.successfulCount, 3);
  assert.equal(summary.lostCount, 4);
  assert.equal(summary.lossRate, 4 / 7);
  assert.equal(summary.medianRttMs, 20);
  assert.equal(summary.meanAbsoluteSuccessiveRttDifferenceMs, 15);
});

test("returns unavailable for empty sample array", () => {
  assert.deepEqual(calculateNetworkMetrics([]), {
    status: "unavailable",
    reason: "At least one RTT sample is required; received 0.",
  });
});

test("reports a single successful RTT with loss metrics and null successive difference", () => {
  const summary = calculateNetworkMetrics([null, 12, null]);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.sampleCount, 3);
  assert.equal(summary.successfulCount, 1);
  assert.equal(summary.lostCount, 2);
  assert.equal(summary.lossRate, 2 / 3);
  assert.equal(summary.medianRttMs, 12);
  assert.equal(summary.p95RttMs, 12);
  assert.equal(summary.meanAbsoluteSuccessiveRttDifferenceMs, null);
});

test("reports loss-only batches without discarding measurements", () => {
  const summary = calculateNetworkMetrics([null, null]);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.successfulCount, 0);
  assert.equal(summary.lostCount, 2);
  assert.equal(summary.lossRate, 1);
  assert.equal(summary.medianRttMs, null);
  assert.equal(summary.p95RttMs, null);
  assert.equal(summary.meanAbsoluteSuccessiveRttDifferenceMs, null);
});

test("rejects invalid samples without coercion or filtering", () => {
  /** @type {unknown[]} */
  const invalidCases = [
    [10, 0],
    [10, -1],
    [10, Number.NaN],
    [10, Number.POSITIVE_INFINITY],
    [10, 10001],
    [10, "20"],
    [10, undefined],
    [10, true],
    [10, {}],
  ];

  for (const samples of invalidCases) {
    const summary = calculateNetworkMetrics(samples);
    assert.equal(summary.status, "unavailable");
    if (summary.status === "unavailable") {
      assert.match(summary.reason, /Invalid RTT sample at index 1/);
      assert.match(summary.reason, /<= 10000 ms/);
      assert.match(summary.reason, /null for a lost probe/);
    }
  }
});

test("returns unavailable when input is not an array", () => {
  const summary = calculateNetworkMetrics(/** @type {any} */ ("nope"));
  assert.deepEqual(summary, {
    status: "unavailable",
    reason:
      "RTT samples must be an array of bounded millisecond values or null for lost probes.",
  });
});

test("accepts boundary RTT and keeps all-success loss rate at zero", () => {
  const summary = calculateNetworkMetrics([1, MAX_RTT_MS, 5]);

  assert.equal(summary.status, "available");
  if (summary.status !== "available") {
    return;
  }

  assert.equal(summary.lostCount, 0);
  assert.equal(summary.lossRate, 0);
  assert.equal(summary.medianRttMs, 5);
  assert.equal(summary.p95RttMs, MAX_RTT_MS);
  assert.equal(
    summary.meanAbsoluteSuccessiveRttDifferenceMs,
    (9999 + 9995) / 2,
  );
});
