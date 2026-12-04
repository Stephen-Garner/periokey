# 000: Foundation log

## 2026-11-24 builder: kit installed

Kit installed with `node ~/dev/starter-kit/kit/sync.mjs --write`.

## 2026-11-24 builder: first working PerioKey

Built the parser, profiles (Eaglesoft default), key encoder, Windows and macOS typing, Deepgram and OpenAI speech adapters, the server, and the page. Eaglesoft's 10 to 15 key is unknown, so it refuses those depths until checked on-site.

| Check | Result |
|---|---|
| `pnpm test` | 43 of 43 pass |
| `pnpm exec tsc --noEmit` | pass |
| eslint and oxlint checks from `scripts/kit.config.json` | pass |
| Practice-mode smoke test on port 4399 | pass |
| Real Eaglesoft, real speech key | not run (no Windows PC or keys here) |

Proposed for `docs/change-checklist.md`: when `profiles/` changes, ask who checked the key in the real software.

## 2026-11-24 builder: Tauri desktop app

Turned PerioKey into a Tauri v2 Windows app. The pill window runs the TypeScript engine (`src/engine.ts`, moved out of `src/server.ts`) and the mic. Rust does only typing (SendInput, front window checked before every key), the PHI-free focus check (MATCH, EMPTY, MISMATCH, with MDI child search), the tray, the global hotkey, settings storage, and updates.

| Check | Result |
|---|---|
| `pnpm test` (through the slot) | 91 of 91 pass |
| tsc, eslint, oxlint, prettier, switch-offs, ratchets | pass |
| `cargo check` (macOS) | pass, no warnings |
| `cargo check --target x86_64-pc-windows-msvc` | full app blocked: `ring` (updater TLS) needs Windows SDK headers; `src-tauri/src/keys.rs` alone compiles clean for Windows |
| actionlint on the release workflow | pass |
| Real Windows, real Eaglesoft | not run (no Windows PC here) |

Not verified, needs an on-site check: `prev_tooth` = Left (it may jump a whole tooth); whether clicking the WebView2 pill takes focus despite WS_EX_NOACTIVATE (the focus check and LOST_FOCUS pause safely if it does); the WebView2 mic prompt.

