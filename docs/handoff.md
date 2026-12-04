# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: Slice 001 Task 1 (shared core modules, strict provider safety, `prev_tooth`) is merged on `main` (PR #13, PR #14). Slice 001 is `parked` per REV-6 after Task 2 hit grace round 5/4 on shared `TASK: 1` (Neon High approved 0/0; Astra wanted 1 unit test for the R3.2 dead-helper `watchHotkey` guard).
- Task 2's reviewed code is preserved on `origin/build/001-core-engine-2` (`312dca0`) and split cleanly into Slice 002 (`depends_on: []`). Unplanned roadmap rows are now 003 (Tauri v2 desktop app) through 012.
- Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/001-core-engine-2` (PR #17 closed): ready reference code for Slice 002 (`src/engine.ts`, `src/engine.test.ts`, `src/server.ts`, `src/injector.ts`, `src/injector.test.ts`) needing only the dead-helper `watchHotkey` unit test.
- `origin/build/000-tauri-desktop` (PR #1 closed): reference code for Slice 003 (Tauri v2 desktop app).
- `lead/001-task2-thread` (PR #16): previous head thread's record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 002**: 1-task slice porting `origin/build/001-core-engine-2` (`src/engine.ts`, `src/engine.test.ts`, `src/server.ts`, `src/injector.ts`, `src/injector.test.ts`) AND making the dead-helper `watchHotkey` behavior unit-testable in `src/injector.test.ts` (for example via injectable spawn or a testable `windowsInjectorFromProcess` helper so removing `!dead` fails the test on macOS).
- Update `docs/architecture.md` to list `src/engine.ts` when closing Slice 002, then launch the Slice 003 head agent thread.

## Watch out for
- Always pass a unique single-token `Task: 002-1` (never reuse a bare slice number across tasks and never include spaces/commas) and `Branch: origin/<branch>` in reviewer prompts, and never pipe `receipt.mjs fingerprints` through `head`/`tail`.
- Stop practice test servers by PID only (`kill "$PID"`), never `pkill -f "src/server.ts"`.
- Finished Codex Astra sessions live in `~/.codex/archived_sessions/rollout-*.jsonl`; format receipts with Prettier if needed.
- Keep Slices 003 through 010 focused (1 to 2 tasks, small diffs); stop the loop cleanly once Slice 010 is `done`.
