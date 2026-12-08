import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gameDetectionContent,
  gameDetectionPanel,
} from "../src/components/games.js";

const native = (...names) => ({
  source: "native",
  processes: names.map((name, pid) => ({ name, pid, workingSetBytes: 0 })),
});

test("candidate cards say name match only and never verify identity or a match", () => {
  const html = gameDetectionContent(
    native("cs2.exe", "<img src=x onerror=window.injected=true>"),
  );
  assert.match(html, /Counter-Strike 2/);
  assert.match(html, /Name match only/);
  assert.match(html, /Identity is unverified/);
  assert.match(html, /Active match<\/span><strong>Unknown/);
  assert.doesNotMatch(html, /Identity verified/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /in match/i);
});

test("not-observed and unavailable cards remain distinguishable and honest", () => {
  const observed = gameDetectionContent(native());
  assert.match(observed, /Not in snapshot/);
  assert.match(observed, /does not prove the game is not installed or running/);
  assert.doesNotMatch(observed, /Telemetry unavailable/);
  assert.doesNotMatch(observed, /Identity verified/);

  const unavailable = gameDetectionContent({ source: "unavailable" });
  assert.match(unavailable, /Telemetry unavailable/);
  assert.match(unavailable, /was not collected, so this game was not checked/);
  assert.doesNotMatch(unavailable, /Not in snapshot/);
  assert.doesNotMatch(unavailable, /Name match only/);
});

test("mock previews and the panel never invent game detections", () => {
  const mock = gameDetectionContent({
    ...native("cs2.exe"),
    source: "mock",
  });
  assert.match(mock, /Development preview fixtures do not include/);
  assert.match(mock, /No game is reported as detected/);
  assert.doesNotMatch(mock, /Name match only/);

  const panel = gameDetectionPanel(native("VALORANT-Win64-Shipping.exe"));
  assert.match(panel, /id="game-detection"/);
  assert.match(panel, /aria-labelledby="games-title"/);
  assert.match(panel, /VALORANT/);
  assert.match(panel, /Name match only/);
  assert.doesNotMatch(panel, /<button/);
});

const identityEvidence = {
  source: "native",
  kind: "executable-identity",
  pid: 1,
  executable: "CS2.EXE",
};

test("validated identity evidence renders an honest verified card", () => {
  const html = gameDetectionContent(
    native("observer.exe", "cs2.exe"),
    identityEvidence,
  );
  assert.match(html, /Identity verified/);
  assert.match(
    html,
    /Validated native evidence confirmed the executable identity/,
  );
  assert.match(html, /Active match<\/span><strong>Unknown/);
  assert.match(html, /Not in snapshot/);
  assert.doesNotMatch(html, /in match/i);
});

test("the panel summary distinguishes verified, candidate, empty and unavailable", () => {
  const verified = gameDetectionPanel(
    native("observer.exe", "cs2.exe"),
    identityEvidence,
  );
  assert.match(
    verified,
    /Identity verified: Counter-Strike 2\. Active match unknown\./,
  );
  assert.doesNotMatch(verified, /Name match only/);

  const candidates = gameDetectionPanel(
    native("VALORANT-Win64-Shipping.exe", "cs2.exe"),
  );
  assert.match(
    candidates,
    /Name match only: VALORANT, Counter-Strike 2\. Active match unknown\./,
  );
  assert.doesNotMatch(candidates, /Identity verified/);

  assert.match(
    gameDetectionPanel(native()),
    /No supported game process names were observed\. Active match unknown\./,
  );
  assert.match(
    gameDetectionPanel({ source: "unavailable" }),
    /Game detection unavailable: process telemetry was not collected\./,
  );
});

test("cards persist one polite live region and reference the shared caveat", () => {
  const panel = gameDetectionPanel(native());
  assert.equal(panel.match(/role="status"/g)?.length, 1);
  assert.match(
    panel,
    /id="game-detection-status" role="status" aria-live="polite"/,
  );
  assert.match(
    panel,
    /aria-label="Supported game detection states" aria-describedby="games-note"/,
  );
  for (const id of ["valorant", "fortnite", "cs2"]) {
    assert.match(panel, new RegExp(`aria-labelledby="game-${id}-title"`));
    assert.match(panel, new RegExp(`aria-describedby="game-${id}-detail"`));
    assert.match(panel, new RegExp(`id="game-${id}-title"`));
    assert.match(panel, new RegExp(`id="game-${id}-detail"`));
  }
  assert.match(panel, /id="games-note"/);
});

test("crafted state fields never render a verified card", () => {
  const state = native("cs2.exe");
  state.processes[0] = {
    ...state.processes[0],
    path: "C:\\Games\\cs2.exe",
    signer: "Valve",
    activeMatch: true,
    verified: true,
  };
  Object.assign(state, { verified: true, identityEvidence });
  const html = gameDetectionContent(state);
  assert.match(html, /Name match only/);
  assert.doesNotMatch(html, /Identity verified/);
  assert.match(html, /Active match<\/span><strong>Unknown/);
});
