/** Optional service candidates, not measured savings. */
export const serviceCandidates = Object.freeze([
  Object.freeze({
    id: "Fax",
    name: "Fax",
    impact: "Fax send and receive functions become unavailable.",
    condition: "Only if you never use fax.",
  }),
  Object.freeze({
    id: "MapsBroker",
    name: "Downloaded Maps Manager",
    impact: "Offline maps may no longer work.",
    condition: "Only if no application needs downloaded maps.",
  }),
  Object.freeze({
    id: "RetailDemo",
    name: "Retail Demo Service",
    impact: "Retail demonstration functionality becomes unavailable.",
    condition: "Only on a personal PC that is not in retail demo mode.",
  }),
  Object.freeze({
    id: "Spooler",
    name: "Print Spooler",
    impact: "Printing, including some virtual PDF printers, can stop working.",
    condition: "Only if you do not print or use virtual printers.",
  }),
  Object.freeze({
    id: "WSearch",
    name: "Windows Search",
    impact:
      "File, email and Start menu search may become slower or incomplete.",
    condition: "Only if you accept reduced indexing functionality.",
  }),
]);
/** @param {readonly string[]} selected */
export function buildServicePreview(selected) {
  const unique = new Set(selected);
  return serviceCandidates
    .filter((service) => unique.has(service.id))
    .map((service) => ({
      ...service,
      action: "review-temporary-stop",
      currentState: "unverified",
      canApply: false,
    }));
}