Head agent only: `.github/workflows/release.yml` is written in the worktree but not committed (builders may not change `.github/`). Stephen must add the repo secrets `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/periokey.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (empty).

Duplicates to clean up later: `public/app.js` still has its own copies of the chart, cadence, and audio code now in `src/chart.ts`, `src/audio.ts`, and `src/desktop/settings.ts`.

## 2026-11-24: review fixes for the Tauri app (builder)

Astra graded the first build D and Neon graded it C-. Both accepted the 6 weakening reasons. Fixed:

- Typing checks the control that has keyboard focus and the windows that hold it, not any child window, so a Perio Exam left open behind another Eaglesoft window does not match.
- Every key is resolved before the first one is sent. Typing stops if Ctrl, Alt, Shift, or Windows is held. Keys carry scan codes.
- The pill never takes focus: `focusable: false`, a WM_MOUSEACTIVATE handler, and a style refresh. It is shown and hidden the same way.
- Stop during the focus check means nothing is typed (test proven to fail without the guard).
- "Redo that tooth" is Practice-only, since the Left key is unverified. A profile may leave `prev_tooth` out.
- The mic cannot start twice, and a late mic stream is closed. Settings asks for the mic first so names show.
- Settings save atomically. A corrupt settings file or bad profile edit falls back to defaults. Pasted keys are cleaned or refused. A key that breaks the WebSocket gives a fixed message that never quotes the key. Saved keys can be cleared.
- The AI filter runs only with an OpenAI key. A failed hotkey change keeps the old hotkey.
- Copy stats copies counts and timings only, never words.

Not fixed, for the head agent: keys reach both windows (needs a token design); the gap between the focus check and SendInput; another app with a matching title passes the check; Rust cannot stop mid-phrase; no Windows code signing; GitHub release secrets not added; WebView2 click and focus not yet tried on Windows; repeated code in public/app.js.

## 2026-11-24: review round 2 of the Tauri app (Astra, codex gpt-6.2-astra)

Verdict: changes needed on 32ba48b. 5 important, 2 nit, level deep, security open. All 6 weakenings ruled allowed.

1. Important, `src-tauri/src/keys.rs`: any program whose title holds `Perio Exam` passes. Also check the owning program, and refuse Live typing until the office has checked the target.
2. Important, `src-tauri/src/keys.rs`: Stop cannot reach the Rust typing loop. Pass a cancel flag in, check it before each key, report keys sent.
3. Important, `src/desktop/pill.ts`: Start, Stop, Start during a pending mic request can leave the mic off while the pill says listening. Recheck when the request settles; add a test.
4. Important, `src-tauri/src/lib.rs`: API keys are saved in `settings.json` and sent to both windows; the project says keys live only in `.env`. Needs Stephen.
5. Important, `src/engine.ts`: AI-chosen corrections type in Live mode, against spec section 5 (same words, same keys). Keep them Practice-only unless Stephen changes the rule.
6. Nit, `src/desktop/host.ts`: valid JSON with a wrong type (`{"env":{"STT_PROVIDER":42}}`) still crashes startup. Keep only string values.
7. Nit, README: note that `prev_tooth` Left is unverified (patch in `docs/drafts/`).

## 2026-11-24 builder: Astra round 2 fixes (R2.1, R2.2, R2.3, R2.6)

Merged `origin/main` into the PR branch first; the plan log keeps both the builder notes and the round 2 review.

| Item | State | Proof |
|---|---|---|
| R2.1 a copied title passes | done | Rust checks the owning program's file name too (`target_matches`, `program_is`). Live in the desktop app refuses until "program file name" is set. Tests: `cargo test` `a_matching_title_in_another_program_does_not_pass`, `program_must_match_by_file_name`; `src/engine.test.ts` "refuses to start until the office sets the program file name" and "the program file name goes with every focus check" |
| R2.2 Stop cannot reach Rust | done | Each phrase carries a number; Stop calls `stop_typing`; the loop (`type_each`) checks before every key and replies `STOPPED n`, shown as "Paused: stopped after n of m keys". Tests: `cargo test` `stop_during_typing_halts_before_the_next_key_and_reports_keys_sent`, `stop_covers_every_phrase_at_or_below_its_number`; `src/engine.test.ts` "Stop while keys are being typed"; `src/desktop/host.test.ts` "Stop tells Rust" |
| R2.3 mic off after Start, Stop, Start | done | `src/desktop/mic-sync.ts` checks again when each open settles. Test: `src/desktop/mic-sync.test.ts` (3 tests) |
| R2.6 wrong-type settings crash | done | `settingsFrom` keeps only text values in `env`. Test: `src/desktop/host.test.ts` "a number where text belongs" |
| R2.4, R2.5 | not started | waiting on Stephen, as told |
| R2.7 README | not started | patch already in `docs/drafts/`; answered `later` |

CORE-9: I undid each fix one at a time (program check in Rust, Stop check in Rust, engine program refusal, engine stop call, mic recheck, text-only env) and each made its test fail; then restored.

Checks: `node scripts/merge-pr.mjs --check --fast` all 11 pass. `node --test` on `src/desktop/mic-sync.test.ts` (3), `src/desktop/host.test.ts` (9), `src/engine.test.ts` (8), `src/keymap.test.ts` (12), `src/injector.test.ts` (11): all pass. `cargo test` 5 pass; `cargo check` (macOS) clean, no warnings. Windows: `keys.rs` compiled clean for `x86_64-pc-windows-msvc` in a scratch crate; the full app is still blocked by `ring` needing Windows SDK headers. `pnpm build:desktop` builds.

Run: the verify recipe's web page section on port 4318 showed 3, 2, B, then 12, then ⌫, with "Keys sent: ⌫" and no server errors. No recipe section covers the desktop app; proposed for the head agent: "Start: `pnpm build:desktop && pnpm tauri dev`; Try: Settings, Practice, say a phrase; Look: chart fills, pill shows Listening; Stop: Quit from the tray." Real Windows and real Eaglesoft: not run (no Windows PC).

Handoff:
- `src-tauri/src/keys.rs`: program check, stop counter, pure helpers with Rust tests. `src-tauri/src/lib.rs`: `send_keys` takes `program_match` and `token`; new `stop_typing` command. `src-tauri/Cargo.toml`: `Win32_System_Threading` for the process name.
- `src/focus.ts`: optional `stop()` on the injector, program argument, `STOPPED n` replies. `src/engine.ts`: passes the program, calls `stop()` on every stop, `noProgramNote` refusal. `src/keymap.ts`: optional `program_match`.
- `src/desktop/host.ts`: text-only env, injector numbers phrases and takes an `invoke` for tests. `src/desktop/mic-sync.ts` (new), `src/desktop/pill.ts` uses it. `desktop/settings.html`: "program file name" field, marked unverified.
- Left: R2.4 and R2.5 (Stephen), R2.7 (head agent). Someone on-site must find Eaglesoft's program file name (Task Manager, Details tab) and enter it before Live mode works in the desktop app.
- Trap: the web page path (`src/win-helper.ps1`) still matches the title only; worth the same program check later.

## 2026-11-24 builder: Astra round 2 findings R2.4 and R2.5

Merged `origin/main` into the PR branch first, to get decisions 001 and 002 and the updated spec.

| Item | State | Proof |
|---|---|---|
| R2.4 keys in `settings.json` and sent to both windows | done | New `src-tauri/src/secrets.rs`: keys live in Windows Credential Manager (`CredReadW`/`CredWriteW`/`CredDeleteW`) or the macOS Keychain. `save_settings` and `load_settings` strip keys; an old file that holds keys is rewritten without them. `read_api_keys` answers the `pill` window only; `set_api_key` and `clear_api_keys` answer `settings` only; `api_key_status` gives two booleans. `settings-changed` still carries no payload. Errors never quote a key. Rust tests: `keys_are_stripped_from_settings_json_and_the_rest_is_kept`, `bad_settings_json_is_refused_without_quoting_it`, `only_the_pill_window_may_read_raw_keys`, `status_says_saved_or_unset_and_nothing_more`, `settings_sets_and_clears_keys_and_the_pill_cannot`, `bad_names_and_values_are_refused_without_quoting_the_value`. TS tests in `src/desktop/host.test.ts`: "saved settings never carry an API key", "keys left in an old settings file are ignored", "Settings sees only saved or unset", "the pill's keys come from the credential store", "setting and clearing keys go to the credential store commands" |
| R2.5 AI corrections type in Live mode | done (intended, decision 002) | No product change. Live already refuses `prev_tooth` and tooth jumps from the AI. New tests in `src/engine.test.ts`: "live: an AI reply with goto_tooth / set_tooth is refused with a buzz and types nothing" (they check the tooth-jump message, since a second guard, no keys for tooth actions, would also buzz). The existing "live: a whole-tooth redo is refused" test already covers `prev_tooth` from the AI |

CORE-9: I removed each guard one at a time and watched its test fail, then restored: pill-only read, settings-only set, known key names only, stripping `env` keys (Rust); stripping keys on save, ignoring keys in an old file, booleans-only status (TS); the Live tooth-jump refusal (engine, 2 tests fail).

Checks: `node scripts/merge-pr.mjs --check --fast` all 11 pass. `node --test` on `src/engine.test.ts` (10), `src/desktop/host.test.ts` (14), `src/desktop/mic-sync.test.ts` (3): all pass. `cargo test` 11 pass; `cargo check` (macOS) clean, no warnings; `cargo fmt --check` clean. Windows: `secrets.rs` compiled clean for `x86_64-pc-windows-msvc` in a scratch crate (the full app is still blocked by `ring` needing Windows SDK headers). `pnpm build:desktop` builds. `node scripts/test-changes.mjs`: the same 6 weakenings, all with reasons; none new.

Run: not run. The verify recipe covers only the web page, which this change does not touch. I did not start the desktop app, because it would write to the real Keychain on this Mac. Not yet tried on a real machine: saving, reading, and clearing a key in Windows Credential Manager and in the macOS Keychain.

Handoff:
- `src-tauri/src/secrets.rs` (new): key store trait, OS stores for Windows and macOS, window checks, settings stripping, tests with an in-memory store.
- `src-tauri/src/lib.rs`: `load_settings` and `save_settings` strip keys; new commands `read_api_keys`, `api_key_status`, `set_api_key`, `clear_api_keys`.
- `src-tauri/Cargo.toml`: `Win32_Security`, `Win32_Security_Credentials` features; `security-framework` on macOS.
- `src/desktop/host.ts`: `KEY_NAMES`, `loadKeys`, `loadKeyStatus`, `saveKey`, `clearKeys`; `settingsFrom` and `saveSettings` drop key names; `configOf(settings, keys)`. Each takes an `invoke` for tests.
- `src/desktop/pill.ts`: reads keys from Rust at start and on `settings-changed`. `src/desktop/settings.ts`: saves and clears keys through Rust, shows saved or unset only.
- `src/engine.test.ts`: two R2.5 tests.
- Left: an on-site check that keys save, survive a restart, and clear in Windows Credential Manager. A key saved by an older build in `settings.json` is wiped, not moved; the office must paste it again.
- Trap: a macOS Keychain prompt may appear the first time an unsigned dev build reads a key.

## 2026-11-25 builder: Astra round 3 findings R3.1 to R3.4

Astra round 3 (head 6784691) found 4 Important problems: R3.1 a clean lone depth ("three", "10") still called the AI filter, against decision 002; R3.2 keys in an old `settings.json` were wiped, not moved; R3.3 if audio setup failed after the mic opened, the mic stayed on and the open retried in a loop; R3.4 a late "stopped after 0" reply from a phrase typed before Stop paused the new session after Stop then Start.

| Item | State | Proof |
|---|---|---|
| R3.1 clean lone depths skip the AI | done | `needsAiFilter` now sends an accepted, cue-free, known-word phrase to the AI only when it is one sound-alike ("to", "for"). Tests: `src/ai-filter.test.ts` "clean runs, lone depths, and lone commands take the instant path, with no AI call"; `src/engine.test.ts` "live: a clean single depth types it with fixed rules and never calls the AI" |
| R3.2 old keys move before the file is rewritten | done | `secrets::move_old_keys` moves each old key into the store and keeps a key already stored. `load_settings_at` rewrites the file only when every move worked; `save_settings_at` moves old keys first and refuses the save if a move fails. Rust tests: `old_keys_move_to_the_store_and_a_saved_key_is_kept`, `an_old_key_moves_to_the_store_then_the_file_loses_it_and_a_second_launch_is_quiet`, `a_key_already_in_the_store_is_kept_over_the_old_file`, `a_failed_move_leaves_the_old_settings_file_untouched` |
| R3.3 failed mic setup closes the mic | done | `handle.start()` failing closes the handle, reports once, and sets a latch that clears only when `wanted()` goes false. Test: `src/desktop/mic-sync.test.ts` "audio setup failing after the mic opens closes it, reports once, and waits for the next Start" |
| R3.4 stale Stop reply | done | The typing job catches its own error and drops "stopped after 0" when its session is no longer the current one. New `stoppedCount` in `src/focus.ts`. Tests: `src/engine.test.ts` 'live: a late "stopped after 0" from before Stop leaves the new session listening' and 'live: a late "stopped after 2" from before Stop pauses the new session with the count' |

CORE-9: I removed each fix one at a time and watched its tests fail, then restored: the AI routing (2 tests fail), the stale STOPPED 0 guard (1 fails), the mic close-on-setup-failure and the retry latch (1 fails each), load's move-before-rewrite (2 fail), keeping a stored key (2 fail), save's move-first (1 fails). The "stopped after 2" test pins behavior that was already right, so it passes either way.

Checks: `node scripts/merge-pr.mjs --check --fast` all 11 pass. `node --test` on `src/engine.test.ts`, `src/ai-filter.test.ts`, `src/desktop/mic-sync.test.ts`, `src/desktop/host.test.ts`, `src/parser.test.ts`: 62 pass. `cargo test` 15 pass; `cargo check` (macOS) clean; `cargo fmt --check` clean. Windows: `secrets.rs` compiled for `x86_64-pc-windows-msvc` in a scratch crate (only "never used" warnings, since nothing calls it there). `keys.rs` was not changed and was not cross-checked: it needs `tauri`, which does not build for Windows on this Mac (`ring` needs Windows SDK headers). `pnpm build:desktop` builds. `node scripts/test-changes.mjs`: the same 6 weakenings; the `src/ai-filter.test.ts` and `src/engine.test.ts` reasons were updated for this round. `docs/findings/`: R3.1 to R3.4 answered, R2.4 and R2.5 shortened to 300 characters or fewer.

Run: not run. The verify recipe covers only the web page, and I did not start the desktop app, since it would touch the real Keychain on this Mac. Not yet tried on a real machine: moving an old key from `settings.json` into Windows Credential Manager.

Handoff:
- `src/ai-filter.ts`: `needsAiFilter` keeps clean accepted phrases on fixed rules; `src/ai-filter.test.ts` lists moved.
- `src/engine.ts`, `src/focus.ts`: the typing job ignores a stale "stopped after 0"; `stoppedCount` reads the count.
- `src/desktop/mic-sync.ts`: close on setup failure, one report, latch until the next Start.
- `src-tauri/src/secrets.rs`: `move_old_keys`. `src-tauri/src/lib.rs`: `load_settings_at` and `save_settings_at` (testable with any store), plus file tests.
- `docs/findings/`, `docs/weakenings/`, the plan's Decision log: updated.
- Left: on-site check that an old key moves into Windows Credential Manager on first launch.
- Trap: the Rust file tests write under the system temp folder and remove their folder at the end.

## 2026-11-25: review round 4 of the Tauri app (Astra, codex gpt-6.2-astra)

Verdict: changes needed on 8a1faba. 2 important.

1. Important, `src-tauri/src/lib.rs:84`: `save_settings_at` reads an unreadable `settings.json` as empty, so it skips moving old keys and then replaces the file, losing them. Treat only `NotFound` as absent; stop on any other read error.
2. Important, `src-tauri/src/lib.rs:66`: clearing keys deletes them from the credential store only. A key still in an old `settings.json` moves back on the next launch. Remove it from the file too, and say done only when both work.

## 2026-11-25 builder: Astra round 4 findings R4.1 and R4.2

| Item | State | Proof |
|---|---|---|
| R4.1 unreadable settings file stops a save | done | New `read_existing` in `lib.rs`: a missing file reads as empty; any other read error returns "could not read the saved settings file" and nothing is written. `save_settings_at` uses it. Tests: `an_unreadable_settings_file_stops_a_save_and_is_kept` (file set to mode 000, save fails, file unchanged), `a_missing_settings_file_still_saves` |
| R4.2 clearing removes the old copy too | done | New `clear_api_keys_at(label, path, store, names)`: checks the window, deletes each named key from the store, then removes only those keys from `settings.json` (rest kept), and returns `Ok` only after both. `secrets::clear_for` now takes the names; new `secrets::strip_named`. The `clear_api_keys` command calls it with both names. Tests: `clearing_a_key_also_removes_its_old_copy_so_a_later_launch_cannot_restore_it` (failing store keeps both old keys in the file, store recovers, OpenAI cleared, Deepgram and other settings kept, next load moves only Deepgram), `clearing_fails_when_the_old_copy_cannot_be_removed` |

CORE-9: with `save_settings_at` reading through `unwrap_or_default` again, the unreadable-save test fails. With the file step of `clear_api_keys_at` removed, both clearing tests fail. Both fixes put back; all pass.

Checks: `node scripts/merge-pr.mjs --check --fast` all 11 pass. `cargo test` 19 pass; `cargo check` (macOS) clean; `cargo fmt --check` clean. `node scripts/test-changes.mjs`: the same 6 weakenings as round 3, none new. Windows was not cross-compiled this round (no Windows-only code changed). The unreadable-file tests use Unix file modes, so they run on macOS and Linux only.

Run: not run. The verify recipe covers only the web page, and starting the desktop app would touch the real Keychain on this Mac.

Handoff:
- `src-tauri/src/lib.rs`: `read_existing`, `save_settings_at` uses it, new `clear_api_keys_at`, `clear_api_keys` command now takes the app handle for the settings path; 4 new tests and a `Flaky` test store.
- `src-tauri/src/secrets.rs`: `strip_keys` shares a `strip` helper with new `strip_named`; `clear_for` takes the key names. The task said lib.rs only; this small change avoids copying the key-stripping code.
- Decision log: `load_settings_at` stays lenient on read errors (it never writes after a failed read); TS caller unchanged.
- Left: none from round 4. Still open from round 3: on-site check of the key move into Windows Credential Manager.
- Trap: the unreadable-file tests set mode 000 and set it back before reading; a test run as root would read the file anyway and fail.

## 2026-12-04: kit 5.5.1 verification review of the Tauri app (Astra + Neon High)

Astra verdict: changes needed on 672c649 (1 important, 1 nit, level deep, security open; all 6 weakenings allowed).
Neon High verdict: approve on 672c649 (0 important, 4 nit, level deep, security clear; all 6 weakenings allowed).

- R1.1 Important (Astra), `src/desktop/settings.ts:59` / `src/config.ts` / `src/desktop/host.ts`: speech can go to a different service than the one shown in Settings. Selecting Deepgram with only an OpenAI key saved fell back to OpenAI and enabled its AI filter, which would send audio to OpenAI even if the office only approved Deepgram. Block microphone startup when the selected service lacks a key, never fall back to the other provider, and test both services with only the other service's key saved.
- R1.2 Nit (Astra & Neon High), `profiles/eaglesoft.json:10`: README still omits unverified `prev_tooth` Left key (staged in `docs/drafts/readme-prev-tooth.patch` for head agent to apply on `lead/000-close`; answer `later`).
- N1 Nit (Neon High), `src-tauri/src/secrets.rs:173-177`: in Windows `os::get`, guard `if cred.CredentialBlob.is_null() || cred.CredentialBlobSize == 0` before `std::slice::from_raw_parts` and return `Ok(None)` after `CredFree` to avoid null-slice UB on empty Win32 credentials.
- N2 Nit (Neon High), `src/desktop/settings.ts:159` and `:277`: wrap `saveSettings` in `try/catch`, display a clear error in `#saved`, and still refresh key status / clear inputs / emit `"settings-changed"` if keys were saved.
- N3 Nit (Neon High), `src-tauri/src/lib.rs:67`, `src/desktop/pill.ts:44`, `src/desktop/settings.ts:41`: ignore cleanup rewrite failure in `load_settings_at` (`let _ = write_settings(path, &cleaned);`) so next launch retries cleanup instead of aborting startup, and add `.catch(() => settingsFrom(""))` to top-level `loadSettings()` in both windows.

