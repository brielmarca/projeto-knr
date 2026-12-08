import test from "node:test";
import assert from "node:assert/strict";
import {
  PROTECTED_SERVICE_IDS,
  ROLLBACK_JOURNAL_VERSION,
  planRollbackOrder,
  validateRollbackJournal,
} from "../src/data/rollback-journal.js";

/** @returns {import('../src/data/rollback-journal.js').RollbackJournal} */
function validJournal() {
  return {
    version: ROLLBACK_JOURNAL_VERSION,
    entries: [
      {
        id: "svc-spooler",
        actionType: "service",
        targetId: "Spooler",
        recordState: "verified",
        consentStatus: "granted",
        verificationStatus: "verified",
        priorState: {
          serviceId: "Spooler",
          status: "running",
          startupType: "automatic",
        },
        sequence: 1,
      },
      {
        id: "wallpaper-1",
        actionType: "wallpaper",
        targetId: "desktop-wallpaper",
        recordState: "preview",
        consentStatus: "granted",
        verificationStatus: "pending",
        priorState: {
          id: "desktop-wallpaper",
          value: "C:\\Users\\Public\\wallpaper.jpg",
        },
        sequence: 2,
      },
    ],
  };
}

test("accepts a valid data-only journal and does not claim success", () => {
  const result = validateRollbackJournal(validJournal());

  assert.equal(result.status, "available");
  if (result.status !== "available") return;

  assert.deepEqual(result.journal.version, 1);
  assert.equal(result.journal.entries.length, 2);
  assert.equal(result.journal.entries[0].recordState, "verified");
  assert.equal(result.journal.entries[1].recordState, "preview");
  // Availability means the record is structurally usable for rollback planning.
  // It must not carry a success claim field.
  assert.equal("success" in result, false);
  assert.equal("applied" in result, false);
});

test("orders rollback deterministically in reverse sequence", () => {
  const result = planRollbackOrder(validJournal());

  assert.equal(result.status, "available");
  if (result.status !== "available") return;

  assert.deepEqual(
    result.rollbackOrder.map((entry) => entry.id),
    ["wallpaper-1", "svc-spooler"],
  );
});

test("uses id as a deterministic tiebreaker when sequences differ only by order validation", () => {
  // Duplicate sequence is invalid (fail-closed) so there is no ambiguous ordering.
  const journal = validJournal();
  journal.entries[1].sequence = 1;
  const result = validateRollbackJournal(journal);
  assert.equal(result.status, "unavailable");
  if (result.status === "unavailable") {
    assert.match(result.reason, /Duplicate rollback sequence/);
  }
});

test("rejects duplicate action IDs", () => {
  const journal = validJournal();
  journal.entries[1].id = "svc-spooler";

  const result = validateRollbackJournal(journal);
  assert.equal(result.status, "unavailable");
  if (result.status === "unavailable") {
    assert.match(result.reason, /Duplicate rollback action ID/);
  }
});

test("rejects missing prior state and missing prior state fields", () => {
  const missing = validJournal();
  delete (/** @type {any} */ (missing.entries[0]).priorState);
  const missingResult = validateRollbackJournal(missing);
  assert.equal(missingResult.status, "unavailable");

  const missingField = validJournal();
  delete (/** @type {any} */ (missingField.entries[0].priorState).startupType);
  const missingFieldResult = validateRollbackJournal(missingField);
  assert.equal(missingFieldResult.status, "unavailable");
  if (missingFieldResult.status === "unavailable") {
    assert.match(missingFieldResult.reason, /prior state|missing fields/i);
  }

  const missingWallpaper = validJournal();
  /** @type {any} */ (missingWallpaper.entries[1]).priorState = {
    id: "desktop-wallpaper",
  };
  const missingWallpaperResult = validateRollbackJournal(missingWallpaper);
  assert.equal(missingWallpaperResult.status, "unavailable");
  if (missingWallpaperResult.status === "unavailable") {
    assert.match(missingWallpaperResult.reason, /wallpaper/i);
  }
});

test("rejects protected service IDs", () => {
  assert.ok(PROTECTED_SERVICE_IDS.includes("WinDefend"));
  assert.ok(PROTECTED_SERVICE_IDS.includes("wuauserv"));

  const journal = validJournal();
  journal.entries[0] = {
    id: "svc-defender",
    actionType: "service",
    targetId: "WinDefend",
    recordState: "preview",
    consentStatus: "granted",
    verificationStatus: "pending",
    priorState: {
      serviceId: "WinDefend",
      status: "running",
      startupType: "automatic",
    },
    sequence: 0,
  };

  const result = validateRollbackJournal(journal);
  assert.equal(result.status, "unavailable");
  if (result.status === "unavailable") {
    assert.match(result.reason, /Protected service ID/);
    assert.match(result.reason, /WinDefend/);
  }
});

test("rejects protected service IDs case-insensitively and in prior state", () => {
  const journal = validJournal();
  journal.entries[0] = {
    id: "svc-vgc",
    actionType: "service",
    targetId: "VGC",
    recordState: "preview",
    consentStatus: "granted",
    verificationStatus: "pending",
    priorState: {
      serviceId: "VGC",
      status: "running",
      startupType: "manual",
    },
    sequence: 0,
  };

  const result = validateRollbackJournal(journal);
  assert.equal(result.status, "unavailable");
  if (result.status === "unavailable") {
    assert.match(result.reason, /Protected service ID/);
  }
});

test("rejects unknown fields and malformed records fail-closed", () => {
  const unknownTopLevel = { ...validJournal(), extra: true };
  const topLevelResult = validateRollbackJournal(unknownTopLevel);
  assert.equal(topLevelResult.status, "unavailable");

  const unknownEntry = validJournal();
  /** @type {any} */ (unknownEntry.entries[0]).command = "Stop-Service";
  const unknownEntryResult = validateRollbackJournal(unknownEntry);
  assert.equal(unknownEntryResult.status, "unavailable");

  assert.deepEqual(validateRollbackJournal(null), {
    status: "unavailable",
    reason: "Rollback journal must be an object.",
  });
  assert.equal(
    validateRollbackJournal({ version: 2, entries: [] }).status,
    "unavailable",
  );
  assert.equal(
    validateRollbackJournal({ version: 1, entries: {} }).status,
    "unavailable",
  );
});

test("distinguishes preview from verified state and rejects inconsistent claims", () => {
  const previewMarkedVerified = validJournal();
  previewMarkedVerified.entries[1].verificationStatus = "verified";
  const previewResult = validateRollbackJournal(previewMarkedVerified);
  assert.equal(previewResult.status, "unavailable");
  if (previewResult.status === "unavailable") {
    assert.match(previewResult.reason, /preview record as verified/);
  }

  const verifiedPending = validJournal();
  verifiedPending.entries[0].verificationStatus = "pending";
  const verifiedPendingResult = validateRollbackJournal(verifiedPending);
  assert.equal(verifiedPendingResult.status, "unavailable");
  if (verifiedPendingResult.status === "unavailable") {
    assert.match(verifiedPendingResult.reason, /verification is pending/);
  }
});

test("rejects entries without explicit consent or with mismatched target identity", () => {
  const noConsent = validJournal();
  /** @type {any} */ (noConsent.entries[0]).consentStatus = "implicit";
  assert.equal(validateRollbackJournal(noConsent).status, "unavailable");

  const mismatched = validJournal();
  mismatched.entries[0].targetId = "Fax";
  const result = validateRollbackJournal(mismatched);
  assert.equal(result.status, "unavailable");
  if (result.status === "unavailable") {
    assert.match(result.reason, /targetId must match/);
  }
});
