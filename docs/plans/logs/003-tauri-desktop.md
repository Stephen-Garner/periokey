# 003: Tauri v2 desktop app shell log

## 2026-12-04 builder: Task 1, Rust Tauri v2 backend and R4.1 fix

- Done: ported `src-tauri/` (Cargo.toml, Cargo.lock, build.rs, tauri.conf.json, capabilities/default.json, icons/, src/main.rs, src/lib.rs, src/keys.rs, src/secrets.rs), `assets/periokey-logo.svg`, `.gitignore` (desktop/js/, src-tauri/target/, src-tauri/gen/), and `eslint.config.mjs` (ignores those build folders) from `origin/build/000-tauri-desktop`. Weakening reason in `docs/weakenings/build-003-tauri-desktop.md`.
- Done: R4.1. `read_existing` returns `Result<Option<String>, String>`: `NotFound` is `Ok(None)`, so only a missing file is a first launch (`Ok("")`). An existing zero-byte or blank file fails `load_settings_at` with a fixed message and is left untouched. `save_settings_at` skips the old-key move when there is no file; `clear_api_keys_at` treats a missing or blank file as nothing to strip, and damaged JSON still errors.
- Proof: new tests `a_zero_byte_settings_file_fails_to_load_and_is_kept`, `a_whitespace_only_settings_file_fails_to_load_without_quoting_it`, `clearing_keys_with_a_missing_or_blank_settings_file_succeeds`, `clearing_keys_with_damaged_settings_json_still_fails`; existing `a_missing_settings_file_loads_as_a_first_launch` still passes. With the blank check switched back to `Ok(String::new())`, the two load tests fail (25 passed, 2 failed); restored, 27 passed.
- Run: `cargo test` 27 passed; `cargo fmt --check` clean; `cargo check` clean; `cargo clippy` no warnings; `pnpm test` 148 passed (through the test slot); `node scripts/merge-pr.mjs --check --fast` all 11 checks passed.
- Not run: the `docs/verify.md` practice page recipe, because this task changes no TypeScript or page code. The desktop app itself cannot launch until Task 2 adds the windows.

Handoff:
- Added `desktop/.gitkeep` so `tauri::generate_context!` compiles (it needs `frontendDist` `../desktop` to exist). Task 2 adds the real files and may delete the placeholder.
- Trap: the first `cargo test` compiles all of Tauri (a few minutes); `src-tauri/target/` is gitignored.
- Left for Task 2: `src/desktop/`, `desktop/` HTML/CSS, package.json scripts, tsconfig, `EngineDeps` notes, R4.2.

## 2026-12-04: Task 1 Round 1 review findings (Astra + Neon High)

- Codex Astra verdict: changes needed on `2732696` (1 important, 0 nit, `LEVEL: standard`; official receipt `docs/receipts/003-1-21d99172.json`; `eslint.config.mjs` weakening allowed).
- Gemini 4 Neon High verdict: approve on `2732696` (0 important, 1 nit, `LEVEL: standard`; `eslint.config.mjs` weakening allowed).

Findings to fix on `build/003-tauri-desktop`:

- **R1.1 Important** (Astra), `src-tauri/src/lib.rs:104`: `save_settings_at` can overwrite a recoverable API key in an existing, nonblank, damaged `settings.json`. When `read_existing(path)?` returns `Some(old)` and `!old.trim().is_empty()`, propagate `secrets::strip_keys(&old)?` (returning its safe parsing error before writing, without quoting the file contents) instead of ignoring `Err` with `matches!(...)`. Add a Rust unit test proving that saving over a damaged nonblank `settings.json` fails without quoting the file and leaves the original bytes untouched on disk (and prove CORE-9 by verifying the test fails without the fix).
- **N1.1 Nit** (Neon High), `src-tauri/src/lib.rs:185`: in `set_hotkey`, if registering the new shortcut fails and restoring `old` via `shortcuts.register(old)` also fails, clear `*current = None` instead of ignoring the error with `let _ = shortcuts.register(old);`, so a subsequent `set_hotkey(old)` does not short-circuit without re-registering.