## 2026-12-04 builder: kit 5.5.1 review fixes R1.1, N1, N2, N3

| Item | State | Proof |
|---|---|---|
| R1.1 chosen service never falls back | done | `config.ts`: new `pickProvider(wanted, saved)`; an explicit `STT_PROVIDER` always wins, with no choice the saved key picks (Deepgram first). New `keyMissing` and `missingKeyNote`; `aiFilter` needs OpenAI chosen and its key. `engine.ts`: `providerFor` returns null and `startListening` stops with the note when `keyMissing`. `settings.ts`: the dropdown uses `pickProvider` with the saved key status, so it shows what `configOf` picks. Tests: `config.test.ts` (both services with only the other key, `pickProvider` table), `host.test.ts` (dropdown rule equals `configOf`), `engine.test.ts` (both services: Start blocked, state provider `none`, note names the service, no OpenAI or WebSocket connection, filter never called) |
| N1 empty Windows credential | done | `secrets.rs` `os::get`: null blob or size 0 frees the credential and returns `Ok(None)` before any slice is made. No test: Windows-only code; `cargo check --target x86_64-pc-windows-msvc` cannot build `ring` on this Mac (no Windows C headers), so CI's Windows build is the compile check |
| N2 settings save errors | done | `settings.ts`: `saveSettings` in `save()` is in `try/catch` with a message in `#saved`; if keys were saved first, `keysChanged()` still refreshes key status, clears the key inputs (via `fillForm`), and emits `settings-changed`. The mode button save now catches and shows an error. No unit test: DOM page code with no test harness |
| N3 startup survives a failed cleanup | done | `lib.rs` `load_settings_at`: `let _ = write_settings(...)`. `pill.ts` and `settings.ts`: top-level `loadSettings().catch(() => settingsFrom(""))`. Test: `a_read_only_settings_file_with_an_old_key_still_loads_after_the_key_moves` (folder mode 500: load works, key in store, file unchanged; folder writable again: next load cleans the file) |

