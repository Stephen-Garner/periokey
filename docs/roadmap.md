# Roadmap

Every slice in build order, one line each. Status lives in each plan's header, not here.

| # | Slice | Plan |
|---|---|---|
| 000 | Foundation: docs, agent rules, checks, and initial web PerioKey (PR #1 Tauri mega-PR parked per REV-6 and split into 001 and 002/003) | [plan](plans/active/000-foundation.md) |
| 001 | Core shared modules, strict speech-provider safety, and `prev_tooth` support (Task 1 merged via PR #13 and PR #14; Task 2 parked per REV-6 on shared `TASK: 1` and split into 002) | [plan](plans/active/001-core-engine.md) |
| 002 | Runtime-agnostic core engine (`src/engine.ts`, `src/engine.test.ts`), `src/server.ts` wiring, and `src/injector.ts` hotkey-clear and line-routing hardening with the dead-helper `watchHotkey` unit test fixed from day 1 (split from `origin/build/001-core-engine-2`) | [plan](plans/completed/002-engine-runtime.md) |
| 003 | Tauri v2 desktop app shell: no-focus pill, Settings and Practice windows, Windows `SendInput` + PHI-free focus/program check, OS credential store, with R4.1 (missing vs empty settings file) and R4.2 (`reloadSeq` unit test) fixed from day 1 (split from `origin/build/000-tauri-desktop`) | [plan](plans/completed/003-tauri-desktop.md) |
| 004 | Windows CI verification and NSIS installer hardening: `.github/workflows/ci.yml` (`windows-latest` `cargo test` + Tauri NSIS build), `.github/workflows/release.yml`, version sync check across `package.json`/`Cargo.toml`/`tauri.conf.json`, and clean installer/updater metadata | [plan](plans/completed/004-windows-ci.md) |
| 005 | Keymap engine upgrades for Eaglesoft and all dental software: modifier combos (`alt+g`, `ctrl+...`, `shift+...`), function keys (`f1` to `f12`), expanded `ten_to_fifteen` styles (including `plus_then_digit`, `shift_digit`, `alt_digit`, custom 10 to 15 map), comma-separated multi-executable `program_match` for browser PMS (`chrome.exe, msedge.exe`), per-key `verified` flags in `profiles/*.json`, and software-agnostic focus messages | [plan](plans/completed/005-keymap-upgrades.md) |
| 006 | Eaglesoft and office onboarding wizard: PHI-free foreground window/program and Windows admin-elevation (UIPI) detector, 60-second interactive key tester inside Settings (test digits, 10 to 15 styles, bleeding, undo, skip, `prev_tooth` and mark verified locally), and HIPAA BAA acknowledgement gate before Live mode (INV-7) | [plan](plans/completed/006-onboarding-wizard.md) |
| 007 | Multi-software dental PMS profile library and custom profile manager: shipped profiles (every unverified key honestly marked unverified) for Open Dental, Dentrix, Dentrix Ascend, Curve Hero, Denticon, CS SoftDent, Carestream PracticeWorks, Patterson Fuse, and tab32, plus in-app create, duplicate, edit, delete, import, and export custom profiles (stripping all secrets) | |
| 008 | Speech, mic, and foot-pedal hardening: OpenAI and Deepgram reconnect resilience, USB mic hot-swap detection, HIPAA BAA provider guidance in Settings, flexible hotkey and foot-pedal support, and a full-mouth 32-tooth Practice drill | |
| 009 | macOS native desktop focus check and CGEvent key injection (`src-tauri/src/keys.rs` macOS backend + Accessibility permission check, PHI-free) plus macOS `.dmg` CI and release builds | |
| 010 | Full security and spec-compliance dual sweep (Astra + Neon High) across all 5 Hard Rules, complete `docs/invariants.md` coverage, and turnkey Office Deployment Guide (`README.md` and `docs/office-setup.md`) | |
| 011 | On-site Eaglesoft check (blocked on Stephen): confirm 10 to 15 key, bleeding, `prev_tooth`, admin rights, and `.exe` name in a practice patient and update `profiles/eaglesoft.json` | |
| 012 | First live patient chart with a real speech key after a HIPAA BAA is signed (blocked on Stephen) | |
