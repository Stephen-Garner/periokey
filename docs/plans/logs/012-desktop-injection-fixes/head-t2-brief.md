# Task 2 Brief: Desktop UI Guards, Test Cancellation, Migration Blocking, and `openChosenMic` Nit (`build/012-desktop-ui-fixes`)

Build Task 2 on `build/012-desktop-ui-fixes` branched from `origin/main` (Task 1 PR #150 is approved `0/0` with green CI and touches only disjoint Rust/`win-helper.ps1`/`injector.ts`/`focus.ts` files; do NOT touch those files in Task 2). Exact Task 1 Rust IPC contract to wire against:
- `invoke("stop_test_typing")` (no arguments, settings-only) cancels any queued or in-flight `test_send_keys` call.
- `load_settings` JSON root object optionally contains `"plaintextKeyRemaining": true` and `"migrationError": "<fixed safe message>"` when a legacy plain-text key could not be migrated or removed from `settings.json`.

Add Node regression tests that fail without each fix (CORE-9). Prefer appending whole new tests so `node scripts/test-changes.mjs` stays clean with zero weakenings; if any existing assertion must change, record one plain-English reason line per file (<= 300 chars) in `docs/weakenings/build-012-desktop-ui-fixes.md` (`node scripts/test-changes.mjs` must exit 0).

## 1. Settings key-tester cancellation (`src/desktop/onboarding.ts`, `src/desktop/settings.ts`) (INV-4)

- Wire the Cancel button in the Settings 60-second key tester (`src/desktop/onboarding.ts` / `src/desktop/settings.ts`) to invoke Rust's `stop_test_typing` command immediately when Cancel is pressed so in-flight native `test_send_keys` stops mid-sequence instead of only cancelling countdown waits.
- Ensure a cancelled test run does not show a false "passed" or stale completion message when `test_send_keys` returns `STOPPED <n>`.
- Add regression tests in `src/desktop/onboarding.test.ts` verifying Cancel invokes `stop_test_typing` during an active `test_send_keys` call and leaves the tester cancelled cleanly.

## 2. `profileEdits` allowlist sanitization (`src/desktop/host.ts`) (INV-5)

- In `src/desktop/host.ts` (`settingsFrom` and `saveSettings`), allowlist-sanitize every `profileEdits` entry (keeping only known editable `PROFILE_FIELDS` via `sanitizeProfile` or an edit-safe allowlist helper, never copying arbitrary keys like `OPENAI_API_KEY`, `DEEPGRAM_API_KEY`, or prototype-polluting keys; preserve valid partial edits without dropping fields needed for shipped or custom profiles).
- Add tests in `src/desktop/host.test.ts` verifying a synthetic API key (e.g. a made-up placeholder under `OPENAI_API_KEY` / `DEEPGRAM_API_KEY`) placed inside `profileEdits` is stripped both by `settingsFrom` and before `saveSettings` writes JSON.

## 3. Failed legacy key migration Live blocking & Settings warning (`src/desktop/host.ts`, `src/desktop/pill.ts`, `src/desktop/settings.ts`) (INV-5)

- Read the optional `plaintextKeyRemaining` / `migrationError` flags emitted by Rust `load_settings` (from Task 1) in `src/desktop/host.ts` (`settingsFrom` / `readSettings`), without ever persisting them back in `saveSettings`.
- When `plaintextKeyRemaining === true`:
  - `readSettings` returns a non-empty fixed `block` note (so `src/desktop/pill.ts` sets `engine.setConfigBlock(...)` and refuses Live mode until a subsequent reload confirms `plaintextKeyRemaining` is gone).
  - `src/desktop/settings.ts` displays a clear plain-English warning in Settings (never quoting any key or file contents) telling the user that an older plain-text key is still in `settings.json` and Live mode stays paused until fixed and reloaded.
- Add tests in `src/desktop/host.test.ts` (and `src/desktop/settings-state.test.ts` or `src/desktop/reload.test.ts`) proving failed migration blocks Live mode on startup and on `settings-changed` reload, and unblocks once a reread no longer reports `plaintextKeyRemaining`.

## 4. Patient window title guard (`src/desktop/custom-profiles.ts`, `src/desktop/save-form.ts`) (INV-3)

- Add a shared validator `looksLikePatientWindowTitle(title: string): boolean` (and clear plain-English error constant, e.g. telling the user to enter a generic fragment like `"Perio Exam"` instead of a patient's name) in `src/desktop/custom-profiles.ts`.
- Reject recognizable patient-specific window titles in `window_match` on:
  - Save (`src/desktop/save-form.ts`),
  - Import (`importProfileJson` in `src/desktop/custom-profiles.ts`), and
  - Export (`exportProfileJson` in `src/desktop/custom-profiles.ts`, refusing to export a profile whose `window_match` looks like a patient title, with clean UI error handling in `src/desktop/settings.ts` if `exportProfileJson` returns an error or throws; check callers of `exportProfileJson` carefully!).
- Catch patterns such as `"New Perio Exam for - Jane Doe (12345)"`, `"Chart for - John Smith"`, `"Perio Exam - Smith, Jane (P-4821)"`, titles containing `" for - "` or `" for: "` followed by a name, or parenthesized patient IDs (`(12345)`, `(P-123)`, `(#456)`) alongside a title/name, while STILL allowing clean generic fragments like `"Perio Exam"`, `"Patterson Eaglesoft"`, `"Open Dental"`, `"Dentrix - Perio Chart"`, `"Curve Hero (Perio)"`, `"tab32"`. Never quote the rejected patient title in the error message (INV-3)!
- Add comprehensive regression tests in `src/desktop/custom-profiles.test.ts` and `src/desktop/save-form.test.ts` covering both rejected patient titles (and asserting the error message does NOT contain the patient name/ID) and allowed generic dental software titles.

## 5. Inherited verification reset on load when target changes (`src/desktop/host.ts`) (INV-6)

- In `src/desktop/host.ts` (`mergeVerified` / `withEdit`), when loading saved `profileEdits` onto a base profile (shipped or custom), if the merged `window_match` or `program_match` differs from the base profile's value (`!sameValue(base.window_match, merged.window_match)` or `!sameValue(base.program_match, merged.program_match)`), clear ALL inherited `verified` flags from the base profile (setting every `VERIFIABLE_KEYS` flag to `false` unless explicitly set in `edit.verified`), so verification from one dental program can NEVER carry over to a different target before Settings re-saves.
- Add tests in `src/desktop/host.test.ts` proving that changing `window_match` or `program_match` in `profileEdits` clears all inherited base `verified` flags on load (while still honoring flags explicitly verified in `edit.verified`, and preserving base flags when target did NOT change).

## 6. Immediate stop on `settings-changed` / BAA revocation (`src/desktop/pill.ts`, `src/desktop/reload.ts`) (INV-7)

- In `src/desktop/pill.ts` (and helper in `src/desktop/reload.ts` so it is cleanly unit-testable in Node without DOM/Tauri globals!), when `settings-changed` arrives:
  - IMMEDIATELY stop active mic capture (`mic.stop()`), stop/pause the engine (e.g. `engine.handle({ type: "stop" })` or equivalent stop call), AND set a temporary reload-blocking note (`engine.setConfigBlock(...)`, e.g. `"Paused: reloading settings..."`) BEFORE awaiting `readSettings()` / `readKeys()`.
  - Keep that block active if a newer reload is still in flight, and clear/replace it with `read.block` only once the latest reload completes (or with `SETTINGS_UNREAD_NOTE` on error).
- Add regression tests in `src/desktop/reload.test.ts` (or `src/desktop/host.test.ts`) proving that when `settings-changed` fires while `readKeys` / `loadSettings` is held pending (simulating BAA revocation), mic capture stops immediately, the engine stops immediately, and Live cannot be started during the pending reload window.

## 7. Slice 011 R3 non-blocking nit (`public/app.js`, `src/desktop/mic-sync.test.ts` / `src/page-modules.test.ts`)

- In `public/app.js` (`openChosenMic`): handle the rapid Stop-then-Start race while `createMicSwitch.recover` is awaiting `open(chosen)` so `micStarted` never stays `true` when `mics.current()` is `null` (check `if (micStarted && mics.current() && !restart) return;` in `openChosenMic`, and/or clear `micStarted` when `mics.open` resolves with no active mic). Add a test proving the recovered/cleared state lets the next Start open a mic cleanly.

## Verification required before reporting done

1. Run `node --test` on every changed test file and `pnpm test` (using test slot via `node scripts/slot.mjs`).
2. Run `docs/verify.md` practice mode check (start with `PORT=4318`, verify phrases, stop server by PID only, never `pkill`).
3. Run `pnpm run check:version`, `pnpm run build:desktop`, `pnpm exec prettier --check .`, `node scripts/test-changes.mjs`, and `node scripts/merge-pr.mjs --check --fast`.
4. Stamp the product commit message with `Verified: ran, tests, checks` (and follow `docs/agents/builder.md` for `slice.mjs task start 2` / `task done 2` and plan log handoff note).