CORE-9 (all on c657e46, each put back after): with an explicit choice allowed only when its key is set, 6 TS tests fail (config, host, both engine tests). With the two `keyMissing` guards removed from `engine.ts`, both engine tests fail. With `!keyMissing` removed from `aiFilter`, the OpenAI-with-only-Deepgram config test fails. With `write_settings(path, &cleaned)?` back, the read-only Rust test fails.

Decision log: with no choice and no keys, the Settings dropdown shows Deepgram, matching the auto order in `pickProvider`. The server (`pnpm start`) follows the same rule: `STT_PROVIDER` set with no matching key now blocks Start instead of using the other key.

Handoff:
- `src/config.ts`, `src/engine.ts`: chosen service rule and blocked Start.
- `src/desktop/settings.ts`, `src/desktop/pill.ts`: dropdown rule, save errors, safe first load.
- `src-tauri/src/secrets.rs`, `src-tauri/src/lib.rs`: null blob guard, ignored cleanup rewrite failure, one new test.
- `docs/weakenings/build-000-tauri-desktop.md`: one line for the changed `config.test.ts` assertion.
- Left: R1.2 README note (head agent, `lead/000-close`). On-site: the Windows empty-credential path is untested.
- Trap: the read-only test sets its temp folder to mode 500 and back before unwrapping; run as root it would fail.

