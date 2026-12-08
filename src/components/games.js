import { badge, escapeHtml as e, icon } from "../ui.js";
import { detectGameDetails } from "../data/game-detection.js";

const statusCopy = {
  candidate: {
    label: "Name match only",
    state: "neutral",
    detail:
      "The expected executable name appeared in this one-time snapshot. Identity is unverified; this does not prove the game or a match is running.",
  },
  verified: {
    label: "Identity verified",
    state: "healthy",
    detail:
      "Validated native evidence confirmed the executable identity. An active match is still unknown.",
  },
  "not-observed": {
    label: "Not in snapshot",
    state: "neutral",
    detail:
      "The expected name did not appear in this one-time, capped process list. This does not prove the game is not installed or running.",
  },
  unavailable: {
    label: "Telemetry unavailable",
    state: "disabled",
    detail:
      "Process telemetry was not collected, so this game was not checked.",
  },
};

/** @param {import('../data/state.js').DashboardState} state @param {ReturnType<typeof detectGameDetails>} games */
function intro(state, games) {
  if (state.source === "mock")
    return "Development preview fixtures do not include game process telemetry. No game is reported as detected.";
  if (games.some((game) => game.status === "verified"))
    return "Validated native identity evidence confirmed the executable identity for the listed game. An active match is still unknown.";
  if (state.source === "native" && Array.isArray(state.processes))
    return "Read-only check of the one-time startup process list for exact executable names. Identity and active match are not verified.";
  if (state.source === "native")
    return "Process telemetry was not included in this native snapshot. No game was checked.";
  return "Process telemetry is unavailable. Connect the Windows desktop app to check exact executable names; identity and active match will remain unverified.";
}

/** @param {ReturnType<typeof detectGameDetails>} games */
function summary(games) {
  if (games.every((game) => game.status === "unavailable"))
    return "Game detection unavailable: process telemetry was not collected.";
  const verified = games
    .filter((game) => game.status === "verified")
    .map((game) => game.title);
  const matches = games
    .filter((game) => game.status === "candidate")
    .map((game) => game.title);
  const observed = [
    verified.length ? `Identity verified: ${verified.join(", ")}` : "",
    matches.length ? `Name match only: ${matches.join(", ")}` : "",
  ].filter(Boolean);
  return observed.length
    ? `Game detection updated. ${observed.join(". ")}. Active match unknown.`
    : "Game detection updated. No supported game process names were observed. Active match unknown.";
}

/** @param {ReturnType<typeof detectGameDetails>[number]} game */
function gameCard(game) {
  const copy = statusCopy[game.status];
  const id = e(game.id);
  return `<li><article class="game-card" aria-labelledby="game-${id}-title" aria-describedby="game-${id}-detail">
    <div class="game-card-top">${badge(copy.label, copy.state)}</div>
    <h3 id="game-${id}-title">${e(game.title)}</h3>
    <p class="game-executable">${e(game.executable)}</p>
    <p id="game-${id}-detail">${e(copy.detail)}</p>
    <div class="game-meta"><span>Active match</span><strong>Unknown</strong></div>
  </article></li>`;
}

/** @param {import('../data/state.js').DashboardState} state @param {unknown} [identityEvidence] */
export function gameDetectionContent(state, identityEvidence = null) {
  const games = detectGameDetails(state, identityEvidence);
  return `<p class="games-intro">${e(intro(state, games))}</p>
    <ul class="games-grid" aria-label="Supported game detection states" aria-describedby="games-note">${games.map(gameCard).join("")}</ul>
    <p class="games-note" id="games-note">${icon("shield")}<span>Process names come from a best-effort, one-time snapshot. Presence does not prove identity or that a match is running. Flaivor Boost does not open game processes, read protected memory, or alter anticheat settings.</span></p>
    <p class="sr-only" id="game-detection-status" role="status" aria-live="polite">${e(summary(games))}</p>`;
}

/** @param {import('../data/state.js').DashboardState} state @param {unknown} [identityEvidence] */
export function gameDetectionPanel(state, identityEvidence = null) {
  return `<section class="card games-panel" id="game-detection" aria-labelledby="games-title" tabindex="-1">
    <div class="section-header"><h2 id="games-title">${icon("game")}Game detection</h2><span class="section-meta">Read-only · process snapshot</span></div>
    <div id="game-detection-content">${gameDetectionContent(state, identityEvidence)}</div>
  </section>`;
}

/** Refresh only the panel content so focus, dialogs and mode state survive.
 * Keep the same live-region node so the changed summary can be announced.
 * @param {Element} app @param {import('../data/state.js').DashboardState} state @param {unknown} [identityEvidence]
 */
export function updateGameDetection(app, state, identityEvidence = null) {
  const content = app.querySelector("#game-detection-content");
  if (!content) return;
  const previous = content.querySelector("#game-detection-status");
  content.innerHTML = gameDetectionContent(state, identityEvidence);
  const current = content.querySelector("#game-detection-status");
  if (previous && current) current.replaceWith(previous);
  if (previous)
    previous.textContent = summary(detectGameDetails(state, identityEvidence));
}
