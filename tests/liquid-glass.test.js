import test from "node:test";
import assert from "node:assert/strict";
import {
  liquidGlassFilters,
  normalizeGlassMode,
} from "../src/components/liquid-glass.js";
test("glass modes reject unexpected stored values", () => {
  assert.equal(normalizeGlassMode("lightweight"), "lightweight");
  assert.equal(normalizeGlassMode(null), "liquid");
  assert.equal(normalizeGlassMode("arbitrary"), "liquid");
});
test("static filters use local maps and no animated primitives", () => {
  const svg = liquidGlassFilters();
  assert.match(svg, /feDisplacementMap/);
  assert.match(svg, /href="\/glass-rim-wide.png"/);
  assert.doesNotMatch(svg, /<animate|feTurbulence|https?:\/\/(?!www.w3.org)/);
});

test("native mica is opt-in and preserves main window identity", async () => {
  const { readFileSync } = await import("node:fs");
  const base = JSON.parse(
    readFileSync(
      new URL("../src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  );
  const preview = JSON.parse(
    readFileSync(
      new URL("../src-tauri/tauri.mica-preview.conf.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(base.app.windows[0].transparent, undefined);
  assert.deepEqual(preview.app.windows[0], {
    ...base.app.windows[0],
    transparent: true,
    windowEffects: { effects: ["micaLight"] },
  });
  assert.equal(preview.app.security, undefined);
});
