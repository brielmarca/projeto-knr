import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "./tokens.css";
import "./styles.css";
import "./liquid-glass.css";
import {
  initializeGlass,
  liquidGlassFilters,
} from "./components/liquid-glass.js";
import { unavailableState } from "./data/state.js";
import { appShell, updateMemoryTelemetry } from "./components/dashboard.js";
import { bindInteractions } from "./interactions.js";
import { collectMemoryState, isTauri } from "./data/memory-ipc.js";

initializeGlass();
let state = unavailableState();
const desktop = isTauri();
if (desktop && import.meta.env.MODE === "mica-preview") {
  document.documentElement.dataset.nativeMica = "preview";
}
if (desktop) {
  state.memoryTelemetry = {
    status: "loading",
    message:
      "Reading physical memory and system-drive storage, and sampling CPU usage…",
  };
} else if (import.meta.env.DEV) {
  state = (await import("./data/mock.js")).mockState;
}
const app = document.querySelector("#app");
if (app) {
  app.innerHTML = liquidGlassFilters() + appShell(state);
  app.setAttribute("data-source", state.source);
  const refreshSystemConnection = bindInteractions(state);
  if (desktop) {
    const snapshotState = await collectMemoryState();
    Object.assign(state, snapshotState);
    updateMemoryTelemetry(app, state);
    refreshSystemConnection();
  }
}
