---
id: 9
status: in_progress
depends_on: [4, 6, 8]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/desktop/host.test.ts, src/desktop/onboarding.test.ts, src/version-sync.test.ts]
code: [src-tauri/src/keys.rs, src-tauri/tauri.conf.json, src/desktop/host.ts, src/desktop/onboarding.ts, src/desktop/settings.ts, src/version-sync.ts, .github/workflows/ci.yml, .github/workflows/release.yml]
log: docs/plans/logs/009-macos-desktop.md
invariants: [INV-1, INV-3, INV-4]
risk: normal
undo: revert the Task 1 and Task 2 merge commits
owns: [src-tauri/src/keys.rs, src-tauri/tauri.conf.json, src-tauri/Info.plist, src/desktop/, src/version-sync.ts, src/version-sync.test.ts, .github/workflows/ci.yml, .github/workflows/release.yml]
proof: cargo test --locked and cargo fmt --check in src-tauri/, pnpm test, pnpm run check:version, pnpm run build:desktop, node scripts/merge-pr.mjs --check, and green ubuntu-latest, windows-latest, and macos-latest cargo test + Tauri .dmg build in GitHub Actions ci.yml
---

# 009: macOS native desktop focus check, CGEvent key injection, and macOS .dmg CI and release builds

## Goal

Enable safe, PHI-free Live charting and onboarding on the macOS desktop app using Accessibility permission checks, focused-window/program verification, and PID-bound `CGEventPostToPid` key injection, and verify macOS Rust tests and `.dmg` builds in CI and release workflows.

## Done when

- [ ] `src-tauri/src/keys.rs` implements a native `#[cfg(target_os = "macos")]` backend via direct Apple framework FFI (`ApplicationServices`, `CoreGraphics`, `CoreFoundation`, `proc_pidpath`, zero new crates) with `AXIsProcessTrusted()`, PHI-free frontmost executable/focused-window verification (`INV-3`), pre-phrase and per-key PID + focus + physical-modifier guards, and PID-bound `CGEventPostToPid` key delivery (`INV-4`) for digits, characters, modifiers (`ctrl`, `alt`, `shift`), and named keys (`backspace`, `delete`, arrows, `tab`, `enter`, `space`, `f1` to `f12`).
- [ ] `ForegroundReport` includes `accessibility_granted: Option<bool>` (`accessibilityGranted`), `desktopInjectorFor` enables `desktopInjector` on macOS and Windows (keeping Linux/unknown unsupported), and `src/desktop/onboarding.ts` + `src/desktop/settings.ts` show clear Accessibility guidance without Windows UIPI noise and block `markTarget` when Accessibility is off.
- [ ] `src-tauri/Info.plist` declares `NSMicrophoneUsageDescription`, `src-tauri/tauri.conf.json` configures macOS bundle targets (`dmg`, `app`) and `bundle.macOS.minimumSystemVersion`, and `src/version-sync.ts` + `src/version-sync.test.ts` validate those macOS metadata fields.
- [ ] Pure macOS keycode/flag mapping, `ForegroundReport` Accessibility serialization, PHI-free macOS path handling, `desktopInjectorFor`, `onboarding.ts`, and `version-sync.ts` are covered by Rust (`cargo test --locked`) and Node (`pnpm test`) tests on every OS.
- [ ] `.github/workflows/ci.yml` adds a `macos-latest` job (`check:version`, `pnpm test`, `build:desktop`, `cargo fmt --check`, `cargo test --locked`, unsigned `.dmg` build + artifact upload) and `.github/workflows/release.yml` adds a `macos` release job (`needs: windows`) publishing `.dmg` and signed updater artifacts on `v*` tags; all CI jobs pass green.

## Not in this slice

- Standalone Node/web server Live typing on macOS (`src/injector.ts` keeps `createOsInjector("darwin")` returning `null`; macOS Live typing uses the native Tauri desktop app).
- Paid Apple Developer ID signing and notarization certificates (waits on Stephen).
- Full security/spec dual sweep and turnkey Office Deployment Guide (Slice 010).

## Tasks

