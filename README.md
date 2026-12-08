<p align="center"><img src="public/flaivor-logo.webp" width="128" alt="Flaivor Boost FB logo" /></p>
<h1 align="center">Flaivor Boost</h1>

<p align="center">
  <strong>Violet glass Windows performance dashboard — polished frontend and desktop shell, honest about what is not built yet.</strong>
</p>

<p align="center">
  <a href="https://github.com/brielmarca/projeto-knr/actions/workflows/windows-desktop-build.yml"><img src="https://img.shields.io/github/actions/workflow/status/brielmarca/projeto-knr/windows-desktop-build.yml?branch=main&label=windows%20build&style=flat-square" alt="Windows desktop build workflow status"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.12-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22.12 or newer">
  <img src="https://img.shields.io/badge/vite-7-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 7">
  <img src="https://img.shields.io/badge/tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2">
  <img src="https://img.shields.io/badge/license-not%20declared-9CA3AF?style=flat-square" alt="No license file declared yet">
</p>

<p align="center">
  <a href="#overview">Overview</a> ·
  <a href="#demonstration">Demonstration</a> ·
  <a href="#features">Features</a> ·
  <a href="#technology-stack">Stack</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#development-setup">Development</a> ·
  <a href="#windows--tauri-build">Windows build</a> ·
  <a href="#project-status">Status</a> ·
  <a href="#roadmap--current-priorities">Roadmap</a>
</p>

---

## Overview

Flaivor Boost is a desktop-first dashboard UI for reviewing Windows performance work: hardware overview, diagnostic baseline, and a grid of optimization modules. This repository contains two working pieces:

- **A production frontend** — vanilla JavaScript ES modules, compiled Tailwind 3, built with Vite. `screen.png` and the current product brief are the visual authority; the implementation follows them closely.
- **A Tauri 2 desktop shell** — the same frontend packaged into a native Windows window and NSIS installer, with a validated read-only CPU, memory, system-drive, and best-effort process-name snapshot displayed at startup.

Everything is designed around one rule: **missing data stays missing**. CPU, physical memory, and system-drive storage are collected in the Windows desktop app. Other hardware metrics, findings, benchmarks, and restore status remain unavailable/unknown, and applying changes stays disabled.

> **Flaivor Boost transition:** The visible product name is being migrated from KRZ Boost. Internal package names, bundle identifier, executable, and GitHub workflow artifact names remain unchanged for compatibility until Windows installer migration is verified. No game-specific tuning, network route optimization, or system-changing boost is implemented yet. See [the gaming plan](docs/GAMING-ROADMAP.md).
>
> **Integration status:** `native/` collects CPU, physical memory, and system-drive storage on Windows, and `contracts/` defines the v1 snapshot. CPU includes model, logical/physical core counts, sampled usage, and actual sample duration. Storage includes the Windows installation drive, total/free/used bytes and free percentage, respecting the current user's disk quotas. The first CPU collector supports a single Windows processor group; see [native collection details](native/README.md). There is no Windows Agent, PowerShell or shell execution, API client, backend, PostgreSQL, or optimization/restore-point logic. `backend/` remains a placeholder. `VITE_API_URL` is reserved for a future integration; see `.env.example`.

---

## Demonstration

<p align="center">
  <img src="screen.png" width="90%" alt="KRZ Boost approved design: dark dashboard with hardware strip, hero panel and system orb, baseline card, and optimization modules">
</p>
<p align="center"><sub>Approved <code>screen.png</code> design reference — the visual authority the implementation reproduces.</sub></p>

The live app renders the same layout with honest data states:

| Run mode                             | What you see                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `npm run dev` (development)          | Fixtures from the Stitch design, always labeled **"Development preview · Mock data"**                  |
| `npm run preview` (production build) | Disconnected/unknown values — "Windows telemetry · Not connected", "Analysis required", "Not verified" |

`npm run test:e2e` writes full-page screenshots at 1440×900, 1920×1080, 1366×768 and 1280×720 to `test-results/` (git-ignored, regenerated per run).

---

## Features

**Implemented**

