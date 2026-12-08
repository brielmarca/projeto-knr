import { modules } from "./components/modules.js";
import { escapeHtml as e, badge } from "./ui.js";
import { telemetryLabel } from "./data/state.js";
import { setGlassMode } from "./components/liquid-glass.js";
import { serviceCandidates } from "./data/service-plan.js";
import {
  boostProfiles,
  extremeOptions,
  getBoostProfile,
  buildProfilePreview,
} from "./data/boost-profiles.js";
import { collectServiceInventory } from "./data/service-ipc.js";

/** @param {import('./data/state.js').DashboardState} state */
export function bindInteractions(state) {
  const dialog = /** @type {HTMLDialogElement} */ (
    document.querySelector("#utility-dialog")
  );
  const title = /** @type {HTMLElement} */ (
    document.querySelector("#dialog-title")
  );
  const content = /** @type {HTMLElement} */ (
    document.querySelector("#dialog-content")
  );
  const feedback = /** @type {HTMLElement} */ (
    document.querySelector("#analysis-feedback")
  );
  const analyze = /** @type {HTMLButtonElement} */ (
    document.querySelector("#analyze")
  );
  const mock = state.source === "mock";
  let mode = "smart";

  /** @param {string} heading @param {string} markup */
  function openDialog(heading, markup) {
    title.textContent = heading;
    content.innerHTML = markup;
    if (!dialog.open) dialog.showModal();
  }

  /** @param {string} next */
  function selectMode(next) {
    mode = next;
    document.querySelectorAll("[data-mode]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.getAttribute("data-mode") === mode),
      );
    });
    feedback.textContent =
      mode === "advanced"
        ? "Advanced mode · Review individual modules before making changes."
        : mock
          ? "Preview only. No Windows settings will be changed."
          : "Connect the Windows engine to enable diagnostics.";
    feedback.removeAttribute("data-state");
  }
  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.addEventListener("click", () =>
      selectMode(button.getAttribute("data-mode") ?? "smart"),
    );
  });

  document
    .querySelector("#close-dialog")
    ?.addEventListener("click", () => dialog.close());
  // Search inputs otherwise consume Escape to clear text before the dialog sees it.
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  });
  document.querySelector("#custom-optimize")?.addEventListener("click", () => {
    selectMode("advanced");
    location.hash = "modules";
    document.querySelector("#modules")?.scrollIntoView({ block: "start" });
    /** @type {HTMLElement | null} */ (
      document.querySelector("#modules")
    )?.focus({ preventScroll: true });
  });

  function openBoostReview() {
    openDialog(
      "Boost profiles",
      '<div class="boost-review"><fieldset class="boost-review"><legend>Choose how you use this PC</legend><div class="profile-grid">' +
        boostProfiles
          .map(
            (p) =>
              '<label class="boost-service profile-choice"><input type="radio" name="boost-profile" value="' +
              e(p.id) +
              '"' +
              (p.id === "daily" ? " checked" : "") +
              "><span><strong>" +
              e(p.name) +
              "</strong><small>" +
              e(p.summary) +
              "</small></span></label>",
          )
          .join("") +
        '</div></fieldset><div id="profile-details" class="boost-review"></div><img class="boost-wallpaper" src="/flaivor-wallpaper.jpg" alt="Flaivor Boost purple desktop wallpaper preview"><a class="button" href="/flaivor-wallpaper.jpg" download="Flaivor-Boost-1920x1080.jpg">Download wallpaper</a><p class="dialog-note">Wallpaper application is manual. This is a review-only plan; no Windows changes have been applied.</p></div>',
    );
    const details = /** @type {HTMLElement} */ (
      content.querySelector("#profile-details")
    );
    /** @type {Map<string,string> | null} */
    let inventory = null;
    let current = getBoostProfile("daily");
    /** @type {boolean} */
    let loaded = false;
    function renderStatus() {
      for (const node of details.querySelectorAll("[data-service-state]")) {
        const observed = inventory?.get(
          node.getAttribute("data-service-state") ?? "",
        );
        node.textContent =
          "Status: " +
          (observed
            ? observed.replaceAll("_", " ")
            : loaded
              ? "unverified (Windows inventory unavailable)"
              : "checking…");
      }
    }
    function updateSelection() {
      const services = Array.from(
        details.querySelectorAll("[data-service-state-choice]:checked"),
        (node) => /** @type {HTMLInputElement} */ (node).value,
      );
      const debloat = Array.from(
        details.querySelectorAll("[data-debloat]:checked"),
        (node) => /** @type {HTMLInputElement} */ (node).value,
      );
      const consent = /** @type {HTMLInputElement | null} */ (
        details.querySelector("#extreme-consent")
      );
      const confirmed = consent?.checked ?? false;
      details.querySelectorAll("[data-debloat]").forEach((node) => {
        const input = /** @type {HTMLInputElement} */ (node);
        input.disabled = !confirmed;
        if (!confirmed) input.checked = false;
      });
      const plan = buildProfilePreview(
        current.id,
        services,
        debloat,
        confirmed,
      );
      const count = details.querySelector("#boost-plan-count");
      if (count)
        count.textContent =
          plan.services.length +
          " services selected for review. " +
          plan.debloat.length +
          " debloat categories selected. No changes applied.";
    }
    function renderProfile() {
      details.innerHTML =
        "<h3>" +
        e(current.name) +
        "</h3><p>" +
        e(current.summary) +
        '</p><div class="profile-policy"><div><strong>Preserve</strong><ul>' +
        current.preserve.map((x) => "<li>" + e(x) + "</li>").join("") +
        "</ul></div><div><strong>Review for optimization</strong><ul>" +
        current.review.map((x) => "<li>" + e(x) + "</li>").join("") +
        '</ul></div></div><fieldset class="boost-review"><legend>Optional background services</legend><p>Select only features you do not use. Running state alone does not establish that a service is safe to stop.</p>' +
        serviceCandidates
          .filter((s) => current.serviceIds.includes(s.id))
          .map(
            (s) =>
              '<label class="boost-service"><input type="checkbox" data-service-state-choice value="' +
              e(s.id) +
              '"><span><strong>' +
              e(s.name) +
              "</strong><small>" +
              e(s.condition) +
              " " +
              e(s.impact) +
              '</small><small data-service-state="' +
              e(s.id) +
              '">Status: checking…</small></span></label>',
          )
          .join("") +
        "</fieldset>" +
        (current.extreme
          ? '<fieldset class="boost-review extreme-review"><legend>Extreme debloat — optional removal review</legend><p>Designed for a dedicated gaming PC, not work or study. Office removal can require manual reinstallation and may not be reversible with System Restore. Back up files, settings and license information before proceeding. No blanket Microsoft package removal.</p><label class="boost-service"><input id="extreme-consent" type="checkbox"><span><strong>I understand the loss of functionality and want to review these removals.</strong></span></label>' +
            extremeOptions
              .map(
                (a) =>
                  '<label class="boost-service"><input type="checkbox" data-debloat value="' +
                  e(a.id) +
                  '" disabled><span><strong>' +
                  e(a.name) +
                  "</strong><small>" +
                  e(a.impact) +
                  "</small></span></label>",
              )
              .join("") +
            "</fieldset>"
          : "") +
        '<p id="boost-plan-count" role="status"></p><p class="dialog-note">Service inventory is read only. Installed app identity, dependencies, consent and restoration must be validated before changes can be enabled.</p><button class="button button-primary" disabled aria-describedby="boost-plan-count">Apply selected profile</button>';
      renderStatus();
      updateSelection();
    }
    content.querySelectorAll('input[name="boost-profile"]').forEach((node) =>
      node.addEventListener("change", () => {
        current = getBoostProfile(/** @type {HTMLInputElement} */ (node).value);
        renderProfile();
        const label = document.querySelector("#selected-boost-profile");
        if (label) label.textContent = current.name + " · review only";
      }),
    );
    details.addEventListener("change", updateSelection);
    renderProfile();
    void collectServiceInventory().then((result) => {
      inventory = result;
      loaded = true;
      if (details.isConnected) renderStatus();
    });
  }
  document
    .querySelector("#boost-review")
    ?.addEventListener("click", openBoostReview);
  /** @param {string} id */
  function showModule(id) {
    if (id === "services") return openBoostReview();
    const module = modules.find((item) => item.id === id);
    if (!module) return;
    openDialog(
      module.title,
      `${badge(mock ? "Development preview · Mock data" : "Windows engine not connected")}<p>${e(module.description)}</p><p class="dialog-note">${mock ? "This preview contains example findings only." : "No diagnostic findings are available yet."} Connect a Windows engine and verify a restore point before applying changes.</p><button class="button" disabled aria-describedby="apply-unavailable">Apply optimization</button><p class="dialog-note" id="apply-unavailable">Applying changes is unavailable without a Windows integration.</p>`,
    );
  }
  document.querySelectorAll("[data-module]").forEach((button) => {
    button.addEventListener("click", () =>
      showModule(button.getAttribute("data-module") ?? ""),
    );
  });

  function openSearch() {
    openDialog(
      "Search Flaivor Boost",
      '<label class="field-label">Find an optimization module<input type="search" id="module-search" placeholder="Search cache, services, gaming…" autocomplete="off" maxlength="100" /></label><div class="search-results" id="search-results"></div><p class="sr-only" role="status" id="search-count"></p>',
    );
    const input = /** @type {HTMLInputElement} */ (
      document.querySelector("#module-search")
    );
    const results = /** @type {HTMLElement} */ (
      document.querySelector("#search-results")
    );
    const count = /** @type {HTMLElement} */ (
      document.querySelector("#search-count")
    );
    function filterResults() {
      const query = input.value.trim().toLowerCase();
      const matches = modules.filter((module) =>
        `${module.title} ${module.description}`.toLowerCase().includes(query),
      );
      results.replaceChildren();
      for (const module of matches) {
        const button = document.createElement("button");
        button.className = "button";
        button.textContent = module.title;
        button.addEventListener("click", () => {
          dialog.close();
          location.hash = module.id;
          /** @type {HTMLElement | null} */ (
            document.getElementById(module.id)
          )?.focus();
        });
        results.append(button);
      }
      count.textContent = `${matches.length} modules found`;
      if (!matches.length) {
        const empty = document.createElement("p");
        empty.textContent = "No matching modules. Try “cache” or “power”.";
        results.append(empty);
      }
    }
    filterResults();
    input.addEventListener("input", filterResults);
    input.focus();
  }

  /** @param {string} name */
  function openUtility(name) {
    if (name === "search") return openSearch();
    if (name === "system")
      openDialog(
        "System connection",
        (state.memoryTelemetry
          ? `<p>${e(state.memoryTelemetry.message)}</p>${state.cpu ? `<p>CPU: ${e(String(state.cpu.physicalCoreCount))} physical cores / ${e(String(state.cpu.logicalCoreCount))} logical processors. CPU usage averaged over ${e(String(state.cpu.sampleDurationMs))} ms, collected once at startup; not live monitoring.</p>` : ""}${state.storage ? `<p>System drive ${e(state.storage.volume)}: ${e((state.storage.freeBytes / 1024 ** 3).toFixed(1))} GiB free, ${e((state.storage.usedBytes / 1024 ** 3).toFixed(1))} GiB used, ${e((state.storage.totalBytes / 1024 ** 3).toFixed(1))} GiB total. Capacity available to the current user; Windows quotas apply. Collected once at startup; not live monitoring.</p>` : "<p>System-drive storage is unavailable.</p>"}${state.memoryTelemetry.collectedAt ? `<p>Collected at <time datetime="${e(state.memoryTelemetry.collectedAt)}">${e(state.memoryTelemetry.collectedAt)}</time></p>` : ""}<p>CPU, physical memory, and system-drive storage collection are supported. Hardware health, diagnostics, protection, and restore status cannot be verified.</p>`
          : "<p>Windows telemetry is not connected. Hardware health, protection, and restore status cannot be verified.</p>") +
          (state.gpus
            ? `<p>GPU adapters collected once at startup; not live monitoring. VRAM is dedicated capacity, not usage or shared system memory.</p>${state.gpus.length === 0 ? "<p>No hardware GPU adapters reported.</p>" : state.gpus.map((gpu) => `<p>${e(gpu.name)} · Manufacturer: ${e(gpu.manufacturer ?? "Unavailable")} · Dedicated VRAM: ${gpu.vramBytes === null ? "Unavailable" : `${e((gpu.vramBytes / 1024 ** 3).toFixed(1))} GiB`}</p>`).join("")}`
            : "<p>GPU information is unavailable.</p>") +
          (mock
            ? '<p class="dialog-note">The dashboard currently displays labeled development fixtures from the Stitch design.</p>'
            : ""),
      );
    if (name === "notifications")
      openDialog(
        "Notifications",
        '<p>No notifications available.</p><p class="dialog-note">System notifications will appear when a Windows engine is connected.</p>',
      );
    if (name === "profile")
      openDialog(
        "Profile",
        '<p>Local dashboard · Balanced Performance</p><p class="dialog-note">No account is connected. The displayed profile is a UI preference, not an active Windows power plan.</p>',
      );
    if (name === "settings") {
      openDialog(
        "Settings",
        `<p>Default optimization mode for this session</p><div class="mode-switch" role="group" aria-label="Default optimization mode"><button data-setting="smart" aria-pressed="${mode === "smart"}">Smart Mode</button><button data-setting="advanced" aria-pressed="${mode === "advanced"}">Advanced</button></div><p class="dialog-note">${mock ? "Development preview uses sample data." : e(telemetryLabel(state)) + "."} Preferences are kept for this session only.</p>`,
      );
      const glassSettings = document.createElement("fieldset");
      glassSettings.className = "boost-review";
      glassSettings.innerHTML =
        '<legend>Appearance</legend><div class="mode-switch" role="group" aria-label="Glass quality"><button data-glass-mode="liquid">Liquid Glass</button><button data-glass-mode="lightweight">Lightweight</button></div><p class="dialog-note">Lightweight disables glass filters. System accessibility preferences take precedence.</p>';
      content.append(glassSettings);
      const syncGlass = () =>
        glassSettings
          .querySelectorAll("[data-glass-mode]")
          .forEach((button) =>
            button.setAttribute(
              "aria-pressed",
              String(
                button.getAttribute("data-glass-mode") ===
                  document.documentElement.dataset.glass,
              ),
            ),
          );
      syncGlass();
      glassSettings.querySelectorAll("[data-glass-mode]").forEach((button) =>
        button.addEventListener("click", () => {
          setGlassMode(button.getAttribute("data-glass-mode"));
          syncGlass();
        }),
      );
      content.querySelectorAll("[data-setting]").forEach((button) =>
        button.addEventListener("click", () => {
          selectMode(button.getAttribute("data-setting") ?? "smart");
          content
            .querySelectorAll("[data-setting]")
            .forEach((item) =>
              item.setAttribute(
                "aria-pressed",
                String(item.getAttribute("data-setting") === mode),
              ),
            );
        }),
      );
    }
  }
  document
    .querySelectorAll("[data-dialog]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        openUtility(button.getAttribute("data-dialog") ?? ""),
      ),
    );

  document.addEventListener("keydown", (event) => {
    if (event.repeat || event.altKey || !(event.ctrlKey || event.metaKey))
      return;
    if (event.key.toLowerCase() === "k" || event.key === ",") {
      event.preventDefault();
      openUtility(event.key === "," ? "settings" : "search");
    }
  });

  analyze.addEventListener("click", async () => {
    if (analyze.disabled) return;
    analyze.disabled = true;
    analyze.setAttribute("aria-busy", "true");
    const label = /** @type {HTMLElement} */ (analyze.querySelector("span"));
    label.textContent = mock ? "Loading sample…" : "Checking connection…";
    feedback.textContent = mock
      ? "Loading the development diagnostic fixture…"
      : "Checking Windows diagnostics availability…";
    feedback.removeAttribute("data-state");
    try {
      // Yield a paint so assistive technology and the button expose the busy state.
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      if (!mock)
        throw new Error(
          "Windows engine not connected. Connect the engine and try again.",
        );
      feedback.textContent =
        "Sample review ready · 4 example modules. No system scan or changes were performed.";
      feedback.dataset.state = "success";
    } catch (error) {
      feedback.textContent =
        error instanceof Error
          ? error.message
          : "Diagnostics unavailable. Please try again.";
      feedback.dataset.state = "critical";
    } finally {
      analyze.disabled = false;
      analyze.removeAttribute("aria-busy");
      label.textContent = "Analyze my PC";
    }
  });

  // A connection dialog may have been opened while the startup request was pending.
  return function refreshSystemConnection() {
    if (dialog.open && title.textContent === "System connection") {
      openUtility("system");
    }
  };
}
