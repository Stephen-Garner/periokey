---
id: 6
status: done
depends_on: [5]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/config.test.ts, src/engine.test.ts, src/desktop/host.test.ts, src/desktop/save-form.test.ts, src/desktop/onboarding.test.ts]
code: [src/config.ts, src/engine.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs, src/desktop/host.ts, src/desktop/save-form.ts, src/desktop/onboarding.ts, src/desktop/pill.ts, src/desktop/settings.ts, desktop/settings.html, desktop/style.css, .env.example]
log: docs/plans/logs/006-onboarding-wizard.md
invariants: [INV-3, INV-4, INV-6, INV-7]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src/config.ts, src/config.test.ts, src/engine.ts, src/engine.test.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs, src/desktop/, desktop/settings.html, desktop/style.css, .env.example]
proof: node --test src/config.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts, pnpm test, pnpm run build:desktop, cargo test in src-tauri/, Windows CI, and node scripts/merge-pr.mjs --check
matched_plan: no, moved updateBaaAckEnv to src/config.ts to avoid a circular import, extracted DOM-free createOnboarding controller, and cleared saved action checks on target change
---

# 006: Eaglesoft and office onboarding wizard

## Goal

Add a PHI-free foreground window/program and Windows admin-elevation (UIPI) detector, a 60-second interactive key tester inside Settings that marks tested keys verified locally, and an explicit per-provider HIPAA BAA acknowledgement gate before Live mode (`INV-7`).

## Done when

- [x] `src-tauri/src/keys.rs` and `src-tauri/src/lib.rs` expose a PHI-free `detect_foreground(window_match, program_match)` command returning only `supported`, `hasWindow`, executable basename `programName` (never full path or raw title, `INV-3`), `titleMatches`, `programMatches`, `selfElevated`, `targetElevation`, and `uipiStatus` (`ok` | `blocked` | `unknown`), plus a settings-only `test_send_keys` command (1 to 8 keys, enforcing `target_matches` before every keystroke, `INV-4`), with cross-platform and Windows Rust unit tests.
- [x] `src/config.ts`, `src/engine.ts`, `src/desktop/pill.ts`, and `.env.example` enforce per-provider HIPAA BAA acknowledgement (`PERIOKEY_BAA_ACK`, `parseBaaAck`, `baaAcknowledgedFor`, `missingBaaNote`) so Live mode blocks Start before opening any speech connection when the active provider has no BAA acknowledged, while Practice mode works without a BAA (`INV-7`), proven by `src/config.test.ts` and `src/engine.test.ts`.
- [x] `src/desktop/onboarding.ts` and `src/desktop/onboarding.test.ts` implement and test PHI-free foreground parsing/UIPI messages, 60-second key tester plans (`digits`/after-each-depth, `ten_to_fifteen`, `bleeding`, `undo`, `skip`, `prev_tooth`) with target guards before `test_send_keys`, and local `verified` mark persistence compatible with `sameChecked` and `profilesWith`.
- [x] `src/desktop/save-form.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, and `desktop/style.css` wire the per-provider HIPAA BAA checkbox, the foreground/UIPI detector UI, and the 60-second interactive key tester UI (3s countdown with cancel + local "Mark verified" / "Unmark" persisted via `settingsState.exclusive`), passing `pnpm test`, `pnpm run build:desktop`, `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check`.

## Not in this slice

- Additional shipped PMS profile JSON files and custom profile manager (Slice 007).
- Speech reconnect hardening, USB mic hot-swap, and 32-tooth Practice drill (Slice 008).
- macOS native `CGEvent` key injection and Accessibility permission check (Slice 009).

## Tasks

1. **PHI-free foreground/UIPI detector in Rust and per-provider HIPAA BAA gate (`INV-7`) (`build/006-uipi-and-baa-gate`, merged PR #63 at `bc30ef3`)**:
   - `src-tauri/src/keys.rs` and `src-tauri/src/lib.rs`: PHI-free `detect_foreground` (`settings`/`pill` only, basename `programName`, title/program match booleans, UIPI elevation status) and `test_send_keys` (`settings` only, 1 to 8 keys, `target_matches` + `modifier_held` loop), with cross-platform and Windows tests.
   - `src/config.ts`, `src/engine.ts`, `src/desktop/pill.ts`, `.env.example`: per-provider `PERIOKEY_BAA_ACK` (`parseBaaAck`, `baaAcknowledgedFor`, `missingBaaNote`, `noBaaNote`) gating Live mode before STT connection (`INV-7`), with unit tests.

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
- Task 2 R1 fixes: a window or program change sets saved action key checks to false (not just dropped), so a shipped check can never stand in for one; a `custom` 10 to 15 list stays unverified in the tester. Details in the plan log.

- Split Slice 006 into Task 1 (`build/006-uipi-and-baa-gate`) and Task 2 (`build/006-onboarding-wizard`) so Rust/engine security logic and Settings UI/tester logic are reviewed independently.
- Task 2 R2: tester and window check state moved into `createOnboarding` (DOM-free, in `onboarding.ts`) with an injected view, invoke, and wait, so tests drive it with held fakes, no timers. Switching profile also clears the test status line.

## Review

Task 1 (`006-1`, PR #63):
Round 1 (2026-12-04): reviewed 64f231d, changes needed, 1 important (Astra receipt 006-1-2136bfe5.json) and 0 important, 1 nit (Neon High approve).
Round 2 (2026-12-04): reviewed 20874c1, changes needed, 1 important (Astra receipt 006-1-4280e33b.json; both code fixes accepted, R1.1 note length 347 > 300) and 0 important, 1 nit (Neon High approve).
Round 3 (2026-12-04): reviewed 665840e, approve, 0 findings (Astra receipt 006-1-20fefa76.json + Neon High, LEVEL standard, 3 rulings allowed). Merged PR #63 at bc30ef3.

Task 2 (`006-2`, PR #70):
Round 1 (2026-12-04): reviewed b0a88ff, changes needed, 4 important (Astra receipt 006-2-65723c8a.json) and 0 important, 3 nit (Neon High approve).
Round 2 (2026-12-04): reviewed 8743bbc, changes needed, 1 important, 1 nit (Astra receipt 006-2-b1895ea8.json; R1.1-R1.4 and weakening accepted) and 0 important, 1 nit (Neon High approve).
Round 3 (2026-12-04): reviewed f71e294, approve, 0 findings (Astra receipt 006-2-ad6b3bba.json + Neon High, LEVEL standard, 1 weakening allowed). Merged PR #70 at deb80d9.
Review: approved by codex/gpt-6.2-astra on 2026-12-04
