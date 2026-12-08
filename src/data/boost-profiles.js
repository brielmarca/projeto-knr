import { serviceCandidates } from "./service-plan.js";

/** Product policy, not an installed-app inventory or permission to mutate Windows. */
export const boostProfiles = Object.freeze([
  Object.freeze({
    id: "daily",
    name: "Daily & Work",
    summary: "Keep Windows ready for productivity, school and everyday use.",
    preserve: [
      "Office / Microsoft 365",
      "Printing and search",
      "OneDrive and productivity apps",
      "Accessibility",
    ],
    review: ["Unused fax and retail demonstration", "Optional startup apps"],
    serviceIds: ["Fax", "RetailDemo"],
    extreme: false,
  }),
  Object.freeze({
    id: "story",
    name: "Story & RPG",
    summary:
      "Prioritize sustained performance, image quality and stable frame times.",
    preserve: [
      "Game launchers and DRM",
      "Cloud saves",
      "Audio and controllers",
      "Shader cache and GPU runtimes",
      "Office",
    ],
    review: ["Optional background applications", "Power and thermal balance"],
    serviceIds: ["Fax", "MapsBroker", "RetailDemo"],
    extreme: false,
  }),
  Object.freeze({
    id: "online",
    name: "Online & Co-op",
    summary:
      "Keep multiplayer connectivity, voice chat and game compatibility.",
    preserve: [
      "Network, DNS and firewall",
      "Anti-cheat and launchers",
      "Voice chat and controllers",
      "Game updates and cloud saves",
      "Office",
    ],
    review: [
      "Unused background applications",
      "Network measurements and latency stability",
    ],
    serviceIds: ["Fax", "MapsBroker", "RetailDemo"],
    extreme: false,
  }),
  Object.freeze({
    id: "competitive",
    name: "Competitive Extreme",
    summary:
      "A dedicated gaming PC: minimize optional background work and review deep debloat.",
    preserve: [
      "Drivers and DirectX / Visual C++",
      "Network, firewall and anti-cheat",
      "Audio and input",
      "Windows servicing, recovery and security",
      "Microsoft Store, WebView2 and required game runtimes",
    ],
    review: [
      "Unused background services and startup apps",
      "Optional overlays and recording",
      "Optional AI apps and recommendations",
      "Optional Office removal and consumer apps",
    ],
    serviceIds: ["Fax", "MapsBroker", "RetailDemo", "Spooler", "WSearch"],
    extreme: true,
  }),
]);

export const extremeOptions = Object.freeze([
  Object.freeze({
    id: "office",
    name: "Microsoft 365 / Office",
    impact:
      "Word, Excel, PowerPoint and Outlook may become unavailable. Reinstallation may require the installer, account and license; local settings and data must be backed up.",
  }),
  Object.freeze({
    id: "ai",
    name: "Optional AI features",
    impact:
      "Review installed Copilot consumer app and supported optional AI settings. Availability depends on Windows version and edition. Do not remove system runtimes.",
  }),
  Object.freeze({
    id: "consumer",
    name: "Unused consumer apps",
    impact:
      "Review exact installed optional apps individually. Keep Microsoft Store, Gaming Services, dependencies and anything needed by your games.",
  }),
  Object.freeze({
    id: "overlays",
    name: "Unused recording and overlays",
    impact:
      "Recording, capture and overlay features may be unavailable. Keep anything required by your game or accessibility setup.",
  }),
]);

/** @param {unknown} id */
export function getBoostProfile(id) {
  return boostProfiles.find((p) => p.id === id) ?? boostProfiles[0];
}

/** @param {unknown} id @param {readonly string[]} selectedServices @param {readonly string[]} selectedDebloat @param {boolean} confirmed */
export function buildProfilePreview(
  id,
  selectedServices = [],
  selectedDebloat = [],
  confirmed = false,
) {
  const profile = getBoostProfile(id);
  const services = serviceCandidates.filter(
    (s) => profile.serviceIds.includes(s.id) && selectedServices.includes(s.id),
  );
  const debloat =
    profile.extreme && confirmed
      ? extremeOptions.filter((a) => selectedDebloat.includes(a.id))
      : [];
  return {
    profileId: profile.id,
    services,
    debloat,
    requiresInstalledInventory: true,
    canApply: false,
  };
}
