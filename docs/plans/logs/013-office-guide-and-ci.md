# 013: Complete invariants coverage, updated README, turnkey Office Deployment Guide, and release action SHA pinning log

## 2026-12-05 builder: Task 1 Turnkey Office Deployment Guide

- (a) Install, done: Windows NSIS `-setup.exe` (`installMode: currentUser`, no admin), macOS `.dmg` (macOS 11+), SmartScreen and Gatekeeper first-run steps for unsigned builds, tray menu and updater, Node `start-periokey.bat` fallback. Checked against `src-tauri/tauri.conf.json` and `src-tauri/src/lib.rs`.
- (b) Keys, done: Windows Credential Manager / macOS Keychain (`src-tauri/src/secrets.rs`), `.env` for Node, failed legacy migration blocks Live (`PLAINTEXT_KEY_WARNING` in `src/desktop/host.ts`, `MIGRATION_ERROR` in `lib.rs`).
- (c) HIPAA, done: per-provider table matching `src/desktop/baa-guidance.ts` (Deepgram paid plans and `mip_opt_out=true`; OpenAI baa@openai.com, ZDR, AI filter only with OpenAI per `src/config.ts`), not-legal-advice line, per-service lock (INV-7) and `PERIOKEY_BAA_ACK`.
- (d) Mic and pedal, done: USB unplug/return notes (`src/desktop/mic-sync.ts`), allowed hotkeys and bare-key ban (`src/hotkey.ts`), `toggle`/`hold`, `capture key / pedal`.
- (e) Windows, done: UIPI, normal `Default` desktop (Node helper check), per-key checks and the `SendInput` focus-race boundary from Slice 010's Decision log (`src-tauri/src/keys.rs`).
- (f) macOS, done: Accessibility (`AXIsProcessTrusted`) and Microphone, `CGEventPostToPid`, Node Live disabled on macOS (`src/engine.ts`).
- (g) Tester and profiles, done: detect, use detected program, mark window & program verified, per-row send test / mark verified / unmark, 8-key cap, CL-1 status of every shipped profile, custom profile new/duplicate/delete/import/export with secrets stripped, checks cleared, and patient-title refusal (`src/desktop/onboarding.ts`, `custom-profiles.ts`, `desktop/settings.html`).
- (h) 32-tooth drill, done. (i) Troubleshooting table, done.
- Proof: docs-only task, so no product test changes; `docs/verify.md` has no section for docs. Ran `node scripts/merge-pr.mjs --check --fast` (result in the commit and report). Zero em dashes (`grep -c` on the file is 0).

Handoff: one new file, `docs/office-setup.md`. Left for Task 2 (lead-only): link the guide from `README.md`, and fix README's line "macOS can run live mode too (for testing in TextEdit)", which no longer matches `src/engine.ts` (Node Live refuses on macOS). Trap: the guide's on-site Eaglesoft facts must change when Slice 014 verifies more keys.

## 2026-12-05 builder: Task 1 Round 1 review fixes

- R1.1, done: `docs/office-setup.md` section 6 now matches `send_checked` in `src-tauri/src/keys.rs` (same pid and focused window via `matching_window`, title match, held modifiers, Stop) and the shipped messages (`ACCESSIBILITY_WARNING` in `src/desktop/onboarding.ts`, the helper error in `src/focus.ts`, Live pause notes in `src/focus.ts` and `src/engine.ts`).
- R1.2, done: troubleshooting row quotes "lost focus after N of M keys" (`src/focus.ts`) and "Stopped after N of M keys" (`src/desktop/onboarding.ts`).
- R1.3, done: section 4 hotkey and pedal steps say to press **save**.
- R1.4, done: troubleshooting row quotes the give-up message from `src/stt.ts`.
- Proof: docs-only, no product tests; answers in `docs/findings/build-013-office-setup.md`; zero em dashes; `node scripts/merge-pr.mjs --check --fast` run before commit.

Handoff: files changed are `docs/office-setup.md`, `docs/findings/build-013-office-setup.md`, and this log. Nothing left for Task 1 beyond Round 2 review.