## 2026-12-04: kit 5.5.1 verification review round 2 of the Tauri app (Astra + Neon High)

Astra verdict: changes needed on 7b0e37b (2 important, 0 nit, level deep, security open; all 7 weakenings allowed).
Neon High verdict: approve on 7b0e37b (0 important, 2 nit, level deep, security clear; all 7 weakenings allowed).

- R2.1 Important (Astra), `src/desktop/pill.ts:45` (and `:226` Neon Nit 1): a `loadSettings()` failure falls back to `settingsFrom("")`, which looks identical to first launch and can silently select Deepgram when OpenAI was configured. Keep a failed settings read distinct from a first launch: block Start (keep the mic off, open no speech connection, show a clear error) until settings load cleanly. Guard both startup (`pill.ts:45`) and `"settings-changed"` reload (`pill.ts:226`). Add a unit test confirming Start opens no speech connection after a failed read.
- R2.2 Important (Astra & Neon High), `src/desktop/settings.ts:165`: on partial save failure (`saveKey` succeeds, `saveSettings(next)` throws), `keysChanged()` called `fillForm()` and overwrote the user's unsaved `#provider`, `#hotkey`, `#profile`, and key fields with the old settings, so clicking Save again saved the old service and said "Saved." Refresh only the saved-key placeholders and clear the key inputs while preserving the user's edited form values. Add a unit test proving a retry Save writes the user's original edited choice.