- [x] Read-only game candidate detection from the validated process snapshot for VALORANT, Fortnite, and Counter-Strike 2 — exact name matches are labeled unverified, no active match is inferred, missing telemetry stays unavailable, and `verified` is reserved for validated identity evidence that no current source provides
- [x] Dashboard shell matching the approved design: hardware strip, hero panel with concentric system orb, baseline card, optimization module grid
- [x] Strict separation of mock and real data — mock fixtures are loaded only behind Vite's compile-time `DEV` branch and are excluded from production bundles
- [x] Disconnected production telemetry: no invented measurements, health scores, benchmarks, or restore guarantees
- [x] Disabled-by-default "Apply optimization" actions with explicit reasons until a Windows integration exists
- [x] Module search dialog (Ctrl/Cmd+K) with live filtering, empty state, focus management, and escaped dynamic content
- [x] Settings dialog (Ctrl/Cmd+,) plus system, notifications, and profile dialogs using native `<dialog>`
- [x] Smart / Advanced mode switch as a session preference with `aria-pressed` state
- [x] Real in-page navigation anchors for Home, Optimize, Gaming, Performance, Tools, Restore Center
- [x] Accessible by default: skip link, landmarks, `aria-live` analysis feedback, focus restore after Escape, keyboard-operable dialogs
- [x] Desktop layouts verified at 1440×900, 1920×1080, 1366×768 and 1280×720 with zero automated axe violations
- [x] Reduced-motion and forced-colors stylesheets
- [x] Shared design tokens (`src/tokens.css`) and reusable Card/Button/Badge/Status styles (`src/styles.css`)
- [x] Tauri 2 desktop shell: one local-main-window memory capability, no global Tauri API, restrictive CSP, current-user NSIS install
- [x] Read-only Rust CPU, physical-memory, and system-drive collector, typed IPC command, and validated frontend snapshot; explicit unsupported-platform errors on Linux
- [x] Windows x64 CI workflow producing installer and executable artifacts
- [x] Quality gate: formatting, ESLint, strict JSDoc typechecking, Node tests, production build, browser tests

**Not implemented yet**

- [ ] Broader telemetry / Agent integration (other hardware, diagnostics, restore verification)
- [ ] Backend service and API client (`VITE_API_URL` is reserved and unused)
- [ ] PostgreSQL persistence (`backend/` is a placeholder)
- [ ] Applying optimizations, system changes, and restore-point creation or verification
- [ ] Production icon artwork (current icon reuses the KRZ bolt mark)
- [ ] Manual Windows screen-reader and native-shell testing
- [ ] A published `LICENSE` file

---

## Tech Stack

| Category          | Choices                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Language**      | Vanilla JavaScript ES modules — no UI framework; Vite is build tooling only                                                      |
| **Types**         | TypeScript 5.9 in strict mode via JSDoc annotations (`tsc --noEmit`, `checkJs`)                                                  |
| **Styling**       | Tailwind CSS 3 compiled locally through PostCSS + Autoprefixer, custom tokens in `src/tokens.css`, Inter via `@fontsource/inter` |
| **Build**         | Vite 7 (two HTML entries: `index.html`, `code.html`)                                                                             |
| **Desktop**       | Tauri 2 (Rust ≥ 1.77.2), NSIS bundling, `src-tauri/`                                                                             |
| **Testing**       | Playwright + `@axe-core/playwright` browser tests, `node --test` unit tests                                                      |
| **Lint / format** | ESLint 9 (flat config), Prettier 3                                                                                               |
| **CI**            | GitHub Actions on `windows-latest` (`.github/workflows/windows-desktop-build.yml`)                                               |

---

## Architecture

```mermaid
flowchart TD
    A["index.html / code.html"] --> B["src/main.js"]
    B -->|"dev build: import.meta.env.DEV"| C["src/data/mock.js — labeled preview fixtures"]
    B -->|"production build"| D["src/data/state.js — disconnected / unknown state"]
    C --> E["src/components/ — shell, navigation, hardware, orb, modules"]
    D --> E
    E --> F["src/ui.js — escaped templates, icons, badges"]
    F --> G["src/interactions.js — dialogs, shortcuts, mode, analysis feedback"]
    G --> H["Browser via Vite dev / preview server"]
    H --> I["Tauri 2 WebView window (src-tauri)"]
    I --> J["NSIS installer — Windows x64"]
    K["backend/ — placeholder"] -.->|reserved integration point| D
    I -->|validated startup snapshot| L["native/ — Windows CPU, memory, and system drive"]
    L --> M["contracts/ — snapshot v1"]
```

