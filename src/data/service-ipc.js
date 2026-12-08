import { invoke, isTauri } from "@tauri-apps/api/core";
import { serviceCandidates } from "./service-plan.js";

const allowedStates = new Set([
  "running",
  "stopped",
  "paused",
  "transitioning",
  "not_installed",
  "access_denied",
  "unknown",
]);
/** @param {unknown} value @returns {Map<string,string> | null} */
export function parseServiceInventory(value) {
  if (!Array.isArray(value) || value.length !== serviceCandidates.length)
    return null;
  /** @type {Map<string,string>} */
  const rows = new Map();
  for (const row of value) {
    if (
      !row ||
      typeof row !== "object" ||
      typeof row.id !== "string" ||
      typeof row.state !== "string" ||
      !serviceCandidates.some((c) => c.id === row.id) ||
      !allowedStates.has(row.state) ||
      rows.has(row.id)
    )
      return null;
    rows.set(row.id, row.state);
  }
  return rows;
}
/** @param {{isDesktop?:()=>boolean, invokeCommand?:(command:string)=>Promise<unknown>,timeoutMs?:number}} [options] */
export async function collectServiceInventory({
  isDesktop = isTauri,
  invokeCommand = invoke,
  timeoutMs = 5000,
} = {}) {
  if (!isDesktop()) return null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  try {
    const data = await Promise.race([
      invokeCommand("collect_service_candidates"),
      new Promise((_, reject) => {
        timer = setTimeout(reject, timeoutMs);
      }),
    ]);
    return parseServiceInventory(data);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
