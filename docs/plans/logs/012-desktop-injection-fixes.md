# 012 Desktop, Rust, and injection sweep fixes: plan log

Progress notes, handoffs, and review records for Slice 012. Keep this file separate from the plan (`docs/plans/active/012-desktop-injection-fixes.md`).

- 2026-12-04 (head agent): Opened Slice 012 split into two focused sequential tasks: Task 1 (`012-1`, `build/012-rust-injection-fixes`) covering `src/injector.ts`, `src/win-helper.ps1`, `src/focus.ts`, and `src-tauri/src/`; Task 2 (`012-2`, `build/012-desktop-ui-fixes`) covering `src/desktop/` UI guards and `public/app.js` `openChosenMic` nit from Slice 011 R3. Detailed briefs written to `docs/plans/logs/012-desktop-injection-fixes/head-t1-brief.md` and `head-t2-brief.md`.

## 2026-12-04 builder: Task 1 (012-1) Rust backend, native injection, win-helper.ps1 and injector.ts fixes

Product commit: 25daa2a. Branch: `build/012-rust-injection-fixes`.

Each item, and the test that proves it (every fix was also undone once and a test failed, CORE-9):

- Done: `injector.ts` checks every key and both matches before writing anything (only ctrl/alt/shift, each once; a named key or one non-control character). Tests: "one bad key anywhere in a phrase sends nothing to the helper", "a window or program match with a control character sends nothing", "all ten SendKeys special characters are braced".
- Done: `injector.ts` `stop()` sends `S`. Test: "Stop sends S to the helper mid-phrase, the phrase reports its count, and the next phrase types".
- Done: `win-helper.ps1` checks every key up front (`ERR invalid_key`), walks from the focused control (GetGUIThreadInfo + GetParent, never a minimized window), trims and refuses a blank match, keeps the outer and the matched exam window from key 0, checks held modifiers (`MODIFIER_HELD n`), reads `S` on a background thread (`STOPPED n`), and only ever replies `ERR send_failed` on an exception. Proven by new `-SelfTest` cases and the structural test in `src/injector.test.ts`. Partly proven: no PowerShell on this Mac, so `-SelfTest` runs only on Windows CI (`windows-latest`).
- Done: `focus.ts` maps `typing_busy`, `invalid_key`, `send_failed` to plain words. Test: "fixed helper error codes become plain words".
- Done: `keys.rs` macOS `CfRef` null fix. Test `a_null_core_foundation_pointer_is_never_wrapped_or_released` (with the old `then_some` the test process crashes with SIGTRAP).
- Done: `keys.rs` same-exam check on both OSes (`same_target`), typing lock (`ERR typing_busy`, freed on panic), `stop_test_typing`, Stop read before focus/permission, delay capped at 1000 ms with no wait after the last key, Windows control-character refusal. Tests: `a_switch_to_another_matching_exam_in_the_same_window_stops_typing`, `a_second_send_while_one_is_typing_is_refused...`, `a_send_inside_another_send_is_refused...`, `a_panic_while_typing_still_frees_the_typing_lock`, `a_key_test_cancel_stops_the_running_test_between_keys`, `an_old_key_test_cancel_never_stops_a_later_test`, `stop_is_read_before_the_lock...`, `the_wait_between_keys_is_capped...`, `a_key_shape_allows_only...`, Windows-only `virtual_key_refuses_control_characters...`.
- Done: `lib.rs` window scoping for every command (`may_call` + `gated`), `stop_test_typing` registered. Tests: `each_command_answers_only_the_windows_that_need_it`, `a_refused_window_never_runs_the_command`.
- Done: `secrets.rs` recursive strip and nested key move. Tests: `keys_nested_anywhere_are_stripped`, `a_key_found_only_in_a_nested_place_still_moves_to_the_store`.
- Done: failed migration sets `plaintextKeyRemaining: true` and the fixed `migrationError`; save and load drop both. Tests: `a_failed_key_move_keeps_the_file_and_flags_the_load...`, `a_failed_rewrite_keeps_the_moved_key_and_flags_the_load_until_a_reload_works`, `a_reload_after_the_store_recovers_clears_the_flags`, `the_load_only_flags_are_never_saved_or_read_back_from_disk`. No existing `lib.rs` test needed changes.