Key rules encoded in the code:

- `src/data/state.js` defines disconnected state and maps validated native CPU, memory, and system-drive snapshots. `src/data/memory-ipc.js` invokes IPC only in Tauri and validates with the shared contract; fixtures never substitute for missing data.
- `src/data/mock.js` is development-only. Vite's compile-time `DEV` branch keeps it out of production, and browser tests assert that production never displays sample telemetry even with a `?mock=true` query parameter.
- `src/data/game-detection.js` matches only the reviewed executable names from an available native process list. A match is a candidate; `verified` requires explicit, separately validated executable-identity evidence and cannot be produced by fields added to a snapshot entry. An active match always stays unknown, no game process is opened, and the list is not re-enumerated. The v1 snapshot has no identity evidence, so the verified badge is unreachable in the current app.
- Dynamic text is escaped through `src/ui.js` before interpolation into trusted templates.
- The Tauri shell grants only `collect_system_snapshot` to the local `main` window, keeps `withGlobalTauri: false`, and allows IPC through its CSP. Remote origins and other windows cannot invoke the collector.

### Repository layout

- `src/tokens.css` — neutral/red/green palette, spacing, radii, motion, contrast-tuned muted text and button red
- `src/styles.css` — shared Card, Button, Badge, StatusIndicator and desktop layout styles
- `src/components/` — app shell, navigation, hardware metrics, original concentric system orb, optimization cards
- `src/interactions.js` — mode selection, local module search, native dialogs, keyboard shortcuts, explicit analysis feedback
- `src/data/` — typed dashboard state, Tauri-only snapshot adapter, and development-only screenshot fixtures
- `src-tauri/` — Tauri 2 configuration, Rust entry point, icons
- `native/` — read-only Windows CPU, memory, and system-drive collector; unsupported elsewhere
- `contracts/` — standalone v1 snapshot schema and contract tests
- `tests/` — Node unit tests and Playwright browser tests (keyboard, search, dialogs, mock isolation, layouts, axe)
- `DESIGN.md` — legacy reference; contains superseded colors, glass treatments, and navigation guidance

---

## Getting Started

**Requirements:** Node.js 22.12+ (verified with Node.js 24).

```sh
npm ci
npm run dev
```

