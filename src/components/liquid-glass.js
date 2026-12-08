/** Static SVG filters; only the backdrop pixels are displaced, never text or controls. */
export function liquidGlassFilters() {
  return (
    '<svg class="glass-filter-defs" aria-hidden="true" width="0" height="0" xmlns="http://www.w3.org/2000/svg"><defs>' +
    filter("flaivor-glass-rim", "/glass-rim-wide.png", 18) +
    filter("flaivor-glass-panel", "/glass-rim-panel.png", 12) +
    "</defs></svg>"
  );
}
/** @param {string} id @param {string} map @param {number} scale */
function filter(id, map, scale) {
  return (
    '<filter id="' +
    id +
    '" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage href="' +
    map +
    '" x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="rim"/><feDisplacementMap in="SourceGraphic" in2="rim" scale="' +
    scale +
    '" xChannelSelector="R" yChannelSelector="G"/></filter>'
  );
}

/** @param {string | null} saved */
export function normalizeGlassMode(saved) {
  return saved === "lightweight" ? "lightweight" : "liquid";
}
export function initializeGlass() {
  let saved = null;
  try {
    saved = localStorage.getItem("flaivor-glass-mode");
  } catch {
    /* storage unavailable */
  }
  document.documentElement.dataset.glass = normalizeGlassMode(saved);
}
/** @param {string | null} next */
export function setGlassMode(next) {
  const mode = normalizeGlassMode(next);
  document.documentElement.dataset.glass = mode;
  try {
    localStorage.setItem("flaivor-glass-mode", mode);
  } catch {
    /* session only */
  }
  return mode;
}
