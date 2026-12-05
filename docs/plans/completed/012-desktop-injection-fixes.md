---
id: 12
status: done
depends_on: [2, 3, 4, 5, 6, 7, 8, 9, 11]
builder: "claude/claude-opus-5-5"
reviewer: "antigravity/gemini-4-neon"
tests: [src/injector.test.ts, src/desktop/host.test.ts, src/desktop/custom-profiles.test.ts, src/desktop/save-form.test.ts, src/desktop/onboarding.test.ts, src/desktop/reload.test.ts, src/desktop/mic-sync.test.ts, src/page-modules.test.ts]
code: [src/injector.ts, src/win-helper.ps1, src/focus.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs, src-tauri/src/secrets.rs, src/desktop/host.ts, src/desktop/pill.ts, src/desktop/settings.ts, src/desktop/onboarding.ts, src/desktop/custom-profiles.ts, src/desktop/save-form.ts, src/desktop/reload.ts, src/desktop/mic-sync.ts, public/app.js]
log: docs/plans/logs/012-desktop-injection-fixes.md
invariants: [INV-1, INV-3, INV-4, INV-5, INV-6, INV-7]
risk: high
undo: revert the Slice 012 Task 1 and Task 2 merge commits
owns: [src/injector.ts, src/win-helper.ps1, src/focus.ts, src-tauri/src/, src/desktop/, public/app.js]
proof: Run cargo fmt --check and cargo test --locked in src-tauri/, pnpm test, pnpm run check:version, pnpm run build:desktop, docs/verify.md practice check, and node scripts/merge-pr.mjs --check with blind Gemini 4 Neon High approval on both Task 1 (012-1) and Task 2 (012-2).
matched_plan: yes
---

# 012: Desktop, Rust, and injection sweep fixes

## Goal

Fix all Area B security and spec-compliance sweep findings across Windows/macOS key injection, the Tauri Rust backend, credential migration/stripping, and the Desktop UI so `INV-1` and `INV-3` through `INV-7` hold end-to-end with regression tests.

## Done when

