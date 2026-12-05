# Project Rules

Rules, traps, and procedures only this project has. Anything this project does differently from `docs/agents/` goes here. Only the head agent edits it. Every role reads it.

## Known traps

- 2026-12-04: **Neon-only review flow (no Codex Astra, no `receipt.mjs make`).** Per Stephen, never launch Codex Astra (`codex` / `gpt-6.2-astra`) to review code. Because `scripts/receipt.mjs make` only parses Codex/Claude JSONL session logs (not Antigravity transcripts), do not run `receipt.mjs make` for Neon reviews. Every blind Neon High reviewer still runs `git fetch -q origin && node scripts/receipt.mjs fingerprints origin/<branch>` once cleanly (never piped through `head` or `tail`) and returns the full structured reply (`VERDICT:`, `TASK:`, `COUNT:`, `LEVEL:`, `SECURITY:`, `CHECKLIST`, and weakening/protected-test rulings); the head agent records each round in the plan's `## Review` section.
- 2026-12-04: **Stamp product-code commits with `Verified:`.** Builders should end their product-code commit message with `Verified: ran, tests, checks` (or `Verified: tests, checks` when UI wasn't run) after running the `docs/verify.md` recipe and tests, so `verifiedStamp` passes cleanly at merge.
- 2026-12-04: **Keep slices and PRs small and single-purpose.** Split large multi-subsystem features into separate slices (1 to 2 tasks, about 5 to 20 files per PR) so reviews converge within `maxTaskReviewRounds` (4) without patch-on-patch spirals (REV-6).
- 2026-12-04: **Use unique single-token `Task: <slice>-<task>` IDs in reviewer prompts.** Always include a single-token `Task:` line per task (for example `Task: 002-1`, `Task: 002-2`; never spaces or commas, which `scripts/receipt.mjs` declines, and never reuse the bare slice number across multiple tasks, which collapses their `maxTaskReviewRounds` budgets into one counter).
- 2026-12-04: **Stop test servers by PID only, never `pkill`.** When running the `docs/verify.md` practice server, record `$!` and run `kill "$PID"` when done; never run `pkill -f "src/server.ts"`, which kills other threads' PerioKey servers too.

## Differences from the standard guides

- 2026-11-24: **The head agent never fixes review findings itself.** Every fix, however small, goes to a fresh builder. Why: the head agent's model must never review or write code its own reviewer checks (CORE-5).
- 2026-12-04: **Builder and Neon-only reviewer models (per Stephen).** Builders run on `claudeAgent` / `claude-opus-5-5` with `options: { fastMode: true }`. Every code PR is blind-reviewed ONLY by a fresh subagent of `antigravity` / `gemini-4-neon` with `options: { thought_level: "high" }` (plan header `reviewer: "antigravity/gemini-4-neon"`). Never launch Codex Astra (`codex` / `gpt-6.2-astra`) to review code. Because the head agent never edits code on build branches, the reviewer never checks code written by its own model (CORE-5). In `scripts/kit.config.json`, `models.headAgent` is `[]` and `features.testReasons` is `"observe"` so kit checks allow Neon-only reviews without Codex/Claude session receipts.
- 2026-11-24: **No real dental software for agents.** Agents test in practice mode, with unit/Rust tests, and on Windows CI (`windows-latest`). Real Eaglesoft typing is checked by a person on-site (README, "At the dental office").
- 2026-12-04: **Scheduled loop monitor (per Stephen).** An automated T3 Code scheduled task monitors the loop every 25 minutes under the strict stop and recovery caps in `docs/decisions/003-loop-monitoring.md`.

## Project procedures

- **Changing a profile key.** Change the JSON in `profiles/`, add or update the matching test in `src/keymap.test.ts`, keep unverified keys marked unverified, and note in the plan log who checked any verified key in the real software and when.
