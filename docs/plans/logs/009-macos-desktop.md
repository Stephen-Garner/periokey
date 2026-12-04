# 009: macOS native desktop focus check, CGEvent key injection, and macOS .dmg CI and release builds log

## 2026-12-04 builder: Task 1 (native macOS backend, desktop integration, Info.plist, version-sync)

Items:

- Done: `src-tauri/src/keys.rs` macOS backend (`mod mac`, direct FFI to CoreFoundation, ApplicationServices, CoreGraphics, `proc_pidpath`; no new crates). `CfRef` releases every owned object; string type checked before reading. `is_trusted` (non-prompting `AXIsProcessTrusted`), frontmost pid via `AXFocusedApplication`, focused window title via `AXFocusedWindow` > `AXTitle`, path via `proc_pidpath`; only the file name leaves (INV-3). `send_keys` / `test_send_keys`: all keys planned first (INV-1), Accessibility refusal, `LOST_FOCUS 0` when the front program does not match, then per key: Stop, same pid + still matching, physical modifiers, key-down and key-up from a private source posted with `CGEventPostToPid` (INV-4). Linux stubs say "needs Windows or macOS". Proof: `cargo test --locked` on macOS, 54 passed, including `keys::mac::tests::*` (bad key refused first, blank filter never types, detect reports Accessibility, string type check).
- Done: `mac_key_plan` (`cfg(any(macos, test))`, so Windows CI tests it too). Proof: `mac_named_keys_map_to_hitoolbox_key_codes`, `mac_characters_map_to_ansi_key_codes_with_shift_when_needed`, `mac_modifiers_set_flags_and_ctrl_or_alt_drop_the_typed_character`, `mac_rejects_empty_long_control_and_non_us_keys`.
- Done: `ForegroundReport.accessibility_granted` (`accessibilityGranted`), kept with no window, forced `None` when unsupported. Proof: `mac_report_keeps_accessibility_but_no_program_without_a_window` (PHI-free JSON on a `/Users/Jane Doe/...` path), `a_mac_program_path_matches_by_its_file_name_only`, updated `the_foreground_report_names_only_the_program_file`.
- Done: TypeScript. `desktopInjectorFor` on Windows and macOS, null on Linux/unknown/empty; `accessibilityGranted` parsed; `ACCESSIBILITY_WARNING`; `canMarkTarget` used by `detect()` tone, `renderTester`, and the `markTarget` save check; UIPI notes left out when Accessibility is on. Proof: `node --test` on host, onboarding, version-sync, settings-state, settings-actions tests: 115 passed. Removing the `accessibilityGranted !== false` guard or the UIPI skip each makes one onboarding test fail (checked).
- Done: `src-tauri/Info.plist` (`NSMicrophoneUsageDescription`), `bundle.targets` `["nsis","dmg","app"]`, `bundle.macOS.minimumSystemVersion` `11.0`, and `checkInstallerMetadata` checks for dmg/app targets, an `.icns` icon, the minimum version, and the plist reason. Proof: 4 new tests in `src/version-sync.test.ts` (29 passed), `pnpm run check:version` passes.
- Not started (not this task): `.github/workflows/` (Task 2).

Checks: `cargo fmt --check` ok; `cargo test --locked` 54 passed (macOS); `pnpm exec tsc --noEmit` ok; `pnpm run check:version` ok; `pnpm run build:desktop` ok; `node scripts/merge-pr.mjs --check --fast`: every step passes except `pnpm audit`, which fails on a low advisory in `minimatch` (dev dependency via eslint, GHSA-3924-r96c-gp9w). The lockfile is unchanged on this branch, so main has it too.

Not run: the `docs/verify.md` recipe covers only the practice page, which this task does not touch. No section runs the desktop app. Live typing was not tried: this Mac has not given the test binary Accessibility permission, and no agent may type into real software. A `cargo check` for the Windows target could not run on this Mac (the `ring` C build needs Windows headers); the Windows edits are only the new `None` argument, and Windows CI will compile them.

Handoff:

- Files: `src-tauri/src/keys.rs` (macOS backend, key plan, report field, tests); `src-tauri/Info.plist` (microphone reason); `src-tauri/tauri.conf.json` (dmg/app targets, minimum macOS); `src/desktop/host.ts` (helper on macOS); `src/desktop/onboarding.ts` (Accessibility field, warning, `canMarkTarget`); `src/desktop/settings.ts` (uses `canMarkTarget`); tests in `host.test.ts`, `onboarding.test.ts`, `version-sync.test.ts`; reasons in `docs/weakenings/build-009-macos-desktop.md`.
- Traps for the reviewer and the head agent:
  - On macOS, `show_without_focus` still calls `window.show()`, which may make PerioKey the front app when the pill appears. Then the focus check would see PerioKey, not the dental software, and refuse to type. Not in this task's plan; needs a check on a real Mac and possibly a follow-up (non-activating panel).
  - `src/engine.ts` (not owned here) still says "Live mode needs Windows (use Practice mode on macOS until native macOS key delivery lands)." The desktop app on macOS no longer reaches it; on Linux it now names macOS oddly. Proposed: the head agent updates the text in a later slice.
  - The `Info.plist` reason text says audio goes only to the chosen speech service and is never saved; the head agent should check that matches `docs/spec.md` wording.
  - Real checks still owed on a Mac with Accessibility granted: Chrome on macOS reports the program file name `Google Chrome`, so a macOS profile needs `program_match` `Google Chrome`, not `chrome.exe`.
- Setup: none beyond `pnpm install` and Rust stable.
