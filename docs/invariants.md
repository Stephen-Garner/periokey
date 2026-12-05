# Invariants

Rules that must always be true in this product, such as "a user only sees their own data". Only the head agent edits this file. Stephen adds rows as the product grows. How the file is used: `docs/agents/loop.md`.

Format: kit invariants table, version 1

- **Id:** INV-1, INV-2, and so on. Never reuse or renumber one. A slice plan lists the ids it touches.
- **Check:** the path of the test or script that fails when the rule breaks, or "none yet".
- **State:** `protected` (the check exists and the checker finds its file) or `not yet` (an open gap; the dashboard lists it).

| Id | Rule | Area | Check | State |
|---|---|---|---|---|
| INV-1 | All-or-nothing phrase safety: a rejected or partial phrase types zero keys | src/parser.ts, src/keymap.ts, src/injector.ts, src/win-helper.ps1, src-tauri/src/keys.rs | src/parser.test.ts | protected |
| INV-2 | Fixed-rule parser for clean charting; optional AI output locked strictly to validated chart actions, never free text | src/parser.ts, src/ai-filter.ts, src/chart.ts | src/ai-filter.test.ts | protected |
| INV-3 | Zero PHI persisted or logged: no audio, transcripts, or patient window titles written to disk or console | src/injector.ts, src/win-helper.ps1, src/stt.ts, src/server.ts, src/engine.ts, src/desktop/, src-tauri/src/ | src/injector.test.ts | protected |
| INV-4 | Type only into the matched dental software window and program; stop immediately on focus loss or Stop | src/engine.ts, src/injector.ts, src/win-helper.ps1, src/keymap.ts, src/server.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs | src/injector.test.ts | protected |
| INV-5 | API keys never stored in plain-text settings or git; explicit speech service never falls back to an unchosen provider | src/config.ts, src/stt.ts, src/desktop/host.ts, src-tauri/src/secrets.rs, src-tauri/src/lib.rs | src/config.test.ts | protected |
| INV-6 | Unverified dental software keys stay marked unverified and cannot run silently in Live mode | profiles/, src/keymap.ts, src/engine.ts, src/desktop/onboarding.ts, src/desktop/custom-profiles.ts | src/keymap.test.ts | protected |
| INV-7 | Live mode requires explicit HIPAA BAA acknowledgement before sending real patient audio | src/config.ts, src/engine.ts, src/desktop/pill.ts, src/desktop/settings.ts, src/desktop/baa-guidance.ts | src/engine.test.ts | protected |

## Full protecting test coverage

Each row above names one primary check file for the kit rule checker. The complete set of Node and Rust test suites protecting each invariant is:

- **INV-1 (All-or-nothing phrase safety):** `src/parser.test.ts`, `src/keymap.test.ts`, `src/engine.test.ts`, `src/injector.test.ts`, `src/win-helper.ps1` (`-SelfTest` on Windows CI), and Rust unit tests in `src-tauri/src/keys.rs`.
- **INV-2 (Fixed-rule parser and strictly bounded optional AI actions):** `src/ai-filter.test.ts`, `src/parser.test.ts`, `src/chart.test.ts`, and `src/engine.test.ts`.
- **INV-3 (Zero PHI persisted or logged):** `src/injector.test.ts`, `src/engine.test.ts`, `src/stt.test.ts`, `src/server.test.ts`, `src/desktop/custom-profiles.test.ts`, `src/desktop/onboarding.test.ts`, `src/desktop/save-form.test.ts`, `src/desktop/host.test.ts`, and Rust unit tests in `src-tauri/src/keys.rs`, `src-tauri/src/secrets.rs`, and `src-tauri/src/lib.rs`.
- **INV-4 (Matched dental software window/program targeting and immediate Stop/focus-loss abort):** `src/injector.test.ts`, `src/engine.test.ts`, `src/keymap.test.ts`, `src/server.test.ts`, `src/desktop/onboarding.test.ts`, `src/desktop/host.test.ts`, `src/win-helper.ps1` (`-SelfTest` on Windows CI), and Rust unit tests in `src-tauri/src/keys.rs` and `src-tauri/src/lib.rs`.
- **INV-5 (No plain-text API keys and no silent speech-provider fallback):** `src/config.test.ts`, `src/engine.test.ts`, `src/stt.test.ts`, `src/server.test.ts`, `src/desktop/host.test.ts`, `src/desktop/custom-profiles.test.ts`, `src/desktop/save-form.test.ts`, `src/desktop/reload.test.ts`, and Rust unit tests in `src-tauri/src/secrets.rs` and `src-tauri/src/lib.rs`.
- **INV-6 (Unverified dental software keys stay marked unverified and refused in Live mode):** `src/keymap.test.ts`, `src/engine.test.ts`, `src/desktop/onboarding.test.ts`, `src/desktop/custom-profiles.test.ts`, `src/desktop/save-form.test.ts`, and `src/desktop/host.test.ts`.
- **INV-7 (Explicit per-provider HIPAA BAA acknowledgement before Live audio):** `src/engine.test.ts`, `src/config.test.ts`, `src/desktop/baa-guidance.test.ts`, `src/desktop/save-form.test.ts`, `src/desktop/host.test.ts`, and `src/desktop/reload.test.ts`.
