---
id: 9
status: done
depends_on: [4, 6, 8]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/desktop/host.test.ts, src/desktop/onboarding.test.ts, src/version-sync.test.ts]
code: [src-tauri/src/keys.rs, src-tauri/tauri.conf.json, src-tauri/Info.plist, src/desktop/host.ts, src/desktop/onboarding.ts, src/desktop/settings.ts, src/version-sync.ts, .github/workflows/ci.yml, .github/workflows/release.yml]
log: docs/plans/logs/009-macos-desktop.md
invariants: [INV-1, INV-3, INV-4]
risk: normal
undo: revert the Task 1 and Task 2 merge commits
owns: [src-tauri/src/keys.rs, src-tauri/tauri.conf.json, src-tauri/Info.plist, src/desktop/, src/version-sync.ts, src/version-sync.test.ts, .github/workflows/ci.yml, .github/workflows/release.yml]
proof: cargo test --locked and cargo fmt --check in src-tauri/, pnpm test, pnpm run check:version, pnpm run build:desktop, node scripts/merge-pr.mjs --check, and green ubuntu-latest, windows-latest, and macos-latest cargo test + Tauri .dmg build in GitHub Actions ci.yml
matched_plan: yes
---

# 009: macOS native desktop focus check, CGEvent key injection, and macOS .dmg CI and release builds

## Goal

Enable safe, PHI-free Live charting and onboarding on the macOS desktop app using Accessibility permission checks, focused-window/program verification, and PID-bound `CGEventPostToPid` key injection, and verify macOS Rust tests and `.dmg` builds in CI and release workflows.

## Done when

- [x] `src-tauri/src/keys.rs` implements a native `#[cfg(target_os = "macos")]` backend via direct Apple framework FFI (`ApplicationServices`, `CoreGraphics`, `CoreFoundation`, `proc_pidpath`, zero new crates) with `AXIsProcessTrusted()`, PHI-free frontmost executable/focused-window verification (`INV-3`), pre-phrase and per-key PID + focus + physical-modifier guards, and PID-bound `CGEventPostToPid` key delivery (`INV-4`) for digits, characters, modifiers (`ctrl`, `alt`, `shift`), and named keys (`backspace`, `delete`, arrows, `tab`, `enter`, `space`, `f1` to `f12`).
- [x] `ForegroundReport` includes `accessibility_granted: Option<bool>` (`accessibilityGranted`), `desktopInjectorFor` enables `desktopInjector` on macOS and Windows (keeping Linux/unknown unsupported), and `src/desktop/onboarding.ts` + `src/desktop/settings.ts` show clear Accessibility guidance without Windows UIPI noise and block `markTarget` when Accessibility is off.
- [x] `src-tauri/Info.plist` declares `NSMicrophoneUsageDescription`, `src-tauri/tauri.conf.json` configures macOS bundle targets (`dmg`, `app`) and `bundle.macOS.minimumSystemVersion`, and `src/version-sync.ts` + `src/version-sync.test.ts` validate those macOS metadata fields.
- [x] Pure macOS keycode/flag mapping, `ForegroundReport` Accessibility serialization, PHI-free macOS path handling, `desktopInjectorFor`, `onboarding.ts`, and `version-sync.ts` are covered by Rust (`cargo test --locked`) and Node (`pnpm test`) tests on every OS.
- [x] `.github/workflows/ci.yml` adds a `macos-latest` job (`check:version`, `pnpm test`, `build:desktop`, `cargo fmt --check`, `cargo test --locked`, unsigned `.dmg` build + artifact upload) and `.github/workflows/release.yml` adds a `macos` release job (`needs: windows`) publishing `.dmg` and signed updater artifacts on `v*` tags; all CI jobs pass green.

## Not in this slice

- Standalone Node/web server Live typing on macOS (`src/injector.ts` keeps `createOsInjector("darwin")` returning `null`; macOS Live typing uses the native Tauri desktop app).
- Paid Apple Developer ID signing and notarization certificates (waits on Stephen).
- Full security/spec dual sweep and turnkey Office Deployment Guide (Slice 010).

## Tasks

