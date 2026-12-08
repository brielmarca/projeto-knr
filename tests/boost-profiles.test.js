import test from "node:test";
import assert from "node:assert/strict";
import {
  boostProfiles,
  getBoostProfile,
  buildProfilePreview,
  extremeOptions,
} from "../src/data/boost-profiles.js";
test("four explicit workload profiles and safe default", () => {
  assert.equal(boostProfiles.length, 4);
  assert.equal(getBoostProfile("unknown").id, "daily");
  assert.equal(buildProfilePreview("competitive").debloat.length, 0);
});
test("Office and AI removal are competitive-only and require separate consent", () => {
  for (const id of ["daily", "story", "online", "bogus"])
    assert.equal(
      buildProfilePreview(id, [], ["office", "ai"], true).debloat.length,
      0,
    );
  assert.equal(
    buildProfilePreview("competitive", [], ["office", "ai"], false).debloat
      .length,
    0,
  );
  assert.deepEqual(
    buildProfilePreview(
      "competitive",
      [],
      ["office", "ai", "WinDefend"],
      true,
    ).debloat.map((a) => a.id),
    ["office", "ai"],
  );
});
test("daily preserves printing and search; protected IDs never enter plans", () => {
  assert.deepEqual(
    buildProfilePreview("daily", [
      "Spooler",
      "WSearch",
      "Fax",
      "vgc",
      "WinDefend",
    ]).services.map((s) => s.id),
    ["Fax"],
  );
  assert.deepEqual(
    buildProfilePreview("competitive", [
      "Spooler",
      "WSearch",
      "Fax",
      "vgc",
      "WinDefend",
      "Fax",
    ]).services.map((s) => s.id),
    ["Fax", "Spooler", "WSearch"],
  );
});
test("all plans are review-only and explicit", () => {
  for (const p of boostProfiles) {
    const plan = buildProfilePreview(
      p.id,
      p.serviceIds,
      extremeOptions.map((x) => x.id),
      true,
    );
    assert.equal(plan.canApply, false);
    assert.equal(plan.requiresInstalledInventory, true);
    assert.equal(p.preserve.length > 0, true);
  }
});
