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