1. **Native macOS focus/Accessibility/CGEvent backend, desktop integration, `Info.plist`, and version-sync macOS checks (`build/009-macos-desktop`)**:
   - **`src-tauri/src/keys.rs`**:
     - Add `pub accessibility_granted: Option<bool>` to `ForegroundReport` and `build_foreground_report` (Windows: `None`; macOS: `Some(trusted)`; other OSes: `None`, `supported: false`). When `supported` is `true` and `has_window` is `false`, keep `accessibility_granted` while setting `program_name: None`, `title_matches: false`, `program_matches: false`, `uipi_status: UipiStatus::Unknown`.
     - Add pure `mac_key_plan(key: &crate::Key) -> Result<MacKeyPlan, String>` (`#[cfg(any(target_os = "macos", test))]` so `windows-latest` tests it too): map named keys (`backspace`, `delete`, `left`, `right`, `up`, `down`, `tab`, `enter`, `space`, `f1` to `f12`) to HIToolbox `CGKeyCode` constants, map `ctrl`/`alt`/`shift` modifiers (rejecting unknown modifiers), map single printable US ASCII characters (`0`-`9`, `a`-`z`, `A`-`Z`, `+`, `-`, `=`, punctuation, shifted symbols) to ANSI `CGKeyCode` + Shift flag when shifted + optional UTF-16 scalar for `CGEventKeyboardSetUnicodeString` when neither `ctrl` nor `alt` is set, and reject empty, multi-char, control, or non-BMP keys upfront (`INV-1`).
     - Implement `#[cfg(target_os = "macos")] mod mac` with direct C FFI (`ApplicationServices`, `CoreGraphics`, `CoreFoundation`, `proc_pidpath`, zero new crates):
       - Wrap all owned CF/AX/CG pointers in an RAII `CfRef` calling `CFRelease` on drop. Check `CFGetTypeID(val) == CFStringGetTypeID()` before reading a `CFStringRef`.
       - `is_trusted()` calls `AXIsProcessTrusted()` (non-prompting).
       - Inspect frontmost app via `AXUIElementCreateSystemWide()` -> `"AXFocusedApplication"` -> `AXUIElementGetPid` -> `proc_pidpath` (4096-byte buffer) and focused window via `"AXFocusedWindow"` -> `"AXTitle"`. Compare path (`program_is`) and title (`title_fits`) in-place; never log or return full paths or titles (`INV-3`).
       - `detect_foreground`: if `!is_trusted()`, return `supported: true, has_window: false, accessibility_granted: Some(false)`. Otherwise return `supported: true, accessibility_granted: Some(true)`, basename-only `program_name`, `title_matches`, `program_matches`, `self_elevated: None`, `target_elevation: Unknown`, `uipi_status: Unknown`.
       - `focus_check`: return `"EMPTY"` if `!is_trusted()`, no frontmost pid/focused window, or empty focused title; else `"MATCH"` if `target_matches(...)`, else `"MISMATCH"`.
       - `send_keys` and `test_send_keys`: validate all keys via `mac_key_plan` upfront; if `!is_trusted()`, return `"ERR Accessibility permission is off. Allow PerioKey in System Settings > Privacy & Security > Accessibility."`; require frontmost match (`pid > 0`) else `"LOST_FOCUS 0"`; in `type_each`, before every key check `stopped()`, re-check frontmost `pid == target_pid` and `target_matches(...)` (else `"LOST_FOCUS {sent}"`), check physical Shift/Control/Option/Command via `CGEventSourceFlagsState(0)` (else `"ERR Ctrl, Alt, Shift, or Command key held down after {sent} keys"`), create key-down and key-up events from a private `CGEventSourceCreate(-1)` source, set explicit `CGEventSetFlags` (and Unicode string when planned), post BOTH via `CGEventPostToPid(target_pid, event)` (`INV-4`), and sleep `delay_ms`.
     - Keep `#[cfg(not(any(target_os = "windows", target_os = "macos")))]` stubs returning `"ERR live typing needs Windows or macOS"`.
     - Add Rust unit tests covering `mac_key_plan`, `build_foreground_report` with `accessibility_granted`, PHI-free JSON serialization on macOS paths, `target_matches` on `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, and `test_send_keys` bounds/empty filter.
   - **Desktop TypeScript (`src/desktop/host.ts`, `onboarding.ts`, `settings.ts`, tests)**:
     - Enable `desktopInjector` in `desktopInjectorFor` on Windows (`/^win|windows/i`) and macOS (`/^mac|macintosh|darwin/i`), returning `null` on Linux/unknown/empty.
     - Add `accessibilityGranted: boolean | null` to `ForegroundReport` and `parseForegroundReport`, export `ACCESSIBILITY_WARNING` and `canMarkTarget(detected, profile)`, update `describeForeground` (Windows or macOS unsupported note, Accessibility-off warning, omit Windows UIPI notes when `accessibilityGranted === true`), and wire `canMarkTarget` into `createOnboarding` (`detect()`) and `settings.ts` (`renderTester` and `markTarget`).
     - Update `host.test.ts` and `onboarding.test.ts` (record any modified existing test in `docs/weakenings/build-009-macos-desktop.md`).
   - **macOS bundle metadata (`src-tauri/Info.plist`, `src-tauri/tauri.conf.json`, `src/version-sync.ts`, `src/version-sync.test.ts`)**:
     - Add `src-tauri/Info.plist` with `NSMicrophoneUsageDescription`.
     - Set `bundle.targets` to `["nsis", "dmg", "app"]` and add `bundle.macOS: { "minimumSystemVersion": "11.0" }` in `src-tauri/tauri.conf.json`.
     - Extend `checkInstallerMetadata` in `src/version-sync.ts` + tests in `src/version-sync.test.ts` to verify `dmg`/`app` targets, `.icns` in `bundle.icon`, `bundle.macOS.minimumSystemVersion`, and `src-tauri/Info.plist` `NSMicrophoneUsageDescription`.
   - Run `cargo fmt --check`, `cargo test --locked`, `pnpm run check:version`, `pnpm run build:desktop`, `pnpm test`, and `node scripts/merge-pr.mjs --check --fast`. Stamp final commit `Verified: tests, checks`.

2. **macOS `.dmg` CI and release workflows (`lead/009-macos-ci`, lead-only paths)**:
   - Update `.github/workflows/ci.yml` (`macos-desktop` job on `macos-latest`: `check:version`, `pnpm test`, `build:desktop`, `cargo fmt --check`, `cargo test --locked`, unsigned `.dmg` build with `--bundles dmg --no-sign --ci --config '{"bundle":{"createUpdaterArtifacts":false}}'`, `.dmg` check, artifact upload) and `.github/workflows/release.yml` (`macos` job on `macos-latest` with `needs: windows`, tag sync check, `pnpm test`, `cargo test --locked`, `TAURI_SIGNING_PRIVATE_KEY` guard, `tauri-apps/tauri-action@v1` with `args: --bundles dmg,app`).
   - Add weakening reasons in `docs/weakenings/lead-009-macos-ci.md`, verify GitHub Actions passes on `ubuntu-latest`, `windows-latest`, and `macos-latest`, and get blind review + weakening rulings + official receipt from `codex/gpt-6.2-astra` (`Task: 009-2`; Gemini 4 Neon skipped per CORE-5).

## Decision log

- Direct C FFI to Apple frameworks (`ApplicationServices`, `CoreGraphics`, `CoreFoundation`, `proc_pidpath`) avoids new Cargo crates while giving exact control over `AXIsProcessTrusted`, focused-window-only title checks, RAII `CFRelease`, and PID-bound `CGEventPostToPid`.
- Task 1 builder: the per-key physical modifier check reads `CGEventSourceFlagsState(1)` (`kCGEventSourceStateHIDSystemState`, the keyboard hardware) instead of `0` (combined session), so only keys a person really holds can stop typing, never flags from other programs' synthetic events.
- Task 1 builder: `has_window` on macOS means the frontmost app has an `AXFocusedWindow`; a frontmost app with no focused window reports "No window was in front", like Windows with no foreground window.
- Task 1 builder: the focused-window title is read through `CFStringGetCharacters` capped at 1024 UTF-16 units, compared in place, and dropped (`INV-3`).
- Task 1 builder: key events carry only the flags PerioKey sets (no extra `NumericPad` or `SecondaryFn` bits on arrows or F keys); the simplest form that delivers the key code. Unchecked in real software.
- Task 1 builder: a single space character `" "` also maps to `kVK_Space`, since it is printable ASCII; non-ASCII characters (for example `é`) are refused as "key not on a US keyboard".
- Task 1 builder: `canMarkTarget` also drives the detect tone in `createOnboarding`, so a check made while the profile form has errors now shows the warn tone.
- Task 1 R1: path rules pass as separator lists (`WINDOWS_PATHS`, `MAC_PATHS`); Stop is re-checked in shared `type_each`; Windows-only enum variants are cfg-gated, not `allow`ed. Details: plan log.
- Split Slice 009 into Task 1 (`build/009-macos-desktop`, Claude Opus 5.5 fast mode + dual blind review Astra & Neon High) and Task 2 (`lead/009-macos-ci` for `.github/workflows/`, blind-reviewed by Astra with live CI across Ubuntu, Windows, and macOS).

## Review

Task 1 (`009-1`, PR #118):
Round 1 (2026-12-04): reviewed 6752e99, changes needed, 3 important (Astra receipt 009-1-066c7dd3.json) and 1 important, 3 nit (Neon High).
Round 2 (2026-12-04): reviewed 0be9a5e, changes needed, 1 important (Astra receipt 009-1-11e78d44.json) and 0 important, 0 nit (Neon High approve).
