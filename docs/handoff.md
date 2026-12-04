# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: Slice 001 (`docs/plans/active/001-core-engine.md`) is `in_progress` with Task 1 merged on `main` via PR #13 (dual-approved by Codex Astra receipt `1-25a575cc.json` and Gemini 4 Neon High) and PR #14 (`README.md` `prev_tooth` unverified note).
- Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).
- Handed off early after Task 1 per the 2-code-PR odometer (`node scripts/slice.mjs handoff --show` holds the relay baton).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed): reference code for Slice 001 Task 2 (`src/engine.ts`, `src/engine.test.ts`, `src/server.ts`) and Slice 002.
- `lead/001-thread` (PR #11): previous head thread's record, merged last.

## Next step
- Run `node scripts/slice.mjs handoff --show`, then build, dual-review (Codex Astra + Gemini 4 Neon High), and merge Slice 001 Task 2 (`build/001-core-engine-2`): extract `src/engine.ts` + `src/engine.test.ts` (including `config.providerInvalid` refusal alongside `config.keyMissing`) and wire `src/server.ts` to `createEngine`.
- Close Slice 001 (check off final boxes, update `docs/architecture.md`, move plan to `completed/`, update roadmap link) and launch the Slice 002 head agent thread.

## Watch out for
- Pass `Branch: origin/<branch>` in reviewer prompts and never pipe `receipt.mjs fingerprints` through `head`/`tail` so all commit and weakening hashes appear in the receipt.
- Finished Codex Astra sessions may live in `~/.codex/sessions/...` or `~/.codex/archived_sessions/rollout-*.jsonl`; format receipts with Prettier if needed.
- Task 2 must treat `config.providerInvalid` identically to `config.keyMissing` in `src/engine.ts` (`startListening` and `providerFor`) and test it in `src/engine.test.ts`.
- Keep Slices 002 through 009 focused (1 to 2 tasks, small diffs); stop the loop cleanly once Slice 009 is `done`.
