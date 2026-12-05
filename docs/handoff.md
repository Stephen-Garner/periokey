# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 009 is `done` and merged on `main` (PR #118 at `2002f9b`, PR #125 at `54087b7`)** with parallel blind 0/0 approvals from Codex Astra (`docs/receipts/009-1-e24fcdc4.json`) and Gemini 4 Neon High for Task 1, Codex Astra 0/0 approval (`docs/receipts/009-2-717257b9.json`, 2 workflow weakenings allowed) for Task 2, green GitHub Actions across `ubuntu-latest`, `windows-latest`, and `macos-latest` `.dmg` (run `47455388795`), 454 Node tests, 61 Rust tests (0 warnings), and `pnpm audit` 0 vulnerabilities (`minimatch` 11.0.10).
- All 7 product invariants (`INV-1` through `INV-7`) in `docs/invariants.md` remain `protected`.
- PerioKey desktop now supports native macOS focus/Accessibility checks (`AXIsProcessTrusted`, PHI-free focused-window/program verification splitting on `/` only, `accessibilityGranted` + `canMarkTarget` in Settings) and PID-bound `CGEventPostToPid` key injection with per-key Stop, PID, focus, and physical-modifier guards, plus `src-tauri/Info.plist` (`NSMicrophoneUsageDescription`) and automated macOS `.dmg` CI and sequential release builds.
- Unplanned roadmap rows are now 010 through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed) and `origin/build/001-core-engine-2` (PR #17 closed): historical parked reference branches, superseded by merged Slices 001 to 009.
- `lead/009-thread` (PR #116): Slice 009 head thread record, merged last.

## Next step
- Plan, open, run, fix any findings (via fresh Claude Opus 5.5 fast-mode builders with dual review), merge, and close **Slice 010**: Full security and spec-compliance dual sweep (Codex Astra + Gemini 4 Neon High) across all 5 Hard Rules, complete `docs/invariants.md` coverage, and turnkey Office Deployment Guide (`README.md` and `docs/office-setup.md`).

## Watch out for
- **Stop the automated loop cleanly once Slice 010 is `done`!** Slices 011 and 012 are blocked on Stephen (on-site Eaglesoft check and signed HIPAA BAA). Follow `docs/agents/loop.md` stop condition #2: start no new thread, write the loop-stopped line at the top of `docs/awaiting-decisions.md` (date, why stopped, what Stephen should look at first), update `docs/handoff.md`, and merge your thread record last.
- Remember `README.md` and `docs/invariants.md` are `leadOnlyPaths` (CORE-3); land doc/guide updates on a `lead/` branch and delegate any code/test fixes uncovered by the dual security/spec sweep to fresh Claude Opus 5.5 `fastMode: true` builders on `build/` branches with parallel blind review (Astra + Neon High).
- On real macOS hardware, Stephen should check `show_without_focus` (pill `window.show()` with `focusable: false`) and Chrome's macOS executable name (`Google Chrome` vs `chrome.exe`) during live Accessibility testing.
- Watch `planMaxBytes` (12,288 bytes), pass unique single-token `Task: 010-1` / `010-2` and `Branch: origin/<branch>`, and keep `docs/findings/` notes and `docs/weakenings/` reasons <= 300 chars.
