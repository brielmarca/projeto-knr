# Security review (static evidence)

Scope: Tauri desktop boundaries, frontend IPC validation/escaping, and CSP/configuration visible in this repository. This is a code-level review only. **No runtime Windows testing was performed. No external scanning, dependency changes, or production policy changes were made.**

## Evidence reviewed

- `src-tauri/tauri.conf.json` — window/CSP/capability wiring, global Tauri API disabled, NSIS current-user install.
- `src-tauri/capabilities/memory-snapshot.json` — explicit local main-window capability.
- `src-tauri/build.rs`, `src-tauri/src/main.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/ipc_tests.rs` — command registration, argument-free handlers, stable structured errors.
- `native/src/power/transaction.rs` — native power transaction `apply` and `restore` functions.
- `src/data/memory-ipc.js`, `src/data/service-ipc.js`, `src/data/state.js` — Tauri-only invocation, timeout, schema/allowlist validation, fail-closed UI state.
- `contracts/system-snapshot.ts` — strict snapshot schema (integer/finite/range/consistency checks, `strict()` objects).
- `src/ui.js`, `src/components/dashboard.js`, `src/interactions.js` — HTML escaping for dynamic strings.
- `tests/security-boundaries.test.js` — regression checks for the boundaries above.

## Positive boundaries (confirmed)

1. **Local main-window only capability.** `tauri.conf.json` assigns only `memory-snapshot`; the capability file (`src-tauri/capabilities/memory-snapshot.json`) is `local: true`, `windows: ["main"]`, permissions are only `allow-collect-system-snapshot` and `allow-collect-service-candidates`, and no `remote` section exists.
2. **No global Tauri API / no extra window URL.** `app.withGlobalTauri` is `false`; the single window has no external `url`.
3. **Narrow IPC surface.** `build.rs`/`main.rs` register exactly two commands. Both commands are argument-free, read-only, and run on a blocking worker; they do not accept paths/URLs/command strings and do not invoke shell/process APIs.
4. **No shell/filesystem/plugin expansion in Tauri deps.** `src-tauri/Cargo.toml` has no `tauri-plugin-shell/fs/http/dialog/process` dependencies and uses `default-features = false`.
5. **Frontend invokes fixed command names only.** `memory-ipc.js`/`service-ipc.js` call fixed command strings, gate on Tauri desktop detection, and apply timeouts.
6. **Snapshot validation fails closed.** `collectMemoryState` parses with `systemSnapshotSchema.safeParse`; invalid payloads become a generic validation error and disconnected/unavailable UI state (no raw payload rendering).
7. **Service inventory validation fails closed.** `parseServiceInventory` requires exactly one row per allowlisted service ID and a known state for each row. It ignores unknown row fields and returns a map of service IDs to states. The IPC collector returns `null` on validation failures, invocation errors, or timeouts.
8. **Error messages are sanitized/mapped.** Known IPC error codes map to fixed user messages; unknown errors fall back to generic text. Raw thrown values/stack details are not rendered.
9. **Dynamic HTML interpolation is escaped.** `escapeHtml` escapes `& < > " '`. The regression test covers a script/style-breaking payload.

## CSP / configuration weaknesses (actual, not fixed)

| Weakness | Evidence | Risk | Release note |
|---|---|---|---|
| Production `connect-src` allows broad `http:` and `https:` | `tauri.conf.json` CSP: `connect-src 'self' ipc: http://ipc.localhost http: https:` | If future frontend code (or injected script) reaches a fetch/XHR/WebSocket path, network exfiltration to arbitrary remote endpoints is not blocked by CSP. Current code has no such feature, but CSP is weaker than the "local-only" product boundary. | **Release blocker for a hardened desktop release claim.** Tighten to only required origins (likely `self` + IPC/local host) before claiming strict local-only CSP. |
| Production `style-src` includes `'unsafe-inline'` | `tauri.conf.json` CSP: `style-src 'self' 'unsafe-inline'` | Inline-style injection becomes easier to exploit if markup injection occurs. It also weakens defense-in-depth against CSS-based UI spoofing. | Hardening gap. Acceptable only with explicit risk acceptance; prefer non-inline styling/hashes/nonces where feasible. |
| Dev CSP allows `'unsafe-eval'` and localhost websocket/script | `devCsp` includes `script-src 'self' 'unsafe-eval' http://127.0.0.1:5173` and ws connect | Expected for Vite dev, but dangerous if ever reused outside dev. | Not a production blocker because it is dev-only, but keep dev/prod separation explicit. |
| No explicit script-src/object-src/base-uri/form-action/frame-ancestors directives in production CSP | Production CSP omits these directives (relies on `default-src 'self'`) | `default-src` provides a baseline restriction, but explicit directives are clearer for audits and reduce regressions when CSP is edited. Missing `base-uri`/`form-action` leaves room for base-tag/form-target abuse if markup injection ever occurs. | Low-risk hardening item. |

## Release blockers / evidence gaps

1. **CSP connect-src is broader than local-only intent (blocker for hardened claim).** Evidence: production CSP includes bare scheme sources `http:` and `https:` (`tauri.conf.json` `app.security.csp`), which permit network requests to any remote origin. Needs product decision + narrowed policy and validation in the real Tauri/WebView2 runtime before claiming strict local-only CSP.
2. **No runtime Windows/Tauri smoke verification in this review (blocker for release confidence).** Static tests and code inspection cannot prove WebView2/Tauri CSP/capability enforcement on Windows, NSIS behavior, or actual IPC denial for remote/unprivileged contexts.
3. **No signed-package / Authenticode evidence reviewed here.** `tests/windows-distribution.test.js` checks workflow/script strings only; this review did not execute packaging or verify signatures.
4. **Service candidate command currently has no dedicated shared frontend contract schema beyond allowlist parsing.** Parsing is defensive (`parseServiceInventory` fail-closed), but there is no shared Zod/contract schema file for service observations; a future change could drift without contract-test coverage.
5. **Escape helper exists, but safety depends on continued use.** Any new `innerHTML` interpolation of untrusted data without `escapeHtml` would regress this boundary; the static regression covers the helper/representative payload, not every template call site.

## Out of scope / not claimed

- No claim that Windows runtime IPC denial, CSP enforcement, or installer behavior was tested.
- No claim of malware scanning, dependency vulnerability scanning, or supply-chain audit.
- No production policy/config changes were applied.
- Desktop IPC exposes only the two read-only collectors. The native power transaction implements `apply` and `restore` outside that IPC surface. Native rollback on Windows remains unverified.