## 2026-12-04 builder: round 2 review fixes R2.1 and R2.2 (Astra + Neon High)

- R2.1 done. `readSettings` in `src/desktop/host.ts` returns the settings plus a block note when `load_settings` fails. The pill sets it with the new `engine.setConfigBlock` at startup and on every `settings-changed` reload (now `reloadSettings`, caught so it never rejects unhandled). While blocked, Start stays off with "Paused: could not read saved settings, so the mic stays off until settings load.", no speech connection opens, and practice phrases skip the AI filter. A later clean read clears it. Test: `host.test.ts` "unreadable settings block Start with both keys saved until a clean read" (both keys saved; blank start, then OpenAI loads and Start connects to OpenAI, then a failed reload blocks again with OpenAI config kept, filter never called).
- R2.2 done. Save moved from `settings.ts` to `src/desktop/save-form.ts` (`saveForm`, with the form passed in). When a key saves and `save_settings` fails, it refreshes only the key placeholders and clears the key inputs, tells the pill, and does not refill the form. Test: `save-form.test.ts` "a partial save failure keeps the edited form, and Save again writes the edited choice".
- CORE-9 proofs, each removed, test seen failing (15 pass, 1 fail or 0 pass, 1 fail), then restored and passing:
  - A: removed `if (configBlock) return stopListening(configBlock)` in `engine.ts`: host test fails.
  - B: `readSettings` returns block "" on a failed read: host test fails.
  - C: partial-failure path calls `refill(settings)` instead of `showKeyStatus`: save-form test fails.
  - D: removed the `!configBlock` guard on simulate: host test fails (needs the failed reload after OpenAI loaded; blank settings pick Deepgram, which never filters).