Fix builder instructions:
- Work directly on branch `build/003-tauri-desktop` (starting from `origin/build/003-tauri-desktop`) and push to `origin/build/003-tauri-desktop` so PR #26 updates in place.
- Answer R1.1 in `docs/findings/build-003-tauri-desktop.md` (`- R1.1 Important: fixed: <10 to 300 char note>`) and check `node scripts/findings.mjs` reports 0 unanswered findings.
- Run `cargo fmt --check`, `cargo check`, `cargo test` in `src-tauri/`, `pnpm test`, and `node scripts/merge-pr.mjs --check --fast`, and stamp the product-code commit `Verified: tests, checks`.

## 2026-12-04 builder: Task 1 fix round 1 (R1.1, N1.1)

- Done: R1.1. `save_settings_at` (`src-tauri/src/lib.rs`) now propagates `secrets::strip_keys(&old)?` for an existing nonblank file, so damaged JSON fails with the fixed "settings are not valid JSON" error before any write. A blank existing file is still replaced.
- Done: N1.1. `set_hotkey` sets the remembered hotkey to `None` when re-registering the old one fails.
- Proof: new tests `saving_over_a_damaged_settings_file_fails_and_keeps_it` (error does not quote the key; bytes on disk unchanged) and `saving_over_a_blank_settings_file_replaces_it`. With the old `matches!(...)` line put back, the damaged-file test fails (28 passed, 1 failed); restored, 29 passed. N1.1 has no unit test: `set_hotkey` needs a live Tauri `AppHandle` and the OS shortcut service.
- Run: `cargo fmt --check` clean; `cargo check` clean; `cargo clippy` no warnings; `cargo test` 29 passed. `pnpm test` and `merge-pr.mjs --check --fast` results below in the builder report.
- Not run: `docs/verify.md` practice page recipe; no TypeScript or page code changed.

Handoff: only `src-tauri/src/lib.rs`, `docs/findings/build-003-tauri-desktop.md`, the plan Decision log, and this note changed. Nothing left for this round.

## 2026-12-04: Task 1 Round 2 review findings (Astra + Neon High)

- Codex Astra verdict: changes needed on `3a0e495` (1 important, 0 nit, `LEVEL: standard`; official receipt `docs/receipts/003-1-43a54d09.json`; R1.1 accepted; `eslint.config.mjs` weakening allowed).
- Gemini 4 Neon High verdict: approve on `4381b55` (0 important, 0 nit, `LEVEL: standard`; R1.1 and N1.1 accepted; `eslint.config.mjs` weakening allowed).

Finding to fix on `build/003-tauri-desktop`:

- **R2.1 Important** (Astra), `src-tauri/src/lib.rs:191`: add a unit test covering the shortcut-recovery fix in `set_hotkey` (clearing `*current = None` when both registering the new shortcut and restoring the old one fail). Extract the hotkey state transition from `set_hotkey` into a small pure helper function (taking `&mut Option<String>`, the requested hotkey `&str`, and `register`/`unregister` closures or a tiny trait) called by `set_hotkey`, and write a Rust unit test that forces both attempts to fail, then requests the old shortcut again and verifies that registration is attempted a third time. Prove CORE-9: temporarily removing `*current = None` makes the new test fail, then restore it and verify all tests pass.

Fix builder instructions:
- Create branch `build/003-tauri-desktop-fix2` from `origin/build/003-tauri-desktop` and push to `origin/build/003-tauri-desktop` (`git push origin HEAD:build/003-tauri-desktop`) so PR #26 updates in place.
- Answer R2.1 in `docs/findings/build-003-tauri-desktop.md` (`- R2.1 Important: fixed: <10 to 300 char note>`).
- Run `cargo fmt --check`, `cargo check`, `cargo clippy`, `cargo test` in `src-tauri/`, `pnpm test`, and `node scripts/merge-pr.mjs --check --fast`, and stamp the product-code commit `Verified: tests, checks`.