Runs: `cargo fmt --check` pass; `cargo test --locked` 81 passed, 0 warnings (macOS); `node --test src/injector.test.ts` 36 passed; `pnpm test` 548 passed (through the test slot); `pnpm run check:version` pass; `pnpm run build:desktop` pass; `node scripts/merge-pr.mjs --check --fast` all 12 passed. `docs/verify.md` practice check not run: this task changes no page and no practice-mode path (Task 2 runs it).

### Handoff

- Files: `src-tauri/src/keys.rs` (shared `send_plan` driver, lock, test stop, same-exam check, null fix), `src-tauri/src/lib.rs` (command scoping, `stop_test_typing`, migration flags), `src-tauri/src/secrets.rs` (recursive strip, nested move, load-only fields), `src/win-helper.ps1`, `src/injector.ts`, `src/focus.ts`, `src/injector.test.ts`, `docs/weakenings/build-012-rust-injection-fixes.md`.
- Not checked here: the Windows Rust code and the PowerShell C# could not be compiled on this Mac (cross-compiling the `ring` crate needs Windows C headers; no PowerShell). Windows CI must pass `cargo test` and `-SelfTest` before merge; reviewers should read `mod win` and the `Add-Type` block closely.
- For Task 2: call `stop_test_typing` (no arguments) from Settings Cancel; read `plaintextKeyRemaining`/`migrationError` from `load_settings`; pill callers of `focus_check`, `stop_typing`, `show_settings`, `hide_pill` now get a rejected promise from any other window.
- Traps: the typing lock is one static per process, so a Rust test that calls the real `send_keys`/`test_send_keys` past key checks should be the only one doing so; new lock tests use their own static.

- 2026-12-04 (head agent): Task 1 Round 1 dual blind review on PR #150 (`a85955c`) completed. Gemini 4 Neon High approved (`0 important, 2 nit`, `LEVEL: deep`, `SECURITY: clear`, weakening allowed). Codex Astra (`docs/receipts/012-1-8a363cda.json`, `LEVEL: deep`, `SECURITY: open`, weakening allowed) returned 4 important findings (`R1.1` Windows `-SelfTest` Hashtable `.Keys` collision caught by Windows CI, `R1.2` `test_send_keys` run-number race before `spawn_blocking`, `R1.3` `win-helper.ps1` inter-key sleep missing brief Stop hotkey press/release, `R1.4` lone UTF-16 surrogate in `src/injector.ts`). Recorded findings in `docs/plans/logs/012-desktop-injection-fixes/head-t1-r1-findings.md` and launching fresh Claude Opus 5.5 (`fastMode: true`) builder for Round 1 fixes.
## 2026-12-04 builder: Task 1 (012-1) Round 1 review fixes R1.1 to R1.5

Product commit: 8840018. Branch: `build/012-rust-injection-fixes` (worked on local `build/012-rust-injection-fixes-r1`, `origin/main` merged in first). Answers: `docs/findings/build-012-rust-injection-fixes.md`.