- Not unit tested: the pill's own wiring (`pill.ts` is a DOM module); its `.catch` on reload sets the same block note.
- Decision log: `setConfigBlock` is a separate engine input, not a fake config, so the note shows and the mode from settings is not lost. On a failed reload the pill keeps the last good settings for mic and hotkey.
- Checks: `node --test` on host, save-form, engine, config tests all pass; tsc, prettier, oxlint, eslint, switch-offs, ratchets clean; test-changes shows the same 7 weakenings, each with a reason under 300 chars.
- Handoff: files changed: `src/engine.ts` (block), `src/desktop/host.ts` (`readSettings`, `Invoke` export), `src/desktop/pill.ts` (startup and reload), `src/desktop/save-form.ts` (new), `src/desktop/settings.ts` (uses it), two test files, findings file. Nothing left from round 2.

## 2026-12-04: kit 5.5.1 verification review round 3 of the Tauri app (Astra + Neon High)

Astra verdict: changes needed on b01a344 (1 important, 0 nit, level deep, security open; all 8 weakenings allowed).
Neon High verdict: changes needed on 04a7d3b (1 important, 1 nit, level deep, security open; all 8 weakenings allowed).

- R3.1 Important (Astra & Neon High), `src-tauri/src/lib.rs:61-76`: `load_settings_at` calls `fs::read_to_string(path).unwrap_or_default()` and maps `secrets::strip_keys` parse errors to `Ok(String::new())`, so an unreadable or corrupt `settings.json` looks like a clean first launch (`Ok("")`) and bypasses `readSettings`'s `configBlock`. Fix: use `read_existing(path)?`, return `Ok(String::new())` only when `raw.trim().is_empty()`, and return `Err(e.into())` (never quoting file contents) on unreadable or corrupt JSON. Add Rust tests proving missing file (`Ok("")`), unreadable file (`Err`), and corrupt JSON (`Err`) are distinct.
- N3.1 Nit (Neon High), `src/desktop/pill.ts:227-244`: serialize or guard `reloadSettings()` with a monotonically increasing reload counter so an older slow reload cannot overwrite a newer clean reload.