## 2026-12-04 builder: Task 1 fix round 2 (R2.1)

- Done: R2.1. `src-tauri/src/lib.rs`: new pure helper `change_hotkey` holds the hotkey state change; `set_hotkey` calls it with closures over `global_shortcut()`. Behavior is unchanged.
- Proof: new tests `a_lost_hotkey_is_registered_again_when_asked_for` (both registrations fail, state becomes `None`, then asking for the old hotkey makes a third `register` call) and `a_failed_hotkey_change_keeps_the_restored_old_one`. With `*current = None` removed, the first test fails (30 passed, 1 failed); restored, 31 passed.
- Run: `cargo fmt --check` clean; `cargo check` and `cargo clippy` clean; `cargo test` 31 passed. `pnpm test` and `merge-pr.mjs --check --fast` results are in the builder report.
- Not run: `docs/verify.md` practice page recipe; no TypeScript or page code changed.

Handoff: only `src-tauri/src/lib.rs`, `docs/findings/build-003-tauri-desktop.md`, the plan Decision log, and this note changed. Nothing left for this round.

## 2026-12-04 builder: Task 2 (desktop TypeScript, windows, build, R4.2)

- Done: ported `src/desktop/` (`host.ts`, `mic-sync.ts`, `save-form.ts`, `pill.ts`, `settings.ts` and tests), `desktop/` (`pill.html`, `settings.html`, `style.css`), `package.json` (`build:desktop`, `tauri`, `@tauri-apps/cli`, `esbuild`), `pnpm-lock.yaml` (additions only), `pnpm-workspace.yaml`, and `tsconfig.json` from `origin/build/000-tauri-desktop`. Removed `desktop/.gitkeep`.
- Done: `src/engine.ts` gets only `micBlockedNote?`, `noTargetNote?` (web text kept when omitted) and a `hello` reply. All Slice 001 and 002 engine changes on `main` are kept; the reference engine was not copied.
- Done: R4.2. New `src/desktop/reload.ts` (`createReloadRunner`), used by `pill.ts`. `src/desktop/reload.test.ts`: reload 1 starts, reload 2 starts, reload 2 finishes, then reload 1 finishes; only reload 2's settings, keys, and block apply. With the `mine !== seq` line removed, 2 of 3 tests fail; restored, 3 pass.
- Proof: `host.test.ts` 18 pass (two new tests fail when `deps.noTargetNote ??` and `deps.micBlockedNote ??` are removed). `engine.test.ts` 45 pass (the hello test fails without the hello line). `mic-sync.test.ts` 4 pass, `save-form.test.ts` 1 pass.
- Run: `pnpm run build:desktop` built `desktop/js/pill.js` (53.8 kb) and `settings.js` (18.2 kb); `desktop/js/` stays gitignored. `docs/verify.md` practice recipe on port 4321, driven over the page's WebSocket: keys `3 2 B`, `1 2`, `⌫`; no server errors; server stopped by PID. `node scripts/merge-pr.mjs --check --fast`: all pass.
- Not run: the Tauri app itself (`pnpm tauri dev`) and a full `pnpm test` run (builders run single files).

Handoff: files above. Nothing left for Task 2. Trap: `pill.ts` and `settings.ts` use top-level `await` and `window.__TAURI__`, so tests import only `host.ts`, `mic-sync.ts`, `save-form.ts`, and `reload.ts`, never the window scripts.

## 2026-12-04: Task 2 Round 1 review findings (Astra + Neon High)

- Codex Astra verdict: changes needed on `164c4dc` (4 important, 0 nit, `LEVEL: standard`; official receipt `docs/receipts/003-2-62608339.json`; `src/engine.test.ts` and `tsconfig.json` allowed; `src/desktop/host.test.ts` refused due to fixed 20 ms waits).
- Gemini 4 Neon High verdict: approve on `164c4dc` (0 important, 4 nit, `LEVEL: standard`; all 3 rulings allowed).

