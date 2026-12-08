import test from "node:test";
import assert from "node:assert/strict";
import {
  buildServicePreview,
  serviceCandidates,
} from "../src/data/service-plan.js";
test("no service is selected by default", () => {
  assert.deepEqual(buildServicePreview([]), []);
});
test("only explicitly allowed IDs enter the read-only plan", () => {
  const plan = buildServicePreview([
    "Fax",
    "Fax",
    "WinDefend",
    "wuauserv",
    "vgc",
    "Dhcp",
    "Spooler",
  ]);
  assert.deepEqual(
    plan.map((entry) => entry.id),
    ["Fax", "Spooler"],
  );
  assert.ok(
    plan.every(
      (entry) => !entry.canApply && entry.currentState === "unverified",
    ),
  );
});
test("every candidate describes condition and feature impact", () => {
  assert.ok(
    serviceCandidates.every((entry) => entry.impact && entry.condition),
  );
});
