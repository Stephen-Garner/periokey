# Task 1 Brief: Rust Backend, Windows/macOS Injection, and `win-helper.ps1`/`injector.ts` Sweep Fixes (`build/012-rust-injection-fixes`)

Build Task 1 on `build/012-rust-injection-fixes` branched from `origin/main`. Add Rust and Node regression tests that fail without each fix (CORE-9). If any existing test file is modified beyond appending whole new tests, record one plain-English reason line per file (<= 300 chars) in `docs/weakenings/build-012-rust-injection-fixes.md` (`node scripts/test-changes.mjs` must exit 0). Do NOT edit `src/desktop/` or `public/app.js` in Task 1 (those belong to Task 2).

## 1. `src/injector.ts`, `src/win-helper.ps1`, and `src/focus.ts` (INV-1, INV-3, INV-4)

- **All-or-nothing key validation & stdin framing safety (INV-1)**:
  - `src/injector.ts` (`toSendKeys` and `windowsInjectorFromProcess`): validate EVERY `Keystroke` upfront before writing anything to stdin. Allow ONLY `"ctrl"`, `"alt"`, `"shift"` modifiers (reject unknown modifiers); allow ONLY keys in `SENDKEYS_NAMED` or a single non-control printable character (reject empty strings, unknown multi-char keys like `"f13"`, `"{TAB}"`, `"ab"`, and control chars `\t`, `\r`, `\n`, `\x00-\x1f`, `\x7f`). Reject control chars/tabs/newlines in `targetWindow` and `targetProgram` too.
  - `src/win-helper.ps1`: validate ALL key tokens in a batch upfront before sending key 0; refuse empty or invalid SendKeys tokens with fixed error `ERR invalid_key` and zero keys sent.
  - Test all 10 SendKeys special chars (`+ ^ % ~ ( ) { } [ ]`) and `[valid, invalid]` all-or-nothing rejection (zero stdin written / zero keys sent) in `src/injector.test.ts` and `-SelfTest`.
- **MDI focus check, whitespace `window_match`, same-exam handle check, held-modifier check, and mid-phrase Stop (INV-4)**:
  - `src/win-helper.ps1` (`PkWin.WindowMatches` / `RunKeys`):
    - Reject `string.IsNullOrWhiteSpace(needle)` and trim `needle`.
    - Replace `EnumChildWindows` with `GetGUIThreadInfo` (`hwndFocus`) + `GetParent` ancestor walk + `!IsIconic(hwnd)` (matching `src-tauri/src/keys.rs`) so a background or minimized Perio Exam MDI child behind Patient Ledger NEVER authorizes typing.
    - Capture BOTH the outer foreground `HWND` and the matched exam/ancestor `HWND` before key 0, and verify both still match before every key so switching between two matching exams inside the same outer window stops with `LOST_FOCUS <sent>`.
    - Check `GetAsyncKeyState` for held physical modifiers (`Ctrl`, `Alt`, `Shift`, `Win`) before each key in `RunKeys`, stopping with `MODIFIER_HELD <sent>`.
    - Implement mid-phrase Stop cancellation: implement `stop()` on `windowsInjectorFromProcess` (`src/injector.ts`) sending a stop command (`S`), and poll a shared volatile/atomic stop flag (populated by a background stdin reader thread in `win-helper.ps1`) + hotkey press/release check between keys in `RunKeys`, returning `STOPPED <sent>`. Ensure stale stops do not break subsequent phrases (e.g., reset stop flag on new `K` command or use a monotonic token).
    - Add `-SelfTest` coverage for `PkWin.WindowMatches` (including whitespace-only `needle`), batch validation, held-modifier, and Stop checks, plus Node unit tests in `src/injector.test.ts` verifying `stop()` sends `S` and interrupts mid-phrase cleanly.
- **No raw `.NET` exception text (INV-3)**:
  - `src/win-helper.ps1`: return fixed error strings (`ERR send_failed`, `ERR invalid_key`) instead of `$_.Exception.GetBaseException().Message`.
