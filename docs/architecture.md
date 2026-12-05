# Architecture

How the code fits together. The head agent updates it when a slice adds or changes a part. Builders read it before writing code.

PerioKey runs either as a Tauri v2 desktop app (no-focus floating pill + Settings/Practice window, OS credential store, Windows `SendInput` and macOS PID-bound `CGEventPostToPid`) or as a local Node server plus browser page at `http://localhost:4317` (reachable only on that PC). Both hosts share `src/engine.ts`.

## The parts

| Part | File | What it does | Talks to |
|---|---|---|---|
| Parser | `src/parser.ts`, `src/ai-filter.ts` | Turns a phrase of words into actions (depths, bleeding, back, skip, prev_tooth, pause), or refuses it all-or-nothing (rejecting prototype property lookups, signed/decimal/out-of-range numbers, and invalid spoken/homophone tooth numbers via shared `tooth: true` tagging). Fixed rules for clean charting; optional AI filter only for spoken corrections and named-tooth edits with strict input and action caps | Nothing (optional OpenAI filter) |
| Key map | `src/keymap.ts`, `src/load-profiles.ts`, `profiles/*.json` | Loads 11 shipped profiles (`eaglesoft`, `open_dental`, `dentrix`, `dentrix_ascend`, `curve_hero`, `denticon`, `softdent`, `practiceworks`, `patterson_fuse`, `tab32`, `generic`) in deterministic sorted order, validates alphanumeric `isProfileName` (blocking reserved JS keys) and non-empty labels, parses modifier combos (`alt+g`, `ctrl+...`, `shift+...`) and `f1` to `f12`, encodes expanded `ten_to_fifteen` styles (including `custom` maps), parses comma-separated `program_match`, and tracks per-key `verified` flags (`isKeyVerified`, `unverifiedKeysForActions`) | Parser types |
| Shared runtime helpers | `src/focus.ts`, `src/chart.ts`, `src/hotkey.ts`, `src/audio.ts`, `src/serial.ts` | Shared injector contract and safe focus/Stop messages, 16-tooth and full-mouth 32-tooth (192-site) Practice chart + Eaglesoft-order 64-prompt guided drill (`1-16 B -> 16-1 L -> 32-17 L -> 17-32 B`), flexible hotkey and USB HID foot-pedal parser/formatter (`F1`-`F24`, `Pause`, `ScrollLock`, `Insert`, media keys, `Ctrl`/`Alt`/`Shift` combos, rejecting bare printable keys/Space), PCM audio helpers, and serialized phrase queue (`src/chart.ts`, `src/hotkey.ts`, and `src/desktop/mic-sync.ts` import types only so they also run in the browser page) | Engine, Injector, Desktop UI, Page |
| Engine | `src/engine.ts` | Runtime-agnostic session state (connecting, listening, paused, mode, profile, strict speech-provider checks, bounded reconnect orchestration with Stop/focus/close cancellation, `pressHotkey`/`releaseHotkey` supporting `toggle` and `hold` push-to-talk foot pedals, per-provider HIPAA BAA gate before Live mode `INV-7`, required `window_match` and `program_match` in Live mode, all-or-nothing refusal of unverified keys in Live mode, focus/Stop guards, software-agnostic messages, zero PHI in Live mode) | Parser, Key map, Speech, Hotkey, Injector, Server (or Desktop) |
| Injector | `src/injector.ts`, `src/win-helper.ps1` | Types keystrokes (including modifier combos and `f1` to `f12`) into the matched window and comma-separated program on Windows (SendKeys through PowerShell with `PkWin.ProgramMatchesPath`, `PkWin.RunKeys`, exact-modifier `PkWin.HotkeyDown`, and `-SelfTest`), stops mid-phrase on focus or program loss, reads focus status without titles, and watches global hotkeys with modifier bitmasks and `HR` release edges for foot pedals. Standalone Node Live typing on macOS stays disabled (`createOsInjector("darwin")` returns `null`); macOS Live typing runs through the native Tauri desktop backend | Windows (PowerShell helper) |
| Speech | `src/stt.ts` | Streams audio to Deepgram (Node `ws` default with `deepgramBrowserConnect` for desktop, periodic `KeepAlive`, HTTP 401/403 fatal key refusal detection) or OpenAI (`headerConnect` with 401/403 detection / `browserConnect`), wraps the chosen provider in `withReconnect` (bounded exponential backoff after post-ready drops, dropping audio during retry, zero silent provider fallback `INV-5`), and hands back one finished phrase at a time in spoken order | Deepgram or OpenAI over a WebSocket |
| Settings | `src/config.ts` | Reads `.env`: which key, provider (strict, no silent fallback), per-provider HIPAA BAA list (`PERIOKEY_BAA_ACK`), profile, mode, normalized `hotkey` and `hotkeyMode` (`PERIOKEY_HOTKEY_MODE`: `toggle` or `hold`) | Hotkey |
| Server | `src/server.ts`, `src/page-modules.ts` | Exposes testable `createLocalServer` wiring `createEngine` to the `127.0.0.1` HTTP server, origin-checked `/ws` WebSocket with single-tab `captureOwner` audio gating and socket error/readyState guards, OS injector, and allowlisted type-stripped browser modules (`/chart.js`, `/hotkey.js`, `/mic-sync.js`) | Engine, Page over local WebSocket |
| Page | `public/` | Status, controls, last entries, 32-tooth Practice chart and full-mouth guided drill, Stop/capture-loss gated mic capture and USB mic hot-swap recovery (`createPageCapture` + `createMicSwitch`), flexible hotkey and hold-mode handling, sounds | Server |
| Desktop backend | `src-tauri/src/` (`lib.rs`, `keys.rs`, `secrets.rs`), `src-tauri/Info.plist` | Tauri v2 Rust backend: no-focus pill and Settings windows, OS credential store (`read_api_keys` locked to the pill window, `settings.json` stripped of keys), global hotkey registration emitting `"hotkey"` and `"hotkey-release"`, Windows `SendInput` + UIPI elevation check, native macOS direct-FFI `AXIsProcessTrusted()` + PHI-free focused-window/program check (splitting macOS paths on `/` only) + per-key PID/focus/Stop/hardware-modifier guarded `CGEventPostToPid` key delivery, `NSMicrophoneUsageDescription` in `Info.plist`, PHI-free `detect_foreground` (`settings`/`pill` only), and settings-only `test_send_keys` (1 to 8 keys, full focus/program guard) | Windows and macOS OS APIs, OS credential store, Desktop UI via Tauri IPC |
| Desktop UI | `src/desktop/`, `desktop/` (`pill.html`, `settings.html`, `style.css`) | Bundles via `pnpm run build:desktop` into gitignored `desktop/js/`; runs `createEngine` in the no-focus pill window (enabling `desktopInjector` on Windows and macOS while refusing Linux/unknown, with `createPendingProfile`, token-guarded USB mic hot-swap + `createLatestRunner` in `mic-sync.ts`, and `hotkey-release` handling), manages serialized settings recovery/saves (preserving unplugged USB mics via `createMicList` and `reload()`, validating hotkeys and `PERIOKEY_HOTKEY_MODE`, clearing saved checks on target/key changes), in-app custom profile manager (`custom-profiles.ts`, `settings-actions.ts`), per-provider HIPAA BAA checkbox and setup guidance (`baa-guidance.ts`), hotkey/pedal capture button, office onboarding detector (Windows UIPI + macOS Accessibility warnings and shared `canMarkTarget` guard) and 60-second interactive key tester (`onboarding.ts`), and 32-tooth Practice chart + full-mouth guided drill in Settings | Engine, Desktop backend via Tauri IPC |
| Release and CI | `src/version-sync.ts`, `.github/workflows/ci.yml`, `.github/workflows/release.yml` | Verifies SemVer version sync across `package.json`, `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, and optional `v*` release tags plus Windows NSIS, macOS `.dmg`/`Info.plist`/`minimumSystemVersion`, and updater metadata (`pnpm run check:version`); runs Linux checks, `windows-latest` `cargo test` + NSIS builds, and `macos-latest` `Info.plist` lint + `cargo test` + `.dmg` builds on PRs, and publishes signed Windows installers and sequential macOS `.dmg` + updater artifacts into `latest.json` on `v*` tags | `package.json`, `src-tauri/`, GitHub Actions |

## How a spoken phrase flows

```mermaid
flowchart LR
  Mic[Page: mic, 24 kHz] -->|audio| Server
  Server -->|audio| STT[Deepgram or OpenAI]
  STT -->|one finished phrase| Server
  Server --> Parser
  Parser -->|accept: actions| Keymap
  Parser -->|reject| Buzz[Page: buzz and Repeat]
  Keymap -->|keystrokes| Guard{Dental software in front?}
  Guard -->|yes, live| Injector --> PMS[Dental software]
  Guard -->|no| Pause[Stop listening]
  Keymap -->|practice| Chart[Page: practice chart]