- [x] Task 1 (`012-1`, `build/012-rust-injection-fixes`): `src/injector.ts` and `src/win-helper.ps1` enforce upfront all-or-nothing key/target validation, `GetGUIThreadInfo` + `GetParent` + `!IsIconic` exam focus check, dual-handle (outer + exam `HWND`) re-check, held-modifier check, mid-phrase `stop()`, and fixed non-PHI error strings (`ERR invalid_key`, `ERR send_failed`), verified by `src/injector.test.ts` and `-SelfTest`.
- [x] Task 1 (`012-1`, `build/012-rust-injection-fixes`): `src-tauri/src/keys.rs` fixes the macOS `CfRef` null-pointer crash (`if ptr.is_null()`), enforces mid-phrase same-exam window checks (`AXFocusedWindow` `CFEqual` on macOS, outer + matched exam `HWND` on Windows), serializes `send_keys` and `test_send_keys` with an exclusive active-typing lock (`ERR typing_busy`), adds `stop_test_typing` cancellation, rejects ASCII control chars in `win::virtual_key`, checks Stop before focus/permission checks, and clamps `delay_ms` with no trailing sleep after the final key, all proved by `cargo test --locked`.
- [x] Task 1 (`012-1`, `build/012-rust-injection-fixes`): `src-tauri/src/lib.rs` and `src-tauri/src/secrets.rs` enforce strict `window.label()` IPC scoping across every command, recursively strip `KEY_NAMES` from all nested JSON objects and arrays, and surface failed legacy key migration (`plaintextKeyRemaining: true` and fixed `migrationError`) without losing or quoting keys, proved by `cargo test --locked` and blind Gemini 4 Neon High approval (`012-1`, PR #150 merged).
- [x] Task 2 (`012-2`, `build/012-desktop-ui-fixes`): `src/desktop/` wires `stop_test_typing` to Settings key-tester Cancel, allowlist-sanitizes `profileEdits` in `settingsFrom`/`saveSettings`, blocks Live mode (and warns in Settings) when `plaintextKeyRemaining` is true until reread clears it, rejects recognizable patient-specific window titles on Save/Import/Export, resets inherited base `verified` flags on load when `window_match` or `program_match` changes, immediately stops mic capture/engine and sets a reload `configBlock` on `settings-changed` before awaiting reload, and closes the `public/app.js` `openChosenMic` `mics.current()` nit from Slice 011 R3, proved by Node tests and blind Gemini 4 Neon High approval (`012-2`, PR #156 merged).
- [x] `cargo fmt --check`, `cargo test --locked`, `pnpm test`, `pnpm run check:version`, `pnpm run build:desktop`, `docs/verify.md` practice check, and `node scripts/merge-pr.mjs --check` all pass.

## Not in this slice

- Complete `docs/invariants.md` coverage, updated `README.md`, `docs/office-setup.md`, and `.github/workflows/release.yml` action SHA pinning (Slice 013).
- On-site Eaglesoft verification and first live patient chart after HIPAA BAA (Slices 014 and 015, blocked on Stephen).

## Tasks

1. **Rust backend, Windows/macOS injection, and `win-helper.ps1`/`injector.ts` sweep fixes (`build/012-rust-injection-fixes`)**: Implement all section 1, 2, and 3 fixes per `docs/plans/logs/012-desktop-injection-fixes/head-t1-brief.md` with Rust (`cargo test --locked`, `cargo fmt --check`) and Node (`src/injector.test.ts`) regression tests (CORE-9), weakening reasons in `docs/weakenings/build-012-rust-injection-fixes.md` if needed, `pnpm test`, `pnpm run check:version`, `pnpm run build:desktop`, `node scripts/merge-pr.mjs --check --fast`, and commit stamp `Verified: tests, checks`.
2. **Desktop UI guards, test cancellation, migration blocking, and `openChosenMic` nit (`build/012-desktop-ui-fixes`)**: After Task 1 merges to `origin/main`, implement all section 4 and cross-layer desktop UI items per `docs/plans/logs/012-desktop-injection-fixes/head-t2-brief.md` with Node regression tests (CORE-9), weakening reasons in `docs/weakenings/build-012-desktop-ui-fixes.md` if needed, `docs/verify.md` practice check, `pnpm test`, `pnpm run check:version`, `pnpm run build:desktop`, `node scripts/merge-pr.mjs --check --fast`, and commit stamp `Verified: ran, tests, checks`.

## Decision log

- Split Area B sweep remediation cleanly into two sequential tasks (`012-1` Rust/injection backend, `012-2` Desktop TS UI + `public/app.js`) so each PR stays small, Task 2 builds directly on Task 1's merged `stop_test_typing` command and `plaintextKeyRemaining`/`migrationError` payload without conflicts, and each task has its own 4-round review budget (`012-1`, `012-2`).
- Carry forward the Slice 010 Decision log ruling on Windows `SendInput`: Windows requires `SendInput` for reliable Win32/MDI/.NET/browser dental software typing (`PostMessage` does not update modifier state and is ignored by many controls); PerioKey mitigates OS focus races by checking foreground window, matched exam/focused ancestor `HWND`, executable name, held physical modifiers, and Stop signal before every key.
- Surface failed legacy key migration on `load_settings` via optional root JSON fields `plaintextKeyRemaining: true` and fixed non-PHI `migrationError` (never written back to disk by `save_settings` and never quoting keys or file contents), preserving backwards compatibility with `load_settings` returning a JSON string.
- 2026-12-04 (builder 012-1): One shared Rust driver, `send_plan`, runs every native send in this order: check every key, read Stop, take the typing lock, then check permission and focus. Windows and macOS share it, so the order and the lock are tested on every OS with fakes.
- 2026-12-04 (builder 012-1): `test_send_keys` keeps its old arguments. Each test run gets its own number inside Rust; `stop_test_typing()` takes no arguments and stops the newest run. A Cancel sent before a run starts never stops it. A Cancel pressed while the call is still on its way, before the run number is given, is missed; Task 2 should send Cancel only while a test is running.
- 2026-12-04 (builder 012-1): The typing lock refuses a second send with `ERR typing_busy` instead of waiting, so Live keys and test keys never mix and nothing queues up to type later. `focus.ts` shows it as "another typing run was still going".
- 2026-12-04 (builder 012-1): Windows `virtual_key` runs the shared `valid_key_shape` check first (control characters 0x00 to 0x1f and 0x7f, unknown or repeated modifiers, unknown multi-character keys), so the check is tested on macOS too. Repeated modifiers (`ctrl`, `ctrl`) are refused in Rust Windows, `injector.ts`, and `win-helper.ps1`.
- 2026-12-04 (builder 012-1): `move_old_keys` now also finds a key nested anywhere (after `env` and the top level), so the recursive strip never drops a key that was not first saved in the credential store.
- 2026-12-04 (builder 012-1): `show_settings` and `hide_pill` are pill-only over IPC; the tray now calls a plain Rust `open_settings` function, so it is unaffected. `load_settings` also drops any `plaintextKeyRemaining`/`migrationError` found in the file, so a hand-edited flag can never block Live mode.
- 2026-12-04 (builder 012-1): `win-helper.ps1` reads stdin on a background C# thread (`PkIn`). Each line keeps the count of `S` lines read before it, so only a Stop sent after a phrase stops it. While keys type, the helper still watches the hotkey and prints H/HR, so PerioKey can send S. The PowerShell send step still waits after the final key (only the Rust path drops that wait); the delay is capped at 1000 ms in both.
- 2026-12-04 (builder 012-1 R1): `keys::queue_test_send` takes the key test's run number, then hands the typing to `spawn_blocking`, so a Cancel that lands while the test waits for a worker thread stops it before key 0. A Cancel that reaches Rust before the `test_send_keys` call itself is still missed (unchanged from above).
- 2026-12-04 (builder 012-1 R1): `win-helper.ps1` `RunKeys` takes a `pause` that runs before each key after the first, ahead of that key's Stop, focus, and modifier checks, so focus is still checked right before the key. `WaitBetweenKeys` cuts the wait into 10 ms slices that watch the hotkey and Stop. The PowerShell path now also skips the wait after the final key.
- 2026-12-04 (builder 012-1 R1): Lone UTF-16 surrogates are refused in keys and in both matches (`\p{Cs}`); paired surrogates (emoji) in a match stay allowed.
- Task 2 (builder): plain-text-key block reuses `setConfigBlock` (pausing Practice and Live cleanly on one block path).
- Task 2 (builder): `settings-changed` stops the mic and sets a `Paused: reloading settings` block immediately; `createSettingsReload` drops stale reads/errors while a newer reload runs.
- Task 2 (builder): `stop_test_typing` fires only while native `test_send_keys` is in flight; a cancelled run never marks passed, even on `OK`.
- Task 2 (builder): patient-title guard also covers Mark verified (`withVerifiedFlag`); `exportProfileJson` throws `PATIENT_TITLE_ERROR`; chart-ID match requires `#`, letter-dash prefix, or 3+ digits so `SoftDent (v16)` stays allowed.
- Task 2 (builder): Settings migration warning mounts in TS under `#micHint` (no HTML edit) and hides after a successful Save; `shouldOpenMic` lives in `mic-sync.ts` and is served to `public/app.js`.

## Review

Task 1 (`012-1`, PR #150):
Round 1 (2026-12-04): reviewed a85955c, changes needed, 4 important (Astra receipt 012-1-8a363cda.json, LEVEL: deep, SECURITY: open, src/injector.test.ts weakening allowed) and 0 important, 2 nit (Neon High approve, LEVEL: deep, SECURITY: clear, src/injector.test.ts weakening allowed).
Round 2 (2026-12-04): reviewed b518820, approve, 0 important, 0 nit (Neon High only per Stephen's Neon-only review policy, LEVEL: deep, SECURITY: clear, src/injector.test.ts weakening allowed, R1.1-R1.5 fixed; all 3 GitHub CI jobs including Windows Rust + -SelfTest green; ready to merge once Stephen merges PR #153).

Task 2 (`012-2`, PR #156):
Round 1 (2026-12-04): reviewed 9583b44, approve, 0 important, 1 nit (Neon High only, LEVEL: standard, SECURITY: clear, all 7 weakenings allowed; all 3 GitHub CI jobs green; merged at f6a3d5e).
Review: approved by antigravity/gemini-4-neon on 2026-12-04
