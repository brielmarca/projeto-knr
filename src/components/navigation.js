import { icon, status } from "../ui.js";
import { connectionLabel } from "../data/state.js";

/** @param {import('../data/state.js').DashboardState} state */
export function topNavigation(state) {
  return `<header class="topbar">
    <a class="brand" href="#home" aria-label="Flaivor Boost home"><span class="brand-mark"><img src="/flaivor-logo-transparent.png" width="38" height="38" alt="" /></span><strong>Flaivor</strong><span>Boost</span></a>
    <nav aria-label="Main navigation">
      <a href="#home" aria-current="page">Home</a>
      <a href="#modules">Optimize</a>
      <a href="#game-detection">Gaming</a>
      <a href="#performance">Performance</a>
      <a href="#tools">Tools</a>
      <a href="#restore">Restore Center</a>
    </nav>
    <div class="utilities">
      <button class="search-trigger" data-dialog="search" aria-label="Search modules (Control K)" aria-keyshortcuts="Control+k Meta+k">${icon("search")}<span>Search</span><kbd>Ctrl K</kbd></button>
      <button class="system-status" data-dialog="system" aria-label="View system connection status">${status(connectionLabel(state))}</button>
      <button class="icon-button" data-dialog="notifications" aria-label="Notifications" title="Notifications">${icon("bell")}</button>
      <button class="icon-button" data-dialog="settings" aria-label="Settings" title="Settings (Ctrl ,)" aria-keyshortcuts="Control+, Meta+,">${icon("settings")}</button>
      <button class="icon-button" data-dialog="profile" aria-label="Profile" title="Profile">${icon("user")}</button>
    </div>
  </header>`;
}