Findings to fix on `build/003-tauri-desktop-2`:

- **R1.1 Important** (Astra), `src/desktop/pill.ts:74`: Live mode can open a speech connection on macOS because `pill.ts` always supplies `desktopInjector`. Add a platform-checked factory (for example `desktopInjectorFor(platform, invoke)` in `src/desktop/host.ts`, returning `null` unless the platform is Windows such as `/win/i`, and wired from `pill.ts` using `navigator.platform || navigator.userAgent`). Add a desktop test in `src/desktop/host.test.ts` proving that with a saved program name and dummy key on macOS (`"MacIntel"` / `"darwin"`), pressing Start in Live mode makes zero speech connection attempts and pauses with the refusal note.
- **R1.2 Important** (Astra), `src/desktop/settings.ts:45`: A failed initial `loadSettings()` fell back to blank defaults, so clicking a mode button or saving afterwards overwrote the saved microphone, speech provider, and dental program name with defaults. Extract a clean testable helper in `src/desktop/` (for example `settings-state.ts` + `settings-state.test.ts`) wired into `settings.ts` that keeps the read failure visible (`unread` state) and retries `loadSettings()` before allowing any write (both Save and Practice/Live mode switches): if the retry still fails, refuse to write and show the read error; if storage has recovered, apply the change on top of the freshly loaded settings so existing mic, provider, and program name are preserved. Add unit tests proving that changing mode after a failed initial read preserves existing saved settings once storage recovers and writes nothing while storage stays unreadable.
- **R1.3 Important** (Astra), `src/desktop/save-form.ts:85`: When saving two keys in `saveForm`, if the first key saves and the second key fails, `saveForm` threw before refreshing saved-key status or notifying the pill (`"settings-changed"`), leaving the pill on stale credentials. Track which key names succeeded; when a later key fails after an earlier key succeeded, still refresh key status (`loadKeyStatus`), notify the pill (`onSaved` / `"settings-changed"`), clear only the succeeded key input(s), keep the failed key input intact for retry, and report the error clearly. Add a unit test in `src/desktop/save-form.test.ts` covering this two-key partial-failure case.
- **R1.4 Important** (Astra), `src/desktop/host.test.ts:255`: Remove both fixed 20 ms `setTimeout` waits from the blocked-speech test in `src/desktop/host.test.ts` and replace them with deterministic completion checks (no fixed waits; flush microtasks/promises or check after awaited completion). Then run `node scripts/test-changes.mjs` and update `docs/weakenings/build-003-tauri-desktop-2.md` so the `src/desktop/host.test.ts` reason accurately matches what `test-changes.mjs` still spots (the temporary `globalThis.WebSocket` swap restored in `finally`, with zero fixed waits).
- **N1.1 Nit** (Neon High), `src/desktop/pill.ts:205`: In `applyHotkey()`, call `render()` after clearing `sideNote = ""` inside `if (sideNote.startsWith("Hotkey"))` so a resolved hotkey conflict disappears immediately.
- **N1.2 Nit** (Neon High), `src/desktop/settings.ts:207`: `await tauri.event.listen("engine-out", ...)` before sending `{ type: "hello" }` at startup so `hello` cannot race ahead of listener registration.
- **N1.3 Nit** (Neon High), `desktop/settings.html:90`: Add `<i>unverified</i>` to `bleeding` (and any other Eaglesoft key still marked unverified in `README.md`) so the Settings form matches `docs/spec.md` and `README.md`.
- **N1.4 Nit** (Neon High), `src/desktop/settings.ts:300`: Defer `allowMic()` (`getUserMedia`) while `document.hidden` is true so app startup with a hidden Settings window does not trigger an OS mic prompt; re-run `listMics()` when the window becomes visible or focused.

