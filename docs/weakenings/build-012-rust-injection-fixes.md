# Weakenings on build/012-rust-injection-fixes

- src/injector.test.ts: The test that reads the real win-helper.ps1 now checks the new focused-window walk, upfront key check, Stop, held-modifier, and same-exam checks instead of the removed EnumChildWindows and old RunKeys shape; every old guard is still asserted.
- src-tauri/src/keys.rs: The macOS blank-filter test now calls the shared test_send_keys, because the macOS module's own tester was folded into it to give key tests their own Stop counter; the test still asserts no key is typed.
- src/injector.test.ts (Round 1): The RunKeys pattern now also expects the sliced wait (`if (sent > 0) pause();`) before Stop and the focus checks of each key after the first; every earlier check in that pattern is still asserted, and new asserts require WaitBetweenKeys and forbid the old single Start-Sleep.
