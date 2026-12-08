/**
 * Pure data-only rollback journal validation for a future native optimizer.
 *
 * The journal captures prior state needed for rollback. It never mutates the
 * system, never invokes IPC, and never claims that an optimization succeeded.
 * Unknown or malformed data fails closed.
 */

/** @typedef {'preview' | 'verified'} RollbackRecordState */
/** @typedef {'granted'} RollbackConsentStatus */
/** @typedef {'pending' | 'verified' | 'failed'} RollbackVerificationStatus */
/** @typedef {'service' | 'wallpaper'} RollbackActionType */

/**
 * @typedef {Object} ServicePriorState
 * @property {string} serviceId
 * @property {string} status
 * @property {string} startupType
 */

/**
 * @typedef {Object} WallpaperPriorState
 * @property {string} id
 * @property {string} value
 */

/**
 * @typedef {Object} RollbackJournalEntry
 * @property {string} id
 * @property {RollbackActionType} actionType
 * @property {string} targetId
 * @property {RollbackRecordState} recordState
 * @property {RollbackConsentStatus} consentStatus
 * @property {RollbackVerificationStatus} verificationStatus
 * @property {ServicePriorState | WallpaperPriorState} priorState
 * @property {number} sequence
 */

/**
 * @typedef {Object} RollbackJournal
 * @property {1} version
 * @property {readonly RollbackJournalEntry[]} entries
 */

/**
 * @typedef {Object} RollbackJournalAvailable
 * @property {'available'} status
 * @property {RollbackJournal} journal
 * @property {readonly RollbackJournalEntry[]} rollbackOrder
 */

/**
 * @typedef {Object} RollbackJournalUnavailable
 * @property {'unavailable'} status
 * @property {string} reason
 */

/** @typedef {RollbackJournalAvailable | RollbackJournalUnavailable} RollbackJournalResult */

export const ROLLBACK_JOURNAL_VERSION = 1;

/**
 * Protected Windows/service identifiers that must never be part of an optimizer
 * rollback plan. This list is intentionally conservative and fail-closed.
 */
export const PROTECTED_SERVICE_IDS = Object.freeze([
  "WinDefend",
  "wuauserv",
  "Dhcp",
  "vgc",
  "MpsSvc",
  "BITS",
  "LSM",
]);

const PROTECTED_SERVICE_ID_SET = new Set(
  PROTECTED_SERVICE_IDS.map((id) => foldAscii(id)),
);

const TOP_LEVEL_KEYS = new Set(["version", "entries"]);
const ENTRY_KEYS = new Set([
  "id",
  "actionType",
  "targetId",
  "recordState",
  "consentStatus",
  "verificationStatus",
  "priorState",
  "sequence",
]);
const SERVICE_PRIOR_KEYS = new Set(["serviceId", "status", "startupType"]);
const WALLPAPER_PRIOR_KEYS = new Set(["id", "value"]);

/**
 * @param {string} value
 * @returns {string}
 */
function foldAscii(value) {
  return value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * @param {Record<string, unknown>} value
 * @param {Set<string>} allowed
 * @returns {boolean}
 */
function hasOnlyKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}

/**
 * @param {unknown} value
 * @returns {RollbackJournalUnavailable | null}
 */
function validateServicePriorState(value) {
  if (!isPlainObject(value)) {
    return {
      status: "unavailable",
      reason: "Service action requires explicit prior service state.",
    };
  }
  if (!hasOnlyKeys(value, SERVICE_PRIOR_KEYS)) {
    return {
      status: "unavailable",
      reason: "Service prior state contains unknown or missing fields.",
    };
  }
  if (!isNonEmptyString(value.serviceId)) {
    return {
      status: "unavailable",
      reason: "Service prior state requires a serviceId.",
    };
  }
  if (!isNonEmptyString(value.status)) {
    return {
      status: "unavailable",
      reason: "Service prior state requires an explicit status.",
    };
  }
  if (!isNonEmptyString(value.startupType)) {
    return {
      status: "unavailable",
      reason: "Service prior state requires an explicit startupType.",
    };
  }
  if (PROTECTED_SERVICE_ID_SET.has(foldAscii(value.serviceId))) {
    return {
      status: "unavailable",
      reason: `Protected service ID is not allowed: ${value.serviceId}.`,
    };
  }
  return null;
}

/**
 * @param {unknown} value
 * @returns {RollbackJournalUnavailable | null}
 */
function validateWallpaperPriorState(value) {
  if (!isPlainObject(value)) {
    return {
      status: "unavailable",
      reason: "Wallpaper action requires explicit prior wallpaper settings.",
    };
  }
  if (!hasOnlyKeys(value, WALLPAPER_PRIOR_KEYS)) {
    return {
      status: "unavailable",
      reason: "Wallpaper prior state contains unknown or missing fields.",
    };
  }
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.value)) {
    return {
      status: "unavailable",
      reason: "Wallpaper prior state requires explicit id and value.",
    };
  }
  return null;
}

/**
 * @param {unknown} value
 * @param {number} index
 * @returns {{ entry: RollbackJournalEntry } | RollbackJournalUnavailable}
 */