```

In practice mode nothing is typed into other apps; the page shows the keys and fills its own chart.

## Where data lives

- Audio and transcripts: in memory only, never written to disk or logged. Private health data.
- API keys: `.env` (local server) or the OS credential store (Windows Credential Manager / macOS Keychain in the desktop app), never in `settings.json`, never in git, and never sent to the web page or desktop Settings window.
- Profiles: shipped profiles live in `profiles/*.json` (in git); desktop custom profiles live in `settings.json` under `customProfiles`, allowlist-sanitized on load, save, import, and export so no API keys or secrets can ever be stored or exported.

## OS typing boundaries

- **Windows (`SendInput` and `win-helper.ps1`):** Windows requires `SendInput` (or SendKeys over `SendInput` in the PowerShell helper) to deliver plain and modified keystrokes reliably into Win32, MDI, .NET, and browser dental software such as Patterson Eaglesoft (`PostMessage` does not update modifier keyboard state and is ignored by many controls). Because `SendInput` delivers to the active foreground thread, an OS-level focus switch in the split second between PerioKey's final check and Windows dispatching one key cannot be prevented in user-mode Win32. PerioKey mitigates this boundary by verifying the foreground window, exact matched exam/focused ancestor `HWND`, executable file name (`program_match`), physical modifier key state, and Stop signal immediately before every key, and documents this boundary plainly in `docs/office-setup.md`.
- **macOS (`CGEventPostToPid`):** The Tauri desktop backend verifies Accessibility permission (`AXIsProcessTrusted`), frontmost PID, focused `AXFocusedWindow` (`CFEqual`) and title match, hardware modifier flags (`CGEventSourceFlagsState(1)`), and Stop immediately before every key, then posts each key event directly to the matched process ID via `CGEventPostToPid`. Because browser-based PMS tabs share one browser process and window, offices should keep only one patient's chart open. Standalone Node Live typing on macOS stays disabled (`createOsInjector("darwin")` returns `null`).

## Rules the code must follow

See `docs/spec.md` section 5.
