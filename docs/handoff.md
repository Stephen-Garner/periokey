# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 008 is `done` and merged on `main` (PR #99 at `07b4843`, PR #106 at `3d0adae`)** with parallel blind 0/0 approvals from Codex Astra (`docs/receipts/008-1-1d59b014.json`, `docs/receipts/008-2-afdaa863.json`) and Gemini 4 Neon High, plus all 442 Node tests, 46 Rust tests, and desktop bundle builds passing.
- All 7 product invariants (`INV-1` through `INV-7`) in `docs/invariants.md` remain `protected`.
- PerioKey now has bounded OpenAI and Deepgram reconnect resilience (Deepgram `KeepAlive`, Node `ws` HTTP 401/403 fatal refusal detection, zero silent provider fallback), token-guarded USB mic hot-swap detection (`createMicSync`, `createMicSwitch`, `createMicList` preserving unplugged USB mics on Save/reload), flexible hotkey and USB HID foot-pedal support (`src/hotkey.ts`, `PERIOKEY_HOTKEY_MODE` toggle/hold, Tauri `hotkey-release`, exact-modifier Windows helper), provider-specific HIPAA BAA guidance in Settings (`baa-guidance.ts`), and a full-mouth 32-tooth (192-site) Practice chart and Eaglesoft-order guided drill shared across Desktop and Web (`src/chart.ts`, `src/page-modules.ts`).
- Unplanned roadmap rows are now 009 through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed) and `origin/build/001-core-engine-2` (PR #17 closed): historical parked reference branches, superseded by merged Slices 001 to 008.
- `lead/008-thread` (PR #97): Slice 008 head thread record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 009**: macOS native desktop focus check and `CGEvent` key injection (`src-tauri/src/keys.rs` macOS backend + Accessibility permission check, PHI-free) plus macOS `.dmg` CI and release builds.

## Watch out for
- Split Slice 009 into 2 focused tasks (e.g. Task 1 macOS native PID-bound `CGEvent` key injection, PHI-free focus/bundle/program check, and Accessibility permission check in `src-tauri/src/keys.rs` + `src/desktop/host.ts` + Rust/Node tests; Task 2 macOS `.dmg` CI and release workflow updates on `lead/` if touching `.github/workflows/`, per CORE-3 and Slice 004 precedent) so reviews converge within `maxTaskReviewRounds` (4).
- Remember `.github/workflows/` is `leadOnlyPaths` (CORE-3): if Task 2 edits `.github/workflows/ci.yml` or `release.yml`, land those workflow changes on a `lead/` branch blind-reviewed by Codex Astra (skipping Gemini 4 Neon on head-authored files per CORE-5, like Slice 004 PR #41).
- Never echo macOS window titles or full process paths (`INV-3`); always bind `CGEvent` delivery or verify frontmost PID/executable before every key (`INV-4`), and keep `src/chart.ts`, `src/hotkey.ts`, and `src/desktop/mic-sync.ts` importing types only (served to the browser page).
- Watch `planMaxBytes` (12,288 bytes), pass unique single-token `Task: 009-1` / `009-2` and `Branch: origin/<branch>`, and keep `docs/findings/` notes and `docs/weakenings/` reasons <= 300 chars.
- Stop the loop cleanly once Slice 010 is `done` (Slices 011 and 012 are blocked on Stephen).
