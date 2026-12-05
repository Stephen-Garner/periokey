# Task 2 Sweep Findings: Desktop, Rust Backend, and Injection Remediation (`build/010-desktop-injection-fixes`)

Fix every item below on `build/010-desktop-injection-fixes` (branched from `origin/main` after Task 1 merges), adding Rust and Node regression tests that fail without each fix (CORE-9). If any existing test expectation is intentionally updated, record one plain-English reason line per modified test file in `docs/weakenings/build-010-desktop-injection-fixes.md` (`node scripts/test-changes.mjs` lists owed lines).

## 1. `src/injector.ts` and `src/win-helper.ps1` INV-1, INV-3, INV-4 hardening
- **All-or-nothing key validation & stdin framing safety (INV-1)**:
  - `src/injector.ts` (`toSendKeys`): strictly validate every `Keystroke` upfront before writing anything to stdin. Allow ONLY `ctrl`, `alt`, `shift` modifiers (reject unknown modifiers); allow ONLY keys in `SENDKEYS_NAMED` or a single non-control printable character (reject empty strings, unknown multi-char keys like `"f13"`, `"{TAB}"`, `"ab"`, and control chars `\t`, `\r`, `\n`, `\x00-\x1f`, `\x7f`). Reject control chars/tabs/newlines in `targetWindow` and `targetProgram` too.
  - `src/win-helper.ps1`: validate ALL key tokens in a batch upfront before sending key 0; refuse empty or invalid SendKeys tokens with a fixed error (`ERR invalid_key`) and zero keys sent.
  - Test all 10 SendKeys special chars (`+ ^ % ~ ( ) { } [ ]`) and `[valid, invalid]` all-or-nothing rejection in `src/injector.test.ts` and `-SelfTest`.
- **MDI focus check, whitespace `window_match`, same-exam handle check, held-modifier check, and mid-phrase Stop (INV-4)**:
  - `src/win-helper.ps1` (`PkWin.WindowMatches` / `RunKeys`):
    - Reject `string.IsNullOrWhiteSpace(needle)` and trim `needle`.
    - Replace `EnumChildWindows` with `GetGUIThreadInfo` (`hwndFocus`) + `GetParent` ancestor walk + `!IsIconic(hwnd)` (matching `src-tauri/src/keys.rs`) so a background or minimized Perio Exam MDI child behind Patient Ledger NEVER authorizes typing!
    - Capture BOTH the outer foreground `HWND` and the matched exam/ancestor `HWND` before key 0, and verify both still match before every key so switching between two exams inside the same outer window stops with `LOST_FOCUS <sent>`.
    - Check `GetAsyncKeyState` for held physical modifiers (`Ctrl`, `Alt`, `Shift`, `Win`) before each key in `RunKeys`, stopping with `MODIFIER_HELD <sent>`.
    - Implement mid-phrase Stop cancellation: implement `stop()` on `windowsInjectorFromProcess` (`src/injector.ts`) sending a stop command (`S`), and poll a shared volatile/atomic stop flag (populated by a background stdin reader thread in `win-helper.ps1`) + hotkey press/release check between keys in `RunKeys`, returning `STOPPED <sent>`.
    - Add `-SelfTest` coverage for `PkWin.WindowMatches` (including whitespace-only `needle`), batch validation, held-modifier, and Stop checks, plus Node unit tests in `src/injector.test.ts` verifying `stop()` interrupts after key 1.
- **No raw `.NET` exception text (INV-3)**:
  - `src/win-helper.ps1`: return fixed error strings (`ERR send_failed`, `ERR invalid_key`) instead of `$_.Exception.GetBaseException().Message`.

## 2. `src-tauri/src/keys.rs` critical safety fixes (Windows and macOS)
- **CRITICAL macOS null-pointer crash fix**:
  - Replace `(!ptr.is_null()).then_some(Self(ptr))` at `src-tauri/src/keys.rs:1053` with `if ptr.is_null() { None } else { Some(Self(ptr)) }` (since `then_some` eagerly constructs `Self(ptr)` and drops it, calling `CFRelease(NULL)`!). Add a unit test verifying the null pointer path returns `None` without invoking release.
- **Mid-phrase chart-switch guard (INV-4)**:
  - macOS: retain the initial focused `AXFocusedWindow` (`CfRef`) alongside `pid` before key 0, and verify `CFEqual(current_window.0, target_window.0) != 0` before every key (so switching between two matching patient exam windows in the same process halts with `LOST_FOCUS <sent>`). Add a pure/testable unit test for two distinct matching exam windows in the same process.
  - Windows: retain BOTH the outer foreground `HWND` AND the matched exam/ancestor `HWND` (from `GetGUIThreadInfo` + `GetParent`) before key 0, and verify both still match before every key. Add a unit test for two distinct matching exam child windows inside the same outer window.
- **Single active native sender + tester cancellation (INV-4)**:
  - Serialize native `send_keys` and `test_send_keys` with an exclusive active-typing lock/guard so Live typing and Settings key testing can NEVER interleave keystrokes into a chart (refuse cleanly with `ERR typing_busy` or cancel if another send is in progress).
  - Give `test_send_keys` its own atomic stop counter (`TEST_STOPPED_UP_TO` / `stop_test_typing` command, settings-only), and wire the Cancel button in `src/desktop/onboarding.ts` to invoke `stop_test_typing` so cancelling interrupts in-flight native test typing immediately! Test overlap prevention and test cancellation against a fake receiver in Rust + Node tests.