Open the local URL Vite prints (bound to `127.0.0.1:5173`, matching Tauri's `devUrl`). Both `/` and `/code.html` load the dashboard.

```sh
npm run build     # production bundle (disconnected telemetry)
npm run preview   # serve the production bundle
```

### Validation

```sh
npm run format            # Prettier write (src, tests, config, index.html)
npm run check             # format:check + lint + typecheck + node tests + build
npx playwright install chromium
npm run test:e2e          # browser tests against dev and preview servers
```

Browser tests cover mock isolation, keyboard and search/dialog behavior, disconnected error states, and desktop layouts at the four supported sizes, running axe checks and saving full-page screenshots under `test-results/`.

Automated accessibility checks do not replace manual Windows screen-reader and native-shell testing.

---

## Windows & Tauri build

The existing Vite frontend is packaged as a Tauri 2 desktop application. At startup, the UI reads one CPU, physical-memory, and system-drive snapshot through the native command and validates it before rendering. The CPU card shows model, physical/logical cores, sampled usage and sample duration; memory shows used/total GiB and usage percentage; storage shows its volume, free/total GiB and percentage free. The system connection dialog shows the collection timestamp, used storage, and quota semantics. This is not live monitoring; reload to collect again. Unsupported platforms or CPU topology, invalid responses, collection errors, or a five-second timeout leave telemetry explicitly unavailable. Browser production stays disconnected and browser development retains labeled fixtures. See [the IPC reference and checks](src-tauri/README.md). No Agent, PowerShell, backend, PostgreSQL, or optimization engine is bundled.

Root `npm ci` also builds the local `@krz/contracts` package via `prepare`. After changing the shared schema, run `npm run build --prefix contracts` before developing the frontend.

The native snapshot also includes read-only DXGI GPU information for multiple
hardware adapters. The existing GPU card summarizes them; the system connection
dialog lists each name, manufacturer, and dedicated VRAM capacity. Unknown VRAM
or vendor remains unavailable. Shared RAM is never counted as VRAM, and GPU usage
and health are not inferred. See `native/README.md` for collection limits and
`contracts/README.md` for nullable GPU fields.

```sh
npm run desktop:dev    # starts Vite and opens a native desktop window
npm run desktop:build  # builds an NSIS installer (Windows)
```

- `desktop:dev` requires Rust and the platform-specific Tauri development prerequisites.
- `desktop:build` creates an NSIS installer with `currentUser` install mode; The Windows CI workflow builds and verifies a single public `Flaivor Boost Setup.exe` artifact. It includes the application assets and an official WebView2 bootstrapper; internet is required only if the runtime is missing. A successful Windows run is required before distribution.
- **Configuration:** `VITE_API_URL` is compile-time, public configuration set in the build environment (see `.env.example`). No API client exists yet, so the variable does not change current unavailable behavior; it is never hardcoded into Tauri and never holds secrets. The sole Tauri capability permits read-only snapshot collection from the local main window.
- **Window:** 1280×800 default, 1000×650 minimum, centered and resizable.
- **Icon:** approved violet FB monogram.

A web build or Linux check does not prove Windows installer or native behavior — verify on Windows or through the workflow.

---

## Project status

| Area                                                                 | State                                             |
| -------------------------------------------------------------------- | ------------------------------------------------- |
| Dashboard UI vs. approved design                                     | Implemented and browser-tested                    |
| Honest disconnected/mock data behavior                               | Implemented and asserted by tests                 |
| Accessibility (automated axe, keyboard, reduced motion)              | Implemented; manual Windows testing still pending |
| Web packaging (Vite production build)                                | Working                                           |
| Windows desktop shell (Tauri 2 + NSIS)                               | Working shell; CI workflow in place               |
| Native CPU, memory, and system-drive collector + IPC | Implemented; validated startup snapshot displayed in Tauri |
| Windows Agent / backend / database / optimization engine | **Not started** — placeholders only |

The product is a truthful, accessible UI foundation. It deliberately refuses to simulate scans, findings, performance gains, restore points, or optimizations as real operations.

---

## Roadmap / current priorities

Ordered priorities, not committed dates:

1. **Define real interfaces first** — establish contracts before wiring any integration, keeping privileged operations out of frontend code.
2. **Broader telemetry** — extend the CPU, memory, and system-drive integration with verified sources and schemas, preserving unavailable/unknown semantics for missing values.
3. **Backend + persistence** — implement the API behind the reserved `VITE_API_URL` and populate the `backend/` placeholder, extending contracts as needed.
4. **Authorized system operations** — only with explicit authorization and verified results; never promise restoration without evidence.
5. **Desktop polish** — final icon artwork, Windows manual accessibility testing, installer verification.

---

## License and Contact

No `LICENSE` file has been published yet; until one is added, all rights are reserved by the author.

Questions, feedback, or bug reports: open an issue at [github.com/brielmarca/projeto-knr/issues](https://github.com/brielmarca/projeto-knr/issues).

### Competitive Boost preview
Opt-in service candidates and a static 1920×1080 wallpaper for manual installation. Read-only service status is implemented, but no Windows services are stopped and no wallpaper is automatically applied yet.

### Installing the Windows beta
Download the verified `Flaivor Boost Setup.exe` (when available), run it, then open Flaivor Boost from the Start menu or its shortcut. It is a native Tauri window, not a website: no Chrome, Node.js, Rust, Git checkout or localhost server is required. Only Microsoft WebView2 may need to be installed automatically by the setup. The internal executable remains `krz-boost.exe` for identity compatibility. Preview installers may be unsigned; verify the source and SHA256 and do not disable SmartScreen. No public release or source license change has been performed. See [Windows release requirements](docs/WINDOWS-RELEASE.md).