1. **Native macOS focus/Accessibility/CGEvent backend, desktop integration, `Info.plist`, and version-sync macOS checks (`build/009-macos-desktop`)**:
   - `src-tauri/src/keys.rs`: add `accessibility_granted: Option<bool>` to `ForegroundReport`/`build_foreground_report` (Windows `None`, macOS `Some(trusted)`, other `None` with `supported: false`); add cross-OS testable `mac_key_plan` (named keys, `f1`-`f12`, `ctrl`/`alt`/`shift`, US ASCII + shifted symbols, upfront `INV-1` rejection); implement `#[cfg(target_os = "macos")] mod mac` via direct C FFI (`ApplicationServices`, `CoreGraphics`, `CoreFoundation`, `proc_pidpath`, zero new crates) with RAII `CfRef`, non-prompting `AXIsProcessTrusted()`, PHI-free focused-window/executable checks (`INV-3`), and per-key `stopped()`/PID/focus/modifier-guarded `CGEventPostToPid` delivery (`INV-4`); add Rust unit tests.
   - Desktop TS (`host.ts`, `onboarding.ts`, `settings.ts`, tests): enable `desktopInjectorFor` on Windows and macOS; add `accessibilityGranted`, `ACCESSIBILITY_WARNING`, and `canMarkTarget` (suppressing Windows UIPI notes on macOS and blocking `markTarget` when Accessibility is off).
   - Bundle metadata (`src-tauri/Info.plist`, `tauri.conf.json`, `version-sync.ts`, tests): add `NSMicrophoneUsageDescription`, `bundle.targets: ["nsis", "dmg", "app"]`, `bundle.macOS.minimumSystemVersion: "11.0"`, and metadata checks.
   - Run `cargo fmt --check`, `cargo test --locked`, `pnpm run check:version`, `pnpm run build:desktop`, `pnpm test`, and `merge-pr.mjs --check --fast`; stamp `Verified: tests, checks`.

2. **macOS `.dmg` CI and release workflows (`lead/009-macos-ci`, lead-only paths)**:
   - Update `.github/workflows/ci.yml` (`macos-desktop` on `macos-latest`: checks, tests, `cargo fmt --check`, `cargo test --locked`, unsigned `--bundles dmg` build + upload) and `.github/workflows/release.yml` (`macos` on `macos-latest`, `needs: windows`, tag check, tests, signing guard, `tauri-action@v1 --bundles dmg,app`).
   - Add `docs/weakenings/lead-009-macos-ci.md`, confirm green GitHub Actions across Ubuntu, Windows, and macOS, and get Codex Astra blind review (`Task: 009-2`; Gemini 4 Neon skipped per CORE-5).

## Decision log

- Direct C FFI to Apple frameworks (`ApplicationServices`, `CoreGraphics`, `CoreFoundation`, `proc_pidpath`) avoids new Cargo crates while giving exact control over `AXIsProcessTrusted`, focused-window-only title checks, RAII `CFRelease`, and PID-bound `CGEventPostToPid`.
- Task 1 builder: the per-key physical modifier check reads `CGEventSourceFlagsState(1)` (keyboard hardware), not `0`, so only keys a person really holds stop typing.
- Task 1 builder: `has_window` on macOS means the frontmost app has an `AXFocusedWindow`; a frontmost app with no focused window reports "No window was in front", like Windows with no foreground window.
- Task 1 builder: the focused-window title is read through `CFStringGetCharacters` capped at 1024 UTF-16 units, compared in place, and dropped (`INV-3`).
- Task 1 builder: key events carry only the flags PerioKey sets (no extra `NumericPad` or `SecondaryFn` bits on arrows or F keys); the simplest form that delivers the key code. Unchecked in real software.
- Task 1 builder: a single space character `" "` also maps to `kVK_Space`, since it is printable ASCII; non-ASCII characters (for example `é`) are refused as "key not on a US keyboard".
- Task 1 builder: `canMarkTarget` also drives the detect tone in `createOnboarding`, so a check made while the profile form has errors now shows the warn tone.
- Task 1 R1: path rules pass as separator lists (`WINDOWS_PATHS`, `MAC_PATHS`); Stop is re-checked in shared `type_each`; Windows-only enum variants are cfg-gated, not `allow`ed. Details: plan log.
- Task 1 R2: `post_pair` and `focus_state` move the key-pair and title-read rules out of FFI so tests pin them.
- Split Slice 009 into Task 1 (`build/009-macos-desktop`, Claude Opus 5.5 fast mode + dual blind review Astra & Neon High) and Task 2 (`lead/009-macos-ci` for `.github/workflows/`, blind-reviewed by Astra with live CI across Ubuntu, Windows, and macOS).

## Review

Task 1 (`009-1`, PR #118):
Round 1 (2026-12-04): reviewed 6752e99, changes needed, 3 important (Astra receipt 009-1-066c7dd3.json) and 1 important, 3 nit (Neon High).
Round 2 (2026-12-04): reviewed 0be9a5e, changes needed, 1 important (Astra receipt 009-1-11e78d44.json) and 0 important, 0 nit (Neon High approve).
Round 3 (2026-12-04): reviewed b6ea46e, approve, 0 findings (Astra receipt 009-1-e24fcdc4.json + Neon High, LEVEL standard, 3 weakenings allowed). Merged PR #118 at 2002f9b.

Task 2 (`009-2`, PR #125):
Round 1 (2026-12-04): reviewed f2c69b9, approve, 0 findings (Astra receipt 009-2-717257b9.json, 2 weakenings allowed, LEVEL standard; Actions run 47455388795 green on ubuntu-latest, windows-latest, and macos-latest). Merged PR #125 at 54087b7.
Review: approved by codex/gpt-6.2-astra on 2026-12-04
