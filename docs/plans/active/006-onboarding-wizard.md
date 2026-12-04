---
id: 6
status: in_progress
depends_on: [5]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/config.test.ts, src/engine.test.ts, src/desktop/host.test.ts, src/desktop/save-form.test.ts]
code: [src/config.ts, src/engine.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs, src/desktop/host.ts, src/desktop/save-form.ts, src/desktop/pill.ts, src/desktop/settings.ts, desktop/settings.html, desktop/style.css, .env.example]
log: docs/plans/logs/006-onboarding-wizard.md
invariants: [INV-3, INV-4, INV-6, INV-7]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src/config.ts, src/config.test.ts, src/engine.ts, src/engine.test.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs, src/desktop/, desktop/settings.html, desktop/style.css, .env.example]
proof: node --test src/config.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts, pnpm test, pnpm run build:desktop, cargo test in src-tauri/, Windows CI, and node scripts/merge-pr.mjs --check
---

# 006: Eaglesoft and office onboarding wizard

## Goal

Add a PHI-free foreground window/program and Windows admin-elevation (UIPI) detector, a 60-second interactive key tester inside Settings that marks tested keys verified locally, and an explicit per-provider HIPAA BAA acknowledgement gate before Live mode (`INV-7`).

## Done when

- [ ] `src-tauri/src/keys.rs` and `src-tauri/src/lib.rs` expose a PHI-free `detect_foreground(window_match, program_match)` command returning only `supported`, `hasWindow`, executable basename `programName` (never full path or raw title, `INV-3`), `titleMatches`, `programMatches`, `selfElevated`, `targetElevation`, and `uipiStatus` (`ok` | `blocked` | `unknown`), plus a settings-only `test_send_keys` command (1 to 8 keys, enforcing `target_matches` before every keystroke, `INV-4`), with cross-platform and Windows Rust unit tests.
- [ ] `src/config.ts`, `src/engine.ts`, `src/desktop/pill.ts`, and `.env.example` enforce per-provider HIPAA BAA acknowledgement (`PERIOKEY_BAA_ACK`, `parseBaaAck`, `baaAcknowledgedFor`, `missingBaaNote`) so Live mode blocks Start before opening any speech connection when the active provider has no BAA acknowledged, while Practice mode works without a BAA (`INV-7`), proven by `src/config.test.ts` and `src/engine.test.ts`.
- [ ] `src/desktop/onboarding.ts` and `src/desktop/onboarding.test.ts` implement and test PHI-free foreground parsing/UIPI messages, 60-second key tester plans (`digits`/after-each-depth, `ten_to_fifteen`, `bleeding`, `undo`, `skip`, `prev_tooth`) with target guards before `test_send_keys`, and local `verified` mark persistence compatible with `sameChecked` and `profilesWith`.
- [ ] `src/desktop/save-form.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, and `desktop/style.css` wire the per-provider HIPAA BAA checkbox, the foreground/UIPI detector UI, and the 60-second interactive key tester UI (3s countdown with cancel + local "Mark verified" / "Unmark" persisted via `settingsState.exclusive`), passing `pnpm test`, `pnpm run build:desktop`, `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check`.

## Not in this slice

- Additional shipped PMS profile JSON files and custom profile manager (Slice 007).
- Speech reconnect hardening, USB mic hot-swap, and 32-tooth Practice drill (Slice 008).
- macOS native `CGEvent` key injection and Accessibility permission check (Slice 009).

## Tasks

1. **PHI-free foreground/UIPI detector in Rust and per-provider HIPAA BAA gate (`INV-7`) (`build/006-uipi-and-baa-gate`)**:
   - `src-tauri/src/keys.rs`:
     - Add `ElevationState` (`Standard`, `Elevated`, `AccessDenied`, `Unknown`, `snake_case`), `UipiStatus` (`Ok`, `Blocked`, `Unknown`, `snake_case`), and `ForegroundReport` (`camelCase`: `supported`, `has_window`, `program_name: Option<String>`, `title_matches`, `program_matches`, `self_elevated: Option<bool>`, `target_elevation`, `uipi_status`).
     - Add cross-platform pure helpers with unit tests: `program_file_name(path)` (basename only after `\` or `/`, `None` on empty/trailing slash), `classify_uipi(self_elevated, target)` (`Some(false)` + `Elevated | AccessDenied` => `Blocked`; `Some(false)` + `Standard` or `Some(true)` + `Standard | Elevated` => `Ok`; else `Unknown`), and `build_foreground_report(...)` (clears `program_name`/matches and sets `Unknown` when `!supported` or `!has_window`).
     - Windows (`mod win`): check current process elevation via `GetCurrentProcess` + `OpenProcessToken(..., TOKEN_QUERY)` + `GetTokenInformation(..., TokenElevation)` (always close handles); inspect foreground process via `GetWindowThreadProcessId` + `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `QueryFullProcessImageNameW` + `OpenProcessToken`/`GetTokenInformation` (mapping `ERROR_ACCESS_DENIED` to `ElevationState::AccessDenied`, always closing handles); check `title_matches(front, &window_match.to_lowercase())`; never return or log raw window titles or full paths (`INV-3`). Add `#[cfg(target_os = "windows")]` test asserting `self_is_elevated().is_some()`.
     - Add `pub fn test_send_keys(keys, delay_ms, window_match, program_match) -> String`: reject 0 keys or > 8 keys; on Windows run the same `SendInput` + per-key `GetForegroundWindow` + `matches` + `modifier_held()` loop without consulting the pill's `STOPPED_UP_TO`; on non-Windows return `"ERR live typing needs Windows"`. Add cross-platform bounds tests.
   - `src-tauri/src/lib.rs`:
     - Add Tauri commands `detect_foreground(window, window_match, program_match)` (allowed for `"settings"` and `"pill"` windows only via testable helper) and async `test_send_keys(window, keys, delay_ms, window_match, program_match)` (allowed for `"settings"` window only via testable helper, running on `spawn_blocking`). Register both in `generate_handler!`.
   - `src/config.ts`, `src/engine.ts`, `src/desktop/pill.ts`, `.env.example`:
     - Add `parseBaaAck(raw)` (comma-separated `"deepgram"` / `"openai"`, trimmed, lowercased, deduplicated; ignores unknown tokens like `"true"`/`"yes"`/`"all"`), `Config.baaAcknowledged`, `baaAcknowledgedFor(config)`, and `missingBaaNote(config)`.
     - Add optional `noBaaNote?: string` to `EngineDeps`; in `startListening()` after `configBlock`, refuse Live mode before opening any speech session when `!baaAcknowledgedFor(config)`; expose `baaAcknowledged` in `broadcastState()`; pass desktop `noBaaNote` in `src/desktop/pill.ts`; document blank `PERIOKEY_BAA_ACK=` in `.env.example`.
     - Add unit tests in `src/config.test.ts`, `src/engine.test.ts` (update existing Live tests expecting listening to start with `PERIOKEY_BAA_ACK: "openai"` + add weakening reason in `docs/weakenings/build-006-uipi-and-baa-gate.md`, plus add dedicated `INV-7` tests), `src/desktop/host.test.ts`, and Rust tests. Run `pnpm test`, `pnpm run build:desktop`, `cargo fmt --check`, `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Stamp final commit `Verified: tests, checks`.

2. **Onboarding wizard, 60-second interactive key tester, and BAA UI in Settings (`build/006-onboarding-wizard`)**:
   - Create `src/desktop/onboarding.ts`:
     - Types and `parseForegroundReport(raw)` (rejects/drops any `programName` with `/`, `\`, or control chars), `detectForeground(windowMatch, programMatch, invoke)`, and `describeForeground(report, profileLabel)` (PHI-free summary + explicit Windows admin/UIPI warning when `uipiStatus === "blocked"`).
     - `KEY_TEST_STEPS` (`digits` -> `after_each_depth` `[3, 2, 3]`, `ten_to_fifteen` -> `[12]`, `bleeding`, `undo`, `skip`, `prev_tooth`), `buildKeyTestPlan(stepId, profile)` (encoded `Keystroke[]`, `describeKey` preview, or error when unset), and `runKeyTest(stepId, profile, invoke)` (requires non-empty `window_match` and `parseProgramMatch` before invoking `test_send_keys`, `INV-4`).
     - `updateBaaAckEnv(existing, provider, acknowledged)` and `withVerifiedFlag(settings, profileName, formEdits, onForm, field, verified)` reusing `save-form.ts` hidden-field preservation and `sameChecked`/`profilesWith` so marking a key verified saves validated form values + `verified[field]` without wiping unrelated hidden fields or checks.
   - Update `src/desktop/save-form.ts`: add optional `baaAck?: () => boolean` to `SettingsForm`, update `env.PERIOKEY_BAA_ACK` on Save when provided, and share the hidden-field preservation helper with `onboarding.ts`.
   - Update `desktop/settings.html`, `desktop/style.css`, and `src/desktop/settings.ts`:
     - Add per-provider HIPAA BAA checkbox and status badge in Mode/Settings pane (label and checked state follow chosen provider).
     - Add "Office setup & 60-second key tester" pane: foreground/UIPI detector ("Detect active window (3s)" with cancel, status line, "Use detected program", "Mark window & program verified" when matched) and 6-row interactive key tester (live key preview, verified badge, "Send test (3s)" with cancel, "Mark verified" / "Unmark" persisted via `settingsState.exclusive` and announced to pill).
   - Add unit tests in `src/desktop/onboarding.test.ts` and `src/desktop/save-form.test.ts`. Run `pnpm test`, `pnpm run build:desktop`, `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Stamp final commit `Verified: tests, checks`.