- **Windows `win::virtual_key` control-char rejection + `win::tests` (INV-1, CORE-9)**:
  - Reject ASCII control characters (`ch <= 0x1f || ch == 0x7f`) in `win::virtual_key` before `VkKeyScanW`.
  - Add pure cross-OS testable key-plan validation tests + `win::tests` covering valid/invalid keys, unknown modifiers, control chars, and `[valid, invalid]` all-or-nothing refusal before any focus check or `SendInput` call.
- **Stop-vs-focus ordering race & `delay_ms` clamping**:
  - In both `win::send_checked` and `mac::send_checked`, check `if stopped() { return "STOPPED 0".into(); }` immediately after key validation, BEFORE focus/permission checks.
  - Clamp `delay_ms.min(1000)` in Rust and skip sleeping after the final key (`if idx + 1 < total`).

## 3. `src-tauri/src/lib.rs` and `src-tauri/src/secrets.rs` IPC scoping, recursive secret stripping, and failed migration blocking (INV-4, INV-5)
- **Strict Tauri IPC `window.label()` scoping**:
  - Enforce `secrets::allow(window.label(), "pill")` on `send_keys`, `stop_typing`, `focus_check`, `set_hotkey`, and `read_api_keys`.
  - Enforce `secrets::allow(window.label(), "settings")` on `save_settings`, `test_send_keys`, `stop_test_typing`, `set_api_key`, and `clear_api_keys`.
  - Enforce `may_detect_foreground(window.label())` (`"settings" | "pill"`) on `load_settings`, `api_key_status`, and `detect_foreground`.
  - Add unit tests in `src-tauri/src/lib.rs` testing command-level authorization for both `"pill"` and `"settings"` (and rejecting unknown labels) before any OS side effect.
- **Recursive secret stripping + `profileEdits` sanitization (INV-5)**:
  - In `src-tauri/src/secrets.rs::strip`, recursively strip `KEY_NAMES` (`DEEPGRAM_API_KEY`, `OPENAI_API_KEY`) from all nested JSON objects and arrays (including `profileEdits` and `customProfiles`).
  - In `src/desktop/host.ts` (`settingsFrom`, `saveSettings`), allowlist-sanitize every `profileEdits` entry (keeping only valid profile edit fields, never arbitrary keys).
  - Add Rust and Node tests verifying a synthetic API key placed inside `profileEdits` is stripped both on disk and in the value returned to Settings.
- **Failed legacy key migration error surfacing (INV-5)**:
  - In `src-tauri/src/lib.rs` (`load_settings` / legacy key migration): if writing a legacy key to the OS credential store fails OR rewriting the stripped `settings.json` fails (e.g. read-only folder), preserve the recoverable copy, return a fixed `migrationError` / `plaintextKeyRemaining: true` flag in the settings payload, and block Live mode in `src/desktop/pill.ts` (and warn in Settings) until a reread confirms the plaintext key is removed! Add Rust and desktop TS tests for failed migration blocking Live.

## 4. Desktop UI (`src/desktop/`): patient-title guard, inherited verification reset, and immediate BAA revocation stop (INV-3, INV-6, INV-7)
- **Patient window title guard (INV-3)**:
  - Add a shared validator (e.g. `looksLikePatientWindowTitle` in `src/desktop/custom-profiles.ts`) that rejects recognizable patient-specific titles in `window_match` (such as `"New Perio Exam for - <Name> (<ID>)"`, `"Chart for - <Name>"`, or titles containing `" for - "` / parenthesized numeric/alphanumeric IDs alongside a patient name) on Save (`src/desktop/save-form.ts`), Import, and Export (`src/desktop/custom-profiles.ts`), with a clear plain-English message instructing the user to use a generic fragment like `"Perio Exam"` instead of a patient's name.
  - Tests in `src/desktop/custom-profiles.test.ts` and `src/desktop/save-form.test.ts`.
- **Inherited verification reset on load and target change (INV-6)**:
  - In `src/desktop/host.ts` (`mergeProfiles` / `applyEdit`), when loading saved `profileEdits` onto a base profile (shipped or custom), if `edit.window_match` or `edit.program_match` differs from the base profile's value, clear all inherited `verified` flags from the base profile (applying only flags explicitly verified for the new target) so verification can NEVER carry over to a different dental program before Settings re-saves.
  - Test in `src/desktop/host.test.ts` asserting the merged profile passed to the engine has cleared verification flags when target changes on load.
- **Immediate stop on settings-change / BAA revocation (INV-7)**:
  - In `src/desktop/pill.ts`, when the `settings-changed` event arrives, immediately stop active mic capture, stop/pause the engine, and set a temporary reload-blocking note (`configBlock`) BEFORE awaiting `loadSettings()` / `readApiKeys()`, clearing the block only once the fresh settings + credential reload completes.
  - Test in `src/desktop/host.test.ts` (or a dedicated test) verifying that revoking BAA while `readApiKeys` is held pending immediately halts capture and prevents starting Live.
