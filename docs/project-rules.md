# Project Rules

Rules, traps, and procedures only this project has. Anything this project does differently from `docs/agents/` goes here. Only the head agent edits it. Every role reads it.

## Known traps

- 2026-12-04: **Codex archives delegated session records on completion.** Finished Codex Astra review sessions move from `~/.codex/sessions/...` to `~/.codex/archived_sessions/rollout-*.jsonl`. Always pass the `~/.codex/archived_sessions/` path to `node scripts/receipt.mjs make` so the path still exists when `scripts/merge-pr.mjs` re-verifies receipts.
- 2026-12-04: **Prettier formatting on review receipts.** After `node scripts/receipt.mjs make`, run `pnpm exec prettier --write docs/receipts/<file>.json` if the pre-commit format hook reports style differences.
- 2026-12-04: **Single untruncated `receipt.mjs fingerprints` call per reviewer session.** Pass `Branch: origin/<branch>` in reviewer prompts so reviewers run `git fetch -q origin && node scripts/receipt.mjs fingerprints origin/<branch>` once cleanly with full output (never piped through `head` or `tail`, and never run on a second ref afterwards), so the receipt captures every code commit and weakening hash on the PR branch.
- 2026-12-04: **Stamp product-code commits with `Verified:`.** Builders should end their product-code commit message with `Verified: ran, tests, checks` (or `Verified: tests, checks` when UI wasn't run) after running the `docs/verify.md` recipe and tests, so `verifiedStamp` passes cleanly at merge.
- 2026-12-04: **Keep slices and PRs small and single-purpose.** Split large multi-subsystem features into separate slices (1 to 2 tasks, about 5 to 20 files per PR) so reviews converge within `maxTaskReviewRounds` (4) without patch-on-patch spirals (REV-6).
- 2026-12-04: **Use unique single-token `Task: <slice>-<task>` IDs in reviewer prompts.** Always include a single-token `Task:` line per task (for example `Task: 002-1`, `Task: 002-2`; never spaces or commas, which `scripts/receipt.mjs` declines, and never reuse the bare slice number across multiple tasks, which collapses their `maxTaskReviewRounds` budgets into one counter).
- 2026-12-04: **Stop test servers by PID only, never `pkill`.** When running the `docs/verify.md` practice server, record `$!` and run `kill "$PID"` when done; never run `pkill -f "src/server.ts"`, which kills other threads' PerioKey servers too.

## Differences from the standard guides

- 2026-11-24: **The head agent never fixes review findings itself.** Every fix, however small, goes to a fresh builder. Why: the head agent's model must never review or write code its own reviewer checks (CORE-5).
- 2026-12-04: **Builder and dual-reviewer models (per Stephen).** Builders run on `claudeAgent` / `claude-opus-5-5` with `options: { fastMode: true }`. Every code PR receives parallel blind reviews from BOTH `codex` / `gpt-6.2-astra` (official kit receipt and plan header `reviewer: "codex/gpt-6.2-astra"`) AND `antigravity` / `gemini-4-neon` with `options: { thought_level: "high" }`. Because the head agent never edits code on build branches, neither reviewer model ever writes code on the branch (CORE-5).
- 2026-11-24: **No real dental software for agents.** Agents test in practice mode, with unit/Rust tests, and on Windows CI (`windows-latest`). Real Eaglesoft typing is checked by a person on-site (README, "At the dental office").
- 2026-12-04: **Scheduled loop monitor (per Stephen).** An automated T3 Code scheduled task monitors the loop every 25 minutes under the strict stop and recovery caps in `docs/decisions/003-loop-monitoring.md`.

## Project procedures

- **Changing a profile key.** Change the JSON in `profiles/`, add or update the matching test in `src/keymap.test.ts`, keep unverified keys marked unverified, and note in the plan log who checked any verified key in the real software and when.