## 2026-12-04 builder: round 3 fixes R3.1 and N3.1 on PR #1

- R3.1 done. `load_settings_at` in `src-tauri/src/lib.rs` now uses `read_existing(path)?`: only a missing file is empty (`Ok("")`); an unreadable file is an error. A blank file is `Ok("")`. Damaged JSON returns the `strip_keys` error ("settings are not valid JSON"), which never quotes the file. `readSettings` in `host.ts` already turns that error into the Start block. New tests in `lib.rs`: missing settings file loads as a first launch, unreadable settings file fails to load (mode 000, restored before cleanup), damaged settings file fails to load without quoting it.
- CORE-9 proof for R3.1: put back `fs::read_to_string(path).unwrap_or_default()` and `Err(_) => Ok(String::new())`, ran `cargo test`: 2 failed (damaged and unreadable load tests), 21 passed. Restored the fix: 23 passed.
- N3.1 done. `reloadSettings` in `src/desktop/pill.ts` takes a number from a rising `reloadSeq` counter before it reads, reads settings and keys, then returns early if a newer reload started, so a slow older read never overwrites settings, keys, engine config, or the block. No unit test: `pill.ts` is the top-level window script with no test harness; checked by reading and by `tsc`.
- Note for the head agent: the Settings window (`settings.ts:45`) still falls back to default settings when load fails, so on a damaged file Save writes fresh settings over it. That is a repair path, not a key leak (save still moves old keys first), so it was left as is.
- Files: `src-tauri/src/lib.rs` (fix and 3 tests), `src/desktop/pill.ts` (reload guard), `docs/findings/build-000-tauri-desktop.md` (R3.1 line), this log.

## 2026-12-04: kit 5.5.1 verification review round 4 of the Tauri app (Astra + Neon High) and REV-6 split

Astra verdict: changes needed on f3448c54 (2 important, 0 nit, level deep, security open; all 8 weakenings allowed).
Neon High verdict: approve on f3448c54 (0 important, 0 nit, level deep, security clear; all 8 weakenings allowed).

- R4.1 Important (Astra), `src-tauri/src/lib.rs:63`: an existing zero-byte or whitespace-only `settings.json` returns `Ok("")` like a missing file and bypasses `readSettings`'s Start block. Distinguish `NotFound` (`Ok(None)`) from any existing empty/whitespace file (`Err`), with Rust tests for both.
- R4.2 Important (Astra), `src/desktop/pill.ts:233`: add a regression unit test for the `reloadSeq` overlapping-read guard and record N3.1 in the findings file.

REV-6 decision: PR #1 reached `maxTaskReviewRounds` (4/4) with 12 code commits and 61 files combining engine extraction, Rust SendInput/credential store, and desktop UI. Per REV-6 ("rethink or split this task"), PR #1 is closed (branch `origin/build/000-tauri-desktop` kept intact on GitHub for reference), Slice 000 is parked, and the desktop app is split cleanly into Slice 001 (Core Engine & Provider Safety) and Slice 002 (Tauri v2 Desktop App, including R4.1 and R4.2 fixes from day 1).