- **Helper error allowlist (`src/focus.ts`)**:
  - Add a fixed safe entry in `KNOWN_HELPER_ERRORS` if needed for the new `ERR typing_busy` (or `ERR another typing session is already running`) reply from Rust so `typeReplyLog` / `typeReplyProblem` report a clean fixed message without falling back to generic `HELPER_ERROR`, and cover it in tests.

## 2. `src-tauri/src/keys.rs` critical safety fixes (Windows and macOS)

- **CRITICAL macOS null-pointer crash fix**:
  - Replace `(!ptr.is_null()).then_some(Self(ptr))` at `src-tauri/src/keys.rs:1053` with `if ptr.is_null() { None } else { Some(Self(ptr)) }` (because `then_some` eagerly constructs `Self(ptr)` and drops it, calling `CFRelease(NULL)`). Add a unit test verifying the null-pointer path returns `None` without calling release.
- **Mid-phrase chart-switch guard (INV-4)**:
  - macOS: retain the initial focused `AXFocusedWindow` (`CfRef`) alongside `pid` before key 0, and verify `CFEqual(current_window.0, target_window.0) != 0` before every key so switching between two matching patient exam windows in the same process halts with `LOST_FOCUS <sent>`. Add a pure/testable unit test for two distinct matching exam windows in the same process.
  - Windows: retain BOTH the outer foreground `HWND` AND the matched exam/ancestor `HWND` (from `GetGUIThreadInfo` + `GetParent`) before key 0, and verify both still match before every key. Add a pure/testable unit test for two distinct matching exam child windows inside the same outer window.
- **Single active native sender + tester cancellation (INV-4)**:
  - Serialize native `send_keys` and `test_send_keys` with an exclusive active-typing lock/guard (using `try_lock` or `AtomicBool` RAII guard so a panic always releases it) so Live typing and Settings key testing can NEVER interleave keystrokes into a chart; if another send is already in progress, refuse cleanly with `ERR typing_busy` (zero keys sent).
  - Give `test_send_keys` its own atomic stop counter / token (`TEST_STOPPED_UP_TO` or generation counter + `stop_test_typing()` function in `keys.rs`, exposed via `stop_test_typing` command in `lib.rs` restricted to `"settings"`), so Settings Cancel interrupts in-flight native test typing immediately without racing with Live `STOPPED_UP_TO`. Note: keep `test_send_keys` backwards-compatible if `token` is optional or generated internally (e.g., auto-incrementing `TEST_RUN` generation so `stop_test_typing()` cancels the active/latest test run even if the caller passes no token, or accepts optional `up_to`). Design this cleanly so existing callers still work AND Task 2's Settings Cancel button can simply invoke `stop_test_typing`.
  - Add Rust unit tests proving overlap refusal (`ERR typing_busy`), lock release after completion/panic, and `stop_test_typing` mid-phrase cancellation against a fake receiver.
- **Windows `win::virtual_key` control-char rejection + cross-OS key-plan tests (INV-1, CORE-9)**:
  - Reject ASCII control characters (`ch <= 0x1f || ch == 0x7f`) in `win::virtual_key` before `VkKeyScanW`.
  - Add pure cross-OS testable key-plan validation tests + `win::tests` covering valid/invalid keys, unknown modifiers, ASCII control chars (`\x00`, `\t`, `\r`, `\n`, `\x1f`, `\x7f`), and `[valid, invalid]` all-or-nothing refusal before any focus check or `SendInput` call.
- **Stop-vs-focus ordering race & `delay_ms` clamping**:
  - In both `win::send_checked` and `mac::send_checked` (and any shared helper), check `if stopped() { return "STOPPED 0".into(); }` immediately after key validation, BEFORE focus/permission/Accessibility checks, and test this ordering.
  - Clamp `delay_ms.min(1000)` in Rust and skip sleeping after the final key (`if idx + 1 < total`), with a unit test proving clamped delay and zero trailing sleep.