## Decision log

- Per-provider HIPAA BAA acknowledgement (`PERIOKEY_BAA_ACK` listing `deepgram` and/or `openai`) instead of a single boolean, so signing a BAA with one provider never silently unlocks Live mode for the other (`INV-7`).
- Dedicated `test_send_keys` Tauri command restricted to the `settings` window and capped at 8 keys, reusing the exact `SendInput` + `target_matches` + `modifier_held` loop without sharing the pill's `STOPPED_UP_TO` token counter (`INV-4`).
- Task 1 builder: `detect_foreground` returns `Result<ForegroundReport, String>`, so a window other than `settings` or `pill` gets an error instead of a fake empty report. `test_send_keys` returns `"ERR key tests run only from Settings"` from any other window, matching the string replies of `send_keys`.
- Task 1 builder: the Windows error-code mapping lives in a cross-platform `elevation_from(Result<bool, u32>)` with `ACCESS_DENIED = 5` written as a number (like `named_vk`), so macOS tests cover it; a Windows test checks it equals `ERROR_ACCESS_DENIED`.
- Task 1 builder: `program_is` lost its `cfg(any(windows, test))` gate because `build_foreground_report` uses it on every OS. On non-Windows release builds, rustc warns that `ElevationState::Standard`, `Elevated`, and `AccessDenied` are never built (only Windows code builds them). No `#[allow]` was added (switch-off guard).
- Task 1 builder: the Live BAA check runs after `configBlock`, as planned. With no speech service chosen, `baaAcknowledgedFor` is false, so Live mode stays blocked.
- Task 1 builder: `test_send_keys` does not cap `delay_ms`; the pill's `send_keys` does not either, and Task 2 picks the delay.
- Task 1 R1 fixes: the window filter check lives in one cross-platform `title_fits(title, window_match)` (trim, lowercase, refuse blank) so macOS tests cover it; callers pass the raw filter instead of a pre-lowercased needle. The no-service BAA note names no screen, since the Node host has none and desktop already overrides it with `noBaaNote`.

- Task 2 builder: `updateBaaAckEnv` lives in `config.ts`, re-exported from `onboarding.ts` (`import/no-cycle`). Mark verified needs a passing test of the same keys and filters this session; details in the plan log.

- Split Slice 006 into Task 1 (`build/006-uipi-and-baa-gate`) and Task 2 (`build/006-onboarding-wizard`) so Rust/engine security logic and Settings UI/tester logic are reviewed independently.

## Review

Task 1 (`006-1`, PR #63):
Round 1 (2026-12-04): reviewed 64f231d, changes needed, 1 important (Astra receipt 006-1-2136bfe5.json) and 0 important, 1 nit (Neon High approve).
Round 2 (2026-12-04): reviewed 20874c1, changes needed, 1 important (Astra receipt 006-1-4280e33b.json; both code fixes accepted, R1.1 note length 347 > 300) and 0 important, 1 nit (Neon High approve).
Round 3 (2026-12-04): reviewed 665840e, approve, 0 findings (Astra receipt 006-1-20fefa76.json + Neon High, LEVEL standard, 3 rulings allowed).