- Done R1.1: `-SelfTest` reads `$case.ContainsKey("keys")`, and every case now also checks the exact keys sent. Partly proven: no PowerShell on this Mac, so Windows CI must run `-SelfTest` (test "the real Windows helper passes its self-test").
- Done R1.2: `keys::queue_test_send` takes the run number before `spawn_blocking`. Test `a_key_test_cancelled_while_it_waits_for_its_worker_types_nothing`; with the number taken inside the worker it fails (`OK`, want `STOPPED 0`).
- Done R1.3: `RunKeys` gets a `pause` before each key after the first (ahead of that key's checks); `WaitBetweenKeys` waits in 10 ms slices that watch the hotkey and Stop. New `-SelfTest` cases "hotkey tapped during a wait" (`STOPPED 1`) and "waits between keys" (slices 10,10,5 twice, none after the last key). The structural test in `src/injector.test.ts` fails with the old single `Start-Sleep`.
- Done R1.4: `validKeystroke` and `validTarget` refuse `\p{Cs}`. Test "a lone UTF-16 surrogate in a key or a match rejects the whole phrase and sends nothing" fails without it.
- Done R1.5: both `send_checked` paths skip `thread::sleep` when the pause is zero. No test (a zero sleep has no visible effect); Windows code not compiled here.

Runs: `cargo fmt --check` pass; `cargo test --locked` 82 passed, 0 warnings (macOS); `node --test src/injector.test.ts` 37 passed; `pnpm test` 549 passed (test slot); `pnpm run check:version` pass; `pnpm run build:desktop` pass; `node scripts/merge-pr.mjs --check --fast` all 12 passed. New weakening reason added to `docs/weakenings/build-012-rust-injection-fixes.md` (RunKeys pattern now includes the pause line).

### Handoff

- Files: `src-tauri/src/keys.rs` (`queue_run`, `queue_test_send`, zero-sleep guard, new test), `src-tauri/src/lib.rs` (`test_send_keys` uses `queue_test_send`), `src/win-helper.ps1` (`pause`, `WaitBetweenKeys`, SelfTest fixes), `src/injector.ts`, `src/injector.test.ts`, findings and weakenings files.
- Not checked here: Windows Rust and the PowerShell/C# still compile and run only on Windows CI. Reviewers should read the new `-SelfTest` block and `WaitBetweenKeys` closely.
- Trap: in `src/injector.test.ts`, removing a key check makes the rejection tests hang (the fake helper never replies), so run proofs with `--test-timeout`.

- 2026-12-04 (head agent): Task 1 Round 2 blind review on PR #150 (`b518820`) ran on Gemini 4 Neon High only (per Stephen's updated Neon-only review policy landed in PR #154) and approved `0/0` (`LEVEL: deep`, `SECURITY: clear`, `src/injector.test.ts` weakening allowed, all R1.1-R1.5 verified fixed). All 3 GitHub CI jobs (`CI/checks`, `CI/macos-desktop`, `CI/windows-desktop` with 77 Windows Rust tests + `-SelfTest`) are green on PR #150. `merge-pr.mjs 150` currently stops on `testReasons` for `src/injector.test.ts` until Stephen merges PR #153 (`scripts/kit.config.json` Neon-only switch). Proceeding in parallel to build and Neon-review Task 2 (`012-2`, disjoint `src/desktop/` and `public/app.js` files) so both PRs are approved and ready to merge cleanly once PR #153 lands.
## 2026-12-04 builder: Task 2 (012-2) desktop UI guards, tester Stop, migration block, reload pause, openChosenMic

Product commit `5b37c91` on `build/012-desktop-ui-fixes` (from `origin/main` 708f48f). Task 1 is not merged yet; Task 2 wires against its contract (`stop_test_typing`, `plaintextKeyRemaining`, `migrationError`) as read from `origin/build/012-rust-injection-fixes` and touches none of its files.

Items (all done; each test below fails with its product file put back to `origin/main`, then passes):

1. Tester Cancel: done. `onboarding.ts` calls `stop_test_typing` on Cancel or profile switch while `test_send_keys` is in flight; a cancelled run shows `Cancelled, so this test did not pass...` and is never marked tested, even on `OK`. Tests: `onboarding.test.ts` `INV-4: ...` (5 tests).
2. `profileEdits` allowlist: done. `sanitizeEdits` in `host.ts`, used by `settingsFrom` and `saveSettings`. Tests: `host.test.ts` `INV-5: profileEdits load...`, `INV-5: saving strips...`.
3. Failed migration: done. `settingsFrom` keeps `plaintextKeyRemaining` (never saved); `readSettings` returns `PLAINTEXT_KEY_NOTE` as the block; Settings shows `PLAINTEXT_KEY_WARNING` (fixed text). Tests: `host.test.ts` `INV-5: a key left in plain text...`, `INV-5: the migration flags are never saved...`; `reload.test.ts` `INV-5: ... blocks Start on startup and on reload...`.
4. Patient window titles: done. `looksLikePatientWindowTitle` + `PATIENT_TITLE_ERROR` in `custom-profiles.ts`; refused on Save, Mark verified, Import, Export; Settings export shows only the fixed error. Tests: `custom-profiles.test.ts` `INV-3:` (3), `save-form.test.ts` `INV-3:` (2), `onboarding.test.ts` `INV-3: Mark verified...`.
5. Verified reset on target move: done in `mergeVerified`. Tests: `host.test.ts` `INV-6:` (3).
6. Reload pause: done. `createSettingsReload` in `reload.ts`, wired in `pill.ts`: `mic.stop()` and `setConfigBlock(RELOADING_NOTE)` before the read; only the newest reload clears it or sets `SETTINGS_UNREAD_NOTE`. Tests: `reload.test.ts` `INV-7:` (3), using the real engine.
7. `openChosenMic` nit: done. `shouldOpenMic` in `mic-sync.ts`, served to the page and used in `public/app.js`. Tests: `mic-sync.test.ts` Stop-then-Start race + `shouldOpenMic`; `page-modules.test.ts` (2).

Run and checks: `docs/verify.md` practice check on PORT=4318 (by WebSocket simulate, generic profile): `three two bleeding` -> 3 2 B, `twelve` -> 1 2, `back` -> ⌫, no server errors; server stopped by PID. `pnpm test` through the slot: 567 pass, 0 fail. Changed test files: 251 pass. `tsc`, `prettier --check .`, oxlint, eslint, `node scripts/test-changes.mjs`, `switch-offs`: clean. `pnpm run check:version`: in sync. `pnpm run build:desktop`: built. `merge-pr.mjs --check --fast`: see report (weakening reasons in `docs/weakenings/build-012-desktop-ui-fixes.md`, import-line additions only).

Handoff:
- Files: `src/desktop/host.ts` (sanitize edits, migration flag/block/warning text, verified reset), `reload.ts` + `pill.ts` (reload pause), `onboarding.ts` (tester Stop, Mark verified title guard), `custom-profiles.ts` (title guard, import/export), `save-form.ts` (Save title guard), `settings.ts` (export error, warning paragraph), `mic-sync.ts` + `public/app.js` (`shouldOpenMic`), plus tests.
- Traps: the plain-text-key block pauses Practice too (Decision log). The Settings warning is made in TS under `#micHint`; no HTML change. Not checked in a real Tauri window (no device for agents); the warning paragraph and tester Cancel were checked by unit tests and `build:desktop` only.
- Left: Neon High blind review (`Task: 012-2`); merge after Task 1 and PR #153.

- 2026-12-04 (head agent): Task 2 (`012-2`, PR #156 at `9583b44`) passed head fast checks (`merge-pr.mjs --check --fast`, 211/211 desktop & page-modules tests, `build:desktop`), passed all 3 GitHub CI jobs (`CI/checks`, `CI/macos-desktop`, `CI/windows-desktop`), and received Round 1 blind approval from Gemini 4 Neon High (`0 important, 1 nit`, `LEVEL: standard`, `SECURITY: clear`, all 7 weakenings allowed; non-blocking nit on `src/desktop/settings.ts:505` clearing `#plaintextKeyWarning` right after `clearKeys()` resolves). Both PR #150 and PR #156 are now approved and CI-green, waiting only on Stephen merging PR #153 (`lead/neon-only-review`) so `scripts/kit.config.json` enables Neon-only merges without Codex receipts. Watching PR #153 for automatic merge wakeup.
- 2026-12-05 (head agent): Stephen merged PR #153 (`6954770`). Merged PR #150 (`b4a5fdb`, all 13 checks green) and PR #156 (`f6a3d5e`, all 13 checks green) cleanly through `merge-pr.mjs`. Closing Slice 012 and handing off to Slice 013.