## 3. `src-tauri/src/lib.rs` and `src-tauri/src/secrets.rs` IPC scoping, recursive secret stripping, and failed migration surfacing (INV-4, INV-5)

- **Strict Tauri IPC `window.label()` scoping**:
  - Enforce `secrets::allow(window.label(), "pill")` on `send_keys`, `stop_typing`, `focus_check`, `set_hotkey`, and `read_api_keys` (and check callers of `show_settings` and `hide_pill` before restricting them, since Pill calls both over IPC while tray calls them internally in Rust; definitely enforce the exact required list:
    - `"pill"` only: `send_keys`, `stop_typing`, `focus_check`, `set_hotkey`, `read_api_keys`
    - `"settings"` only: `save_settings`, `test_send_keys`, `stop_test_typing`, `set_api_key`, `clear_api_keys`
    - `"settings" | "pill"` only (`may_detect_foreground` / `allow_known_window`): `load_settings`, `api_key_status`, `detect_foreground`).
  - Register `stop_test_typing` in `tauri::generate_handler![...]`.
  - Add unit tests in `src-tauri/src/lib.rs` testing command-level authorization helpers for `"pill"`, `"settings"`, and unknown labels BEFORE any OS side effect (e.g., verify a wrong window label never invokes key sending, hotkey registration, credential access, or file writes).
- **Recursive secret stripping (INV-5)**:
  - In `src-tauri/src/secrets.rs::strip`, recursively walk ALL nested JSON `Value::Object` and `Value::Array` nodes (including `profileEdits`, `customProfiles`, and any nested structure) and remove every key matching `names` (`KEY_NAMES`: `OPENAI_API_KEY`, `DEEPGRAM_API_KEY`).
  - Add Rust unit tests verifying synthetic API keys placed inside top-level, `env`, `profileEdits`, `customProfiles`, and nested arrays/objects are all stripped and `found == true` is reported.
- **Failed legacy key migration error surfacing (INV-5)**:
  - In `src-tauri/src/lib.rs` (`load_settings_at` / `save_settings_at`):
    - When `load_settings_at` finds any legacy key (`found == true`), attempt `secrets::move_old_keys(&raw, store)` and then `write_settings(path, &cleaned)`.
    - If EITHER `move_old_keys` fails OR `write_settings` fails (for example read-only settings directory or broken OS credential store), preserve the recoverable file on disk untouched AND inject `"plaintextKeyRemaining": true` and `"migrationError": "Could not finish moving an older API key out of settings.json. Fix permissions or credential storage, then reload Settings before using Live mode."` into the returned JSON object (fixed safe text, never quoting any key value or file text).
    - Also ensure `save_settings_at` strips runtime-only `plaintextKeyRemaining` and `migrationError` fields (alongside `KEY_NAMES`) so they are never persisted to `settings.json`!
    - Note: check existing `load_settings_at` tests in `src-tauri/src/lib.rs` (such as the `Broken` store test around line 492): update expectations if needed and explain in `docs/plans/logs/012-desktop-injection-fixes.md`, plus add dedicated Rust tests for (a) `move_old_keys` failure setting `plaintextKeyRemaining: true` + `migrationError` while preserving disk file, (b) `write_settings` failure (read-only folder) setting `plaintextKeyRemaining: true` + `migrationError` while preserving migrated store key, and (c) subsequent successful reload clearing both flags.

## Verification required before reporting done

1. Run `cargo fmt --check` and `cargo test --locked` inside `src-tauri/` (0 warnings, all tests pass).
2. Run `node --test src/injector.test.ts` and `pnpm test` (take test slot via `node scripts/slot.mjs`).
3. Run `pnpm run check:version`, `pnpm run build:desktop`, `pnpm exec prettier --check .`, `node scripts/test-changes.mjs`, and `node scripts/merge-pr.mjs --check --fast`.
4. Stamp the product commit message with `Verified: tests, checks` (and follow `docs/agents/builder.md` for `slice.mjs task start 1` / `task done 1` and plan log handoff note).
