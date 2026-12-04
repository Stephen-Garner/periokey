# 006: Eaglesoft and office onboarding wizard log

## 2026-12-04 builder: Task 1, PHI-free foreground/UIPI detector and per-provider HIPAA BAA gate

Done:

- Rust `ElevationState`, `UipiStatus`, `ForegroundReport`, `program_file_name`, `classify_uipi`, `build_foreground_report`, `elevation_from`: done. Tests in `src-tauri/src/keys.rs`: `program_file_name_keeps_only_the_file_name`, `a_standard_program_cannot_type_into_an_admin_one`, `a_refused_token_reads_as_access_denied_and_other_errors_as_unknown`, `the_foreground_report_names_only_the_program_file` (JSON holds no folder or user name), `no_window_or_no_windows_support_reports_nothing_about_a_program`.
- Windows `self_is_elevated`, `inspect_process`, `detect_foreground` (handles closed on every path; title only compared): done but compiled only on Windows CI. Local Windows cross-check failed for an unrelated reason (the `ring` C build needs Windows headers). Windows test: `this_process_can_read_its_own_admin_state`, `access_denied_code_equals_the_windows_constant`, `a_key_test_with_no_window_name_types_nothing`.
- `test_send_keys` (1 to 8 keys, same `send_checked` loop as `send_keys`, never reads `STOPPED_UP_TO`): done. Tests: `a_key_test_sends_one_to_eight_keys`, `a_key_test_off_windows_types_nothing`.
- `lib.rs` commands `detect_foreground` (settings and pill only) and async `test_send_keys` (settings only, `spawn_blocking`), both registered: done. Tests: `only_settings_and_the_pill_may_detect_the_foreground_program`, `only_settings_may_send_test_keys`.
- `parseBaaAck`, `Config.baaAcknowledged`, `baaAcknowledgedFor`, `missingBaaNote`: done. Tests: three `INV-7` tests in `src/config.test.ts`.
- Engine gate (Live Start refused before any speech connection without a BAA for the chosen service), `baaAcknowledged` in state, desktop `noBaaNote` in `pill.ts`, `.env.example` line: done. Tests: seven `INV-7` tests in `src/engine.test.ts` and one in `src/desktop/host.test.ts`. Removing the gate makes five `INV-7` engine tests fail (checked by hand).

What the runs showed:

- `node --test src/config.test.ts` 15 pass; `src/engine.test.ts` 73 pass; `src/desktop/host.test.ts` 28 pass.
- `cargo fmt --check` clean; `cargo test` 44 pass (macOS); `cargo clippy --all-targets` one warning (see Decision log).
- `pnpm run build:desktop` built.
- `node scripts/merge-pr.mjs --check --fast`: all 12 checks passed.
- Verify recipe (practice page, port 4325, driven over the WebSocket): "three two bleeding" sent 3 2 B, "twelve" sent 1 2, "back" sent ⌫, no server error. Live Start on macOS stops at the earlier "needs Windows" note, and state shows `baaAcknowledged: false`.
- Not run: full `pnpm test` (builders run single files; merge runs it) and Windows CI (runs on the PR).

Handoff:

- Files: `src-tauri/src/keys.rs` (detector, elevation, test keys), `src-tauri/src/lib.rs` (two commands, window guards), `src/config.ts` (BAA parsing), `src/engine.ts` (Live gate, state field), `src/desktop/pill.ts` (desktop note), `.env.example` (`PERIOKEY_BAA_ACK=`), tests, and `docs/weakenings/build-006-uipi-and-baa-gate.md`.
- Left for Task 2: the Settings BAA checkbox. Until it lands, desktop Live mode is blocked for everyone, because Settings cannot yet write `PERIOKEY_BAA_ACK`.
- Trap: the commit hook reads `Verified:` only from the last paragraph, so keep it next to `Co-Authored-By:`.
- Proposed `docs/project-rules.md` trap (head agent): Windows-only Rust in `mod win` cannot be compiled on macOS (`ring` fails to cross-build), so Windows CI is its only compile check.


## 2026-12-04 builder: Task 1 Round 1 review fixes (R1.1, R1.2)

Done:

- R1.1 (blank window filter): done. `src-tauri/src/keys.rs` adds `title_fits`, used by `title_has`; `title_matches` returns false for a blank or spaces-only filter. Test: `a_blank_window_filter_matches_no_title_even_in_the_right_program`. CORE-9: with `title_fits` changed back to a plain `contains`, that test failed (panicked on `" "`); with the fix restored it passes.
- R1.2 (host hint): done. `src/config.ts` no-service note no longer names Settings. Test: `src/config.test.ts` asserts the note has no "Settings".
- Merged `origin/main` into the branch first (Round 1 receipt included).

What the runs showed:

- `cargo test` (macOS) 45 pass; `cargo fmt` clean; `node --test src/config.test.ts` 15 pass.
- Windows-only `mod win` changes compile only on Windows CI (local cross-check still fails on `ring`, as before).
- `node scripts/merge-pr.mjs --check --fast`: all 12 checks passed. `node scripts/findings.mjs`: "No review receipt has been added on this branch yet, so no answer is owed" (the Round 1 receipt reached the branch through the `origin/main` merge); answers are in `docs/findings/build-006-uipi-and-baa-gate.md` anyway.

Handoff:

- Files: `src-tauri/src/keys.rs` (`title_fits`, blank check, callers pass the raw filter), `src/config.ts` (note wording), `src/config.test.ts`, `docs/findings/build-006-uipi-and-baa-gate.md`.
- Left: Task 2. No new traps.

## 2026-12-04 builder: Task 1 Round 2 review fix (R2.1)

Done:

- R2.1 (findings note too long): done. Shortened the `R1.1` note in `docs/findings/build-006-uipi-and-baa-gate.md` to 282 characters and added the `R2.1` answer line. No code changed, so the CORE-9 remove-and-fail proof does not apply; `scripts/findings.mjs` is the check (it failed on 347 characters before, passes after).
- Merged `origin/main` first (Round 2 receipt `docs/receipts/006-1-4280e33b.json` included).

What the runs showed: see the commit; `node scripts/findings.mjs build/006-uipi-and-baa-gate` and `node scripts/merge-pr.mjs --check --fast` results are in the builder report.

Handoff:

- Files: `docs/findings/build-006-uipi-and-baa-gate.md` only (plus this note).
- Trap: `build/006-uipi-and-baa-gate` was checked out in another idle worktree (`t3-49059d18...`), and the commit hook only accepts changes to the plan log from that branch name. This run checked it out with `--ignore-other-worktrees`, then fast-forwarded the other worktree to match.
- Left: Task 2.

## 2026-12-04 builder: Task 2, onboarding wizard, 60-second key tester, and BAA UI in Settings

Done:

- `src/desktop/onboarding.ts`: `parseForegroundReport` (drops a program name with `/`, `\`, control characters, or over 260 characters; no window or no Windows support clears every program fact), `detectForeground`, `describeForeground` (explicit Windows admin warning when `uipiStatus` is `blocked`), `KEY_TEST_STEPS`, `buildKeyTestPlan`, `runKeyTest` (refuses before `test_send_keys` without a window filter and a program filter, INV-4), `keyTestSignature`, `targetSignature`, `formProfile`, `withVerifiedFlag`, `countdown`, and a re-export of `updateBaaAckEnv`. Tests: 14 in `src/desktop/onboarding.test.ts`, including `INV-3: a program name that is a path ...`, `INV-4: a key test with no window or program filter types nothing`, `INV-7: the BAA checkbox changes only the chosen service`, and three `withVerifiedFlag` tests (hidden fields and other checks kept, a changed key loses its check, unmark and window+program mark).
- `src/config.ts`: `updateBaaAckEnv` (drops junk tokens, never touches the other service).
- `src/desktop/save-form.ts`: optional `baaAck`, exported `formEdits`, `keptFromEdit`, `onFormFields`. Test: `INV-7: Save writes the BAA checkbox for the chosen service only` in `src/desktop/save-form.test.ts`.
- `desktop/settings.html`, `desktop/style.css`, `src/desktop/settings.ts`: BAA checkbox and badge in the Mode pane (label follows the dropdown); "Office setup & 60-second key tester" pane with detect (3 s countdown, cancel, newest press wins), "use detected program", "mark window & program verified", and six tester rows (live preview, badge, send test with 3 s countdown and cancel, mark verified and unmark through `settingsState.exclusive`, then `settings-changed` to the pill).

Decisions (detail for the Decision log line):

- Mark verified saves only after a passing test in this Settings session for the exact same keys, window filter, and program filter. The window and program mark shows only after a detect with both matches, UIPI not `blocked`, and unchanged filters. Unmark needs no test.
- A mark or unmark saves the validated key fields on the form with the check (same rules as Save), but not the speech service, hotkey, mic, or typed API keys; it refreshes only the key fields, so a typed key is not wiped.
- The BAA checkbox shows the saved state for the service in the dropdown; switching the dropdown resets it to that service's saved state. Save writes only the chosen service.
- Key tests use the profile's `inter_key_delay_ms`. Tester badges show what Save would produce; the older field badges keep showing the saved state.

What the runs showed:

- `node --test src/config.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts src/desktop/settings-state.test.ts`: 150 pass. `cargo test` (macOS): 45 pass. `pnpm run build:desktop` built. `node scripts/merge-pr.mjs --check --fast`: all checks passed.
- Settings page in headless Chromium with a fake Tauri backend: no page errors; a blocked report shows the admin warning and hides the mark button; with no program filter the test refuses and sends nothing; Mark verified before a passing test refuses; after a passing undo test, Mark verified saved `verified.undo: true` with the form keys, Unmark saved `false`; cancel during the countdown sent nothing; ticking the BAA box and Save wrote `PERIOKEY_BAA_ACK=deepgram` and the badge turned to allowed.
- Verify recipe (practice page, port 4326, over the WebSocket): "three two bleeding" sent 3 2 B, "twelve" sent 1 2, "back" sent ⌫, no server error.
- Not run: full `pnpm test` (merge runs it), Windows CI (runs on the PR), real Eaglesoft (on-site only).

Handoff:

- Files: `src/desktop/onboarding.ts` (new logic), `src/desktop/onboarding.test.ts`, `src/config.ts` (`updateBaaAckEnv`), `src/desktop/save-form.ts` and its test (BAA on Save, shared helpers), `src/desktop/settings.ts`, `desktop/settings.html`, `desktop/style.css` (UI).
- Left: none for Task 2. The plan file sits at 12269 of 12288 bytes, so the head agent has almost no room for review lines; move older notes out first.
- Proposed `docs/verify.md` section (head agent): "Settings page with a fake backend": copy `desktop/` to a temp folder, add a `window.__TAURI__` stub before `js/settings.js`, serve it on a fixture port, and drive detect, test, mark, and BAA Save.

## 2026-12-04 builder: Task 2 Round 1 review fixes (R1.1 to R1.7)

Done (all on `build/006-onboarding-wizard`, after merging `origin/main` for receipt `006-2-65723c8a.json`):

- R1.1: done. `testerProfile` in `src/desktop/onboarding.ts` builds the tester's profile from the form and keeps a cleared `window_match` or `program_match` blank, instead of the shipped default that Save would fill in. Settings uses it for every tester, detect, and mark check. Test: `INV-4: a cleared window or program filter on the form types nothing, even with a shipped default` (zero `test_send_keys` calls).
- R1.2: done. `keptFromEdit` in `src/desktop/save-form.ts` sets each saved action key check to `false` when `program_match` or `window_match` changes. Save and Mark verified both go through it. `mergeVerified` in `host.ts` is unchanged: it only falls back to shipped checks, and changing it would clear the generic profile's shipped checks whenever a target is set. Tests: `Save drops saved key checks when the program/window filter changes`, `marking the window and program after moving the program/window drops the saved key checks`.
- R1.3: done. `buildKeyTestPlan` refuses `ten_to_fifteen` when the list is `custom` (so `runKeyTest` and `keyTestSignature` refuse too), and `withVerifiedFlag` refuses marking it; unmark works. Test: `a custom 10 to 15 list cannot be tested or marked verified, only unmarked`.
- R1.4: done. `safeProgramName` checks the raw text before trimming. Test: `INV-3: a control character at either end of a program name drops it, not just trims it`.
- R1.5: done. Profile switch cancels a running test and detect, bumps `testRun` and `detectRun`, and clears the detect status; detect checks `stale()` after the reply. A late test reply is dropped. Not unit tested (page code); see "not run" below.
- R1.6: done. `keyTestRefusal` (filters, then key plan) runs before the countdown in `sendTest`; `runKeyTest` uses the same guard.
- R1.7: done. Detect status tone cleared at detect start, Cancel, use detected program, successful window and program mark, and profile switch.

CORE-9: each Important fix was removed in turn and its tests failed (R1.1: 1, R1.2: 4, R1.3 tester guard: 1, R1.3 mark guard: 1, R1.4: 1), then restored.

What the runs showed: the six test files 157 pass; `pnpm run build:desktop` built; `cargo test` and `node scripts/merge-pr.mjs --check --fast` results are in the builder report.

Not run: the Settings page in a browser with a fake backend (R1.5 to R1.7 are page-only code), Windows CI (runs on the PR), real Eaglesoft.

Handoff:

- Files: `src/desktop/onboarding.ts` (`testerProfile`, `keyTestRefusal`, custom guard, raw control check), `src/desktop/save-form.ts` (target change clears checks), `src/desktop/settings.ts` (page wiring), tests in `src/desktop/onboarding.test.ts` and `src/desktop/save-form.test.ts`, `docs/findings/` and `docs/weakenings/` for this branch.
- Left: Round 2 review. No new traps.

## 2026-12-04 builder: Task 2 Round 2 review fixes (R2.1 to R2.3)

Done (on `build/006-onboarding-wizard`, after merging `origin/main` for receipt `006-2-b1895ea8.json`):

- R2.1: done. `createOnboarding` in `src/desktop/onboarding.ts` now holds the tester and window check state (runs, cancel flags, `tested`, `detected`) and talks to the page through a small view object; `settings.ts` only wires the view to the DOM. New tests in `src/desktop/onboarding.test.ts` use a held fake `wait` and a held fake `invoke` (no timers): `R1.5: a profile switch during a test countdown...`, `R1.5: a test reply arriving after a profile switch...`, `R1.5: a window check reply arriving after a profile switch...`, `R1.5: a profile switch during the window check countdown...`, `R1.6: an invalid test refuses at once...` (zero waits, zero `test_send_keys`; blank window, blank program, custom 10 to 15, unset key), `R1.7: the warning tone clears on...` (new check, cancel, use program, mark, profile switch; a failed mark keeps it).
- R2.2: done. `cancelDetect` sets "Cancelled.", clears the tone, hides Cancel. Test: `R2.2: cancel while the window check waits for a reply says Cancelled and drops the reply`.
- R2.3: done. `testerPreview` shows "custom (not testable here)". Test: `R2.3: a custom 10 to 15 list previews as custom, not as not set`.
- Small change: a profile switch also clears the test status line and the "use program" button, and a test countdown cancelled by a profile switch no longer writes "Cancelled. Nothing was typed." for the old profile.

CORE-9: 11 fixes removed one at a time (3 R1.5 guards, R1.6 refusal, 5 R1.7 tone clears, R2.2 text, R2.3 preview); each made `onboarding.test.ts` fail, then restored.

What the runs showed: the six test files 166 pass, 0 fail; `pnpm run build:desktop` built; `node scripts/test-changes.mjs` lists only the Round 1 `save-form.test.ts` weakening already accepted; `merge-pr.mjs --check --fast` result in the builder report.

Not run: the Settings page in a browser (no `docs/verify.md` section fits; see Round 0 proposal), Windows CI, real Eaglesoft.

Handoff:

- Files: `src/desktop/onboarding.ts` (`createOnboarding`, `testerPreview`, `MARKED`), `src/desktop/settings.ts` (uses the controller), `src/desktop/onboarding.test.ts` (controller tests), `docs/findings/build-006-onboarding-wizard.md`.
- Left: Round 3 review. No new traps. Builder worked from local branch `build/006-onboarding-wizard-r2` because the main branch name was checked out in another worktree; pushed to `build/006-onboarding-wizard`.
