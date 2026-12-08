/**
 * @typedef {'candidate' | 'verified' | 'not-observed' | 'unavailable'} GameStatus
 * @typedef {'unknown'} GameMatch
 * @typedef {{id: string, title: string, executable: string, status: GameStatus, activeMatch: GameMatch}} GameDetection
 * @typedef {{source: 'native', kind: 'executable-identity', pid: number, executable: string}} IdentityEvidence
 */

const profiles = [
  {
    id: "valorant",
    title: "VALORANT",
    executable: "VALORANT-Win64-Shipping.exe",
  },
  {
    id: "fortnite",
    title: "Fortnite",
    executable: "FortniteClient-Win64-Shipping.exe",
  },
  {
    id: "cs2",
    title: "Counter-Strike 2",
    executable: "cs2.exe",
  },
];

/** Exact ASCII case-insensitive comparison only; paths, trimming and lookalikes do not match. @param {string} name */
function foldAscii(name) {
  return name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/** Only a validated native identity record can verify a process. This checks the
 * exact shape and fields; ad-hoc properties on a snapshot entry never qualify.
 * @param {unknown} evidence
 * @returns {evidence is IdentityEvidence}
 */
function isIdentityEvidence(evidence) {
  if (
    typeof evidence !== "object" ||
    evidence === null ||
    Array.isArray(evidence) ||
    Object.keys(evidence).length !== 4
  )
    return false;
  const record = /** @type {Record<string, unknown>} */ (evidence);
  return (
    ["source", "kind", "pid", "executable"].every((key) =>
      Object.hasOwn(record, key),
    ) &&
    record.source === "native" &&
    record.kind === "executable-identity" &&
    typeof record.pid === "number" &&
    Number.isInteger(record.pid) &&
    record.pid > 0 &&
    typeof record.executable === "string"
  );
}

/** A name match alone never verifies identity. Verification requires separately
 * validated evidence for the same PID and executable; this does not open the
 * process, read protected memory, or infer an active match.
 * @param {import('@krz/contracts').ProcessSnapshot | undefined} process
 * @param {string} executable
 * @param {unknown} evidence
 * @returns {boolean}
 */
export function hasValidatedIdentity(process, executable, evidence) {
  return (
    !!process &&
    isIdentityEvidence(evidence) &&
    evidence.pid === process.pid &&
    foldAscii(evidence.executable) === foldAscii(executable)
  );
}

/** The v1 process list proves only that an exact executable name was enumerated.
 * It carries no path, signer, or session evidence, so identity stays a candidate
 * and an active match always remains unknown. A verified status requires explicit
 * validated identity evidence passed by a caller, never state-derived fields.
 * @param {import('./state.js').DashboardState} state
 * @param {unknown} [identityEvidence]
 * @returns {GameDetection[]}
 */
export function detectGameDetails(state, identityEvidence = null) {
  /** @type {Map<string, import('@krz/contracts').ProcessSnapshot> | null} */
  let processes = null;
  if (state.source === "native" && Array.isArray(state.processes)) {
    processes = new Map();
    for (const process of state.processes) {
      if (typeof process?.name === "string" && Object.hasOwn(process, "name")) {
        const name = foldAscii(process.name);
        if (!processes.has(name)) processes.set(name, process);
      }
    }
  }

  return profiles.map(({ id, title, executable }) => {
    const observed = processes?.get(foldAscii(executable));
    /** @type {GameStatus} */
    let status = "unavailable";
    if (processes) {
      status = !observed
        ? "not-observed"
        : hasValidatedIdentity(observed, executable, identityEvidence)
          ? "verified"
          : "candidate";
    }
    /** @type {GameDetection} */
    const detection = { id, title, executable, status, activeMatch: "unknown" };
    return detection;
  });
}

/** Backward-compatible identity view used by existing callers and tests.
 * @param {import('./state.js').DashboardState} state
 * @returns {{id: string, title: string, status: GameStatus}[]}
 */
export function detectGames(state) {
  return detectGameDetails(state).map(({ id, title, status }) => ({
    id,
    title,
    status,
  }));
}