function validateEntry(value, index) {
  if (!isPlainObject(value)) {
    return {
      status: "unavailable",
      reason: `Rollback entry at index ${index} must be an object.`,
    };
  }
  if (
    !hasOnlyKeys(value, ENTRY_KEYS) ||
    Object.keys(value).length !== ENTRY_KEYS.size
  ) {
    return {
      status: "unavailable",
      reason: `Rollback entry at index ${index} contains unknown or missing fields.`,
    };
  }
  if (!isNonEmptyString(value.id)) {
    return {
      status: "unavailable",
      reason: `Rollback entry at index ${index} requires a non-empty id.`,
    };
  }
  if (value.actionType !== "service" && value.actionType !== "wallpaper") {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} has an unsupported actionType.`,
    };
  }
  if (!isNonEmptyString(value.targetId)) {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} requires a targetId.`,
    };
  }
  if (value.recordState !== "preview" && value.recordState !== "verified") {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} has an invalid recordState.`,
    };
  }
  if (value.consentStatus !== "granted") {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} requires explicit granted consent.`,
    };
  }
  if (
    value.verificationStatus !== "pending" &&
    value.verificationStatus !== "verified" &&
    value.verificationStatus !== "failed"
  ) {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} has an invalid verificationStatus.`,
    };
  }
  if (
    typeof value.sequence !== "number" ||
    !Number.isInteger(value.sequence) ||
    value.sequence < 0
  ) {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} requires a non-negative integer sequence.`,
    };
  }

  if (value.actionType === "service") {
    const priorError = validateServicePriorState(value.priorState);
    if (priorError) return priorError;
    const prior = /** @type {ServicePriorState} */ (value.priorState);
    if (foldAscii(value.targetId) !== foldAscii(prior.serviceId)) {
      return {
        status: "unavailable",
        reason: `Rollback entry ${value.id} targetId must match prior serviceId.`,
      };
    }
    if (PROTECTED_SERVICE_ID_SET.has(foldAscii(value.targetId))) {
      return {
        status: "unavailable",
        reason: `Protected service ID is not allowed: ${value.targetId}.`,
      };
    }
  } else {
    const priorError = validateWallpaperPriorState(value.priorState);
    if (priorError) return priorError;
    const prior = /** @type {WallpaperPriorState} */ (value.priorState);
    if (value.targetId !== prior.id) {
      return {
        status: "unavailable",
        reason: `Rollback entry ${value.id} targetId must match prior wallpaper id.`,
      };
    }
  }

  // Preview records cannot claim verified execution. Verified records must carry a
  // verification result (verified or failed) and never imply success by themselves.
  if (
    value.recordState === "preview" &&
    value.verificationStatus === "verified"
  ) {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} cannot mark a preview record as verified.`,
    };
  }
  if (
    value.recordState === "verified" &&
    value.verificationStatus === "pending"
  ) {
    return {
      status: "unavailable",
      reason: `Rollback entry ${value.id} is verified-state but verification is pending.`,
    };
  }

  return {
    entry: /** @type {RollbackJournalEntry} */ ({
      id: value.id,
      actionType: value.actionType,
      targetId: value.targetId,
      recordState: value.recordState,
      consentStatus: value.consentStatus,
      verificationStatus: value.verificationStatus,
      priorState:
        value.actionType === "service"
          ? {
              serviceId: /** @type {ServicePriorState} */ (value.priorState)
                .serviceId,
              status: /** @type {ServicePriorState} */ (value.priorState)
                .status,
              startupType: /** @type {ServicePriorState} */ (value.priorState)
                .startupType,
            }
          : {
              id: /** @type {WallpaperPriorState} */ (value.priorState).id,
              value: /** @type {WallpaperPriorState} */ (value.priorState)
                .value,
            },
      sequence: value.sequence,
    }),
  };
}

/**
 * Validates a data-only rollback journal. Invalid, unknown, duplicate, or unsafe
 * records fail closed. The result distinguishes preview from verified records but
 * does not claim that any system change succeeded.
 *
 * @param {unknown} value
 * @returns {RollbackJournalResult}
 */
export function validateRollbackJournal(value) {
  if (!isPlainObject(value)) {
    return {
      status: "unavailable",
      reason: "Rollback journal must be an object.",
    };
  }
  if (
    !hasOnlyKeys(value, TOP_LEVEL_KEYS) ||
    Object.keys(value).length !== TOP_LEVEL_KEYS.size
  ) {
    return {
      status: "unavailable",
      reason: "Rollback journal contains unknown or missing top-level fields.",
    };
  }
  if (value.version !== ROLLBACK_JOURNAL_VERSION) {
    return {
      status: "unavailable",
      reason: `Unsupported rollback journal version: ${String(value.version)}.`,
    };
  }
  if (!Array.isArray(value.entries)) {
    return {
      status: "unavailable",
      reason: "Rollback journal entries must be an array.",
    };
  }

  /** @type {RollbackJournalEntry[]} */
  const entries = [];
  const ids = new Set();
  const sequences = new Set();

  for (let index = 0; index < value.entries.length; index += 1) {
    const result = validateEntry(value.entries[index], index);
    if ("reason" in result) return result;
    if (ids.has(result.entry.id)) {
      return {
        status: "unavailable",
        reason: `Duplicate rollback action ID: ${result.entry.id}.`,
      };
    }
    if (sequences.has(result.entry.sequence)) {
      return {
        status: "unavailable",
        reason: `Duplicate rollback sequence: ${result.entry.sequence}.`,
      };
    }
    ids.add(result.entry.id);
    sequences.add(result.entry.sequence);
    entries.push(result.entry);
  }

  const rollbackOrder = [...entries].sort((a, b) => {
    if (b.sequence !== a.sequence) return b.sequence - a.sequence;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });

  return {
    status: "available",
    journal: { version: ROLLBACK_JOURNAL_VERSION, entries },
    rollbackOrder,
  };
}

/**
 * Returns a deterministic rollback order for an already-validated journal. It
 * does not execute rollback and does not report success.
 *
 * @param {unknown} value
 * @returns {RollbackJournalUnavailable | { status: 'available', rollbackOrder: readonly RollbackJournalEntry[] }}
 */
export function planRollbackOrder(value) {
  const validated = validateRollbackJournal(value);
  if (validated.status !== "available") return validated;
  return { status: "available", rollbackOrder: validated.rollbackOrder };
}
