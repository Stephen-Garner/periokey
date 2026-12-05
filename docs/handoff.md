# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 011 is `done` and merged on `main` (PR #141 at `136a415`, 541 Node tests passing).** All 10 Area A core runtime security/spec-compliance sweep fixes (`INV-1` through `INV-7`), `src/server.test.ts`, shared `tooth: true` parser/AI tooth-number tagging, and Stop/capture-loss gated `createPageCapture` + `createMicSwitch` recovery received parallel blind approval in Round 3 from Codex Astra (`docs/receipts/011-1-7a48345e.json`, `0/0`, `LEVEL: deep`, `SECURITY: clear`, `CL-1: ok`) and Gemini 4 Neon High (`0 important, 1 nit`, `SECURITY: clear`).
- Slices 002 through 009 and Slice 011 are `done` on `main`; Slices 000, 001, and 010 are `parked` per REV-6. All 7 invariants (`INV-1` through `INV-7`) are `protected`. Automated overnight loop is ON with the 25-minute monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop`, `origin/build/001-core-engine-2`, and `origin/build/010-core-sweep-fixes`: historical parked reference branches superseded by Slices 002 through 011.
- `lead/011-thread` (PR #139): Slice 011 head thread record, merged last.

## Next step
- Open, build, blind-review with a fresh Gemini 4 Neon High subagent (never Codex Astra), merge, and close **Slice 012**: Area B Desktop Rust backend, Windows/macOS injection, `src/win-helper.ps1`/`src/injector.ts`, and Desktop UI sweep fixes from `docs/plans/logs/010-security-sweep-guide/head-t2-sweep-findings.md`, split cleanly into **2 focused tasks** (`012-1`: `src/injector.ts`, `src/win-helper.ps1`, and `src-tauri/src/` Rust fixes including the macOS `CfRef` null-pointer crash fix, mid-phrase exam HWND/`AXFocusedWindow` guard, IPC `window.label()` scoping, recursive secret stripping, and failed-migration surfacing; `012-2`: `src/desktop/` UI guards for patient window titles, inherited verification reset on target change, immediate stop on BAA revocation, plus Neon High's non-blocking Slice 011 R3 nit in `public/app.js` `openChosenMic` checking `mics.current()`).
- Then hand off to **Slice 013** (`docs/invariants.md`, `README.md`, `docs/office-setup.md`, and `.github/workflows/release.yml` action SHA pinning).

## Watch out for
- **Do not stop the loop until Slice 013 is `done`!** Slices 012 and 013 are both unblocked; Slices 014 and 015 wait on Stephen (on-site Eaglesoft check and signed HIPAA BAA). Slice 013 will stop the loop cleanly under stop condition #2.
- Run `cargo fmt --check` and `cargo test --locked` in `src-tauri/` plus `pnpm run build:desktop` and `pnpm test` for Slice 012; remember Windows `SendInput` vs `PostMessage` boundary is already decided in Slice 010's Decision log.
- Use unique single-token `Task: 012-1` and `Task: 012-2`, `Branch: origin/<branch>`, keep `owns` <= 10 non-broad paths and plan <= 12,288 bytes, and keep findings/weakenings notes <= 300 chars.