Fix builder instructions:
- Create branch `build/003-tauri-desktop-2-fix1` from `origin/build/003-tauri-desktop-2` and push to `origin/build/003-tauri-desktop-2` (`git push origin HEAD:build/003-tauri-desktop-2`) so PR #29 updates in place.
- Prove CORE-9 for every Important fix (R1.1, R1.2, R1.3, R1.4).
- Answer all findings (R1.1 to R1.4 and N1.1 to N1.4) in `docs/findings/build-003-tauri-desktop-2.md` (10 to 300 chars per note).
- Run `pnpm run build:desktop` (leaving `desktop/js/` untracked/gitignored), all `src/desktop/*.test.ts` and `src/engine.test.ts`, `node scripts/merge-pr.mjs --check --fast`, and `docs/verify.md` practice smoke test (stop server by PID only), and stamp the product-code commit `Verified: ran, tests, checks`.

## 2026-12-04 builder: Task 2 fix round 1 (R1.1 to R1.4, N1.1 to N1.4)

All 8 findings done in `525e718` on `build/003-tauri-desktop-2`.

- R1.1 done: `desktopInjectorFor` in `src/desktop/host.ts`, wired in `pill.ts`. Test: `host.test.ts` "Live on macOS ... makes no speech connection" (MacIntel and darwin) and "on Windows the Live typing helper is made".
- R1.2 done: new `src/desktop/settings-state.ts`, wired into `settings.ts` for Save and both mode buttons. Tests: `settings-state.test.ts` (3).
- R1.3 done: `src/desktop/save-form.ts`. Test: `save-form.test.ts` "when the second key fails after the first saved ...".
- R1.4 done: both fixed waits in `host.test.ts` replaced by a one-turn `setImmediate` flush; weakening reason updated.
- N1.1 to N1.4 done (`pill.ts`, `settings.ts`, `desktop/settings.html`); no unit tests (browser-only window code).
- CORE-9: with each Important fix broken in turn (always make the helper; `/win/i`; write without re-read; early return on key failure), the matching test file failed (1, 1, 3, 1 failures); restored, all pass.
- Checks: `src/desktop/*.test.ts` and `src/engine.test.ts` all pass (host 20, mic-sync 4, reload 3, save-form 2, settings-state 3, engine 45); `pnpm run build:desktop` done (`desktop/js/` stays untracked); `docs/verify.md` practice run on port 4321 gave 3 2 B, then 1 2, then ⌫, no terminal error, server stopped by PID.

Handoff: files changed: `src/desktop/host.ts` (platform check), `pill.ts` (wiring, N1.1), `settings-state.ts` + test (R1.2), `settings.ts` (R1.2 wiring, N1.2, N1.4), `save-form.ts` + test (R1.3), `host.test.ts` (R1.1 test, R1.4), `desktop/settings.html` (N1.3). Left: Round 2 review. Trap: `navigator.platform` is deprecated but still filled in WebView2 and WKWebView; `userAgent` is the fallback.

## 2026-12-04: Task 2 Round 2 review findings (Astra + Neon High)

- Codex Astra verdict: changes needed on `dd3dc5b` (1 important, 0 nit, `LEVEL: standard`; official receipt `docs/receipts/003-2-f5abae29.json`; all 3 weakenings allowed; R1.1, R1.3, R1.4, N1.1 to N1.4 accepted).
- Gemini 4 Neon High verdict: approve on `dd3dc5b` (0 important, 2 nit, `LEVEL: standard`; all 3 weakenings allowed; all Round 1 findings accepted).

Findings to fix on `build/003-tauri-desktop-2`:

- **R2.1 Important** (Astra), `src/desktop/settings.ts:141` / `src/desktop/settings-state.ts`: Save can overwrite recovered settings while a mode change is still saving. When the first settings read fails, selecting a mode recovers the saved settings (flipping `unread` to false) and starts `save(...)`, and while that mode write is still in flight, pressing Save passes the unread check and saves stale blank form fields (overwriting the saved microphone, provider, and program name). Fix in `src/desktop/settings-state.ts` and `src/desktop/settings.ts`:
  - Keep a busy/in-flight guard in `settings-state.ts` (or keep `formReady` / busy lock until the pending mode switch or save finishes AND the caller has repopulated the form with the recovered settings) so `prepareSave` and `switchMode` both refuse/no-op with a `"busy"` (or `"reloaded"`) outcome while any write is pending, AND in `settings.ts` disable the Save button and both mode buttons until the pending change finishes and the form displays the recovered values!
  - Add a unit test in `src/desktop/settings-state.test.ts` that lets the initial read fail, starts a mode change whose `save` promise is held open after the retry recovers the saved microphone, calls `prepareSave` (and/or a second mode change) before releasing the held write, verifies Save is blocked (does not return `"write"`), releases the write, and verifies the recovered settings survive cleanly. Prove CORE-9: temporarily removing the busy lock fails the new test.
- **N2.1 Nit** (Neon High), `src/desktop/settings.ts:332`: In `listMicsIfHidden`, set `micsHidden = false` synchronously before calling `void listMics()` so back-to-back `visibilitychange` and `focus` events when the Settings window first opens do not start two concurrent `listMics()` / `getUserMedia()` calls.
- **N2.2 Nit** (Neon High), `src/desktop/settings.ts:124`: In `reloaded()`, refill the profile dropdown from the freshly loaded `config.profile` (not stale `view?.profile`), so if both pill and Settings failed to read `settings.json` on startup while the saved file uses a non-default profile like `generic`, the reloaded form shows the saved profile instead of stale `"eaglesoft"`.

Fix builder instructions:
- Create branch `build/003-tauri-desktop-2-fix2` from `origin/build/003-tauri-desktop-2` and push to `origin/build/003-tauri-desktop-2` (`git push origin HEAD:build/003-tauri-desktop-2`) so PR #29 updates in place.
- Answer R2.1, N2.1, and N2.2 in `docs/findings/build-003-tauri-desktop-2.md` (10 to 300 chars per note).
- Run `pnpm run build:desktop` (leaving `desktop/js/` untracked/gitignored), all `src/desktop/*.test.ts` and `src/engine.test.ts`, `node scripts/merge-pr.mjs --check --fast`, and `docs/verify.md` practice smoke test (stop server by PID only), and stamp the product-code commit `Verified: ran, tests, checks`.


## 2026-12-04 builder: Task 2 fix round 2 (R2.1, N2.1, N2.2)

- R2.1 done: `exclusive()` lock in `src/desktop/settings-state.ts`; Save and mode switches in `src/desktop/settings.ts` run inside it (form refill included) with Save and mode buttons disabled. Test: `settings-state.test.ts` "Save and a second mode switch are refused while a recovering mode switch is still saving". CORE-9: with `if (busy)` changed to `if (false)`, that test failed (3 pass, 1 fail); restored, 4 pass.
- N2.1 done: `listMicsIfHidden` clears `micsHidden` before `listMics()`. No unit test (DOM-only startup code in `settings.ts`, which has no test harness).
- N2.2 done: `reloaded()` calls `fillForm(true)`, which uses the saved profile. No unit test, same reason.
- Run: `pnpm run build:desktop` ok (`desktop/js/` stays untracked). Tests: host 20, mic-sync 4, reload 3, save-form 2, settings-state 4, engine 45, all pass. `docs/verify.md` practice smoke via agent-browser on port 4321: generic profile, the three phrases accepted, last keys sent ⌫; server stopped by PID.
- Handoff: files changed: `src/desktop/settings-state.ts` (lock), `src/desktop/settings-state.test.ts` (new test), `src/desktop/settings.ts` (lock use, disabled buttons, N2.1, N2.2). Left: review. Trap: `pnpm start &` gives the `pnpm` PID; the `node src/server.ts` child keeps running after `kill $!`, so also stop the child by its own PID.
