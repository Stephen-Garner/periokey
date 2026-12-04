# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 002 is `done` and merged on `main` (PR #21, `c76028d`)** after dual blind approval (0/0, `LEVEL: deep`, `SECURITY: clear`) from Codex Astra (`docs/receipts/002-1-34ff3477.json`) and Gemini 4 Neon High. `src/engine.ts`, `src/engine.test.ts`, `src/server.ts`, `src/injector.ts`, and `src/injector.test.ts` are landed with full tests passing.
- Live typing on macOS is refused (`createOsInjector("darwin")` returns `null`) until Slice 009's native PID-bound `CGEvent` backend lands; Practice mode works on macOS.
- Unplanned roadmap rows are now 003 (Tauri v2 desktop app) through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed): reference code for Slice 003 (Tauri v2 desktop app shell, Rust backend, desktop windows).
- `origin/build/001-core-engine-2` (PR #17 closed): superseded by merged Slice 002 (PR #21).
- `lead/002-thread` (PR #19): Slice 002 head thread record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 003**: Tauri v2 desktop app shell ported from `origin/build/000-tauri-desktop` (no-focus pill, Settings and Practice windows, Windows `SendInput` + PHI-free focus/program check, OS credential store) with R4.1 (missing vs empty settings file) and R4.2 (`reloadSeq` unit test) fixed from day 1.
- Split Slice 003 into 2 to 3 focused tasks (about 10 to 20 files per PR, keeping Rust backend/config separate from desktop HTML/CSS/TS UI) so each task converges cleanly within `maxTaskReviewRounds` (4).

## Watch out for
- Always pass a unique single-token `Task: 003-1` (then `003-2`, etc.), `Branch: origin/<branch>`, and explicitly remind reviewers to run `git fetch -q origin && node scripts/receipt.mjs fingerprints origin/<branch>` once cleanly with full untruncated output.
- Verify every answer line in `docs/findings/<branch>.md` is 10 to 300 chars and matches the PR branch filename before review/merge.
- Run Practice verify checks with `PORT=4318 node src/server.ts` (directly via `node`, not `pnpm start`, so `kill "$PID"` stops Node cleanly; never `pkill`).
- Keep Slices 003 through 010 focused and small; stop the loop cleanly once Slice 010 is `done`.
