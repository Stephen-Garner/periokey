# Project Rules

Rules, traps, and procedures only this project has. Anything this project does differently from `docs/agents/` goes here. Only the head agent edits it. Every role reads it.

## Known traps

- **Blind review.** This project has `features.reviewReceipts` off. Every blind Neon reviewer still runs `git fetch -q origin && node scripts/receipt.mjs fingerprints origin/<branch>` once cleanly (never piped through `head` or `tail`) and returns the full structured reply (`VERDICT:`, `TASK:`, `COUNT:`, `LEVEL:`, `SECURITY:`, `CHECKLIST`, and weakening/protected-test rulings); the head agent records each round in the plan's `## Review` section.
- 2026-12-04: **Stamp product-code commits with `Verified:`.** Builders should end their product-code commit message with `Verified: ran, tests, checks` (or `Verified: tests, checks` when UI wasn't run) after running the `docs/verify.md` recipe and tests, so `verifiedStamp` passes cleanly at merge.
- 2026-12-04: **Keep slices and PRs small and single-purpose.** Split large multi-subsystem features into separate slices (1 to 2 tasks, about 5 to 20 files per PR) so reviews converge within `maxTaskReviewRounds` (4) without patch-on-patch spirals (REV-6).
- 2026-12-04: **Use unique single-token `Task: <slice>-<task>` IDs in reviewer prompts.** Always include a single-token `Task:` line per task (for example `Task: 002-1`, `Task: 002-2`; never spaces or commas, which `scripts/receipt.mjs` declines, and never reuse the bare slice number across multiple tasks, which collapses their `maxTaskReviewRounds` budgets into one counter).
- 2026-12-04: **Stop test servers by PID only, never `pkill`.** When running the `docs/verify.md` practice server, record `$!` and run `kill "$PID"` when done; never run `pkill -f "src/server.ts"`, which kills other threads' PerioKey servers too.

## Differences from the standard guides

- 2026-11-24: **The head agent never fixes review findings itself.** Every fix, however small, goes to a fresh builder. Why: the head agent's model must never review or write code its own reviewer checks (CORE-5).
- Build with `codex/gpt-6.3-astra` (`reasoningEffort: "high"`, `serviceTier: "priority"`). Review blind in a fresh `antigravity/gemini-4-neon` thread (`thought_level: "high"` or `"xhigh"`). Neon coordinates at high effort. Astra is the backup. The head agent never edits code on builder branches. Send every fix to a fresh Astra builder. Keep `features.testReasons` in `"observe"` mode.
- **Any model may review (Stephen, 2026-12-30, kit 5.6.0).** The rule checker no longer refuses the same model for building and reviewing. The model pair above stays the default here, and so does its rule on who fixes findings, which comes before the general one in `docs/agents/reviews.md`. Name another reviewer in a plan only when Stephen asks for it, always in a separate fresh session (REV-2).
- 2026-11-24: **No real dental software for agents.** Agents test in practice mode, with unit/Rust tests, and on Windows CI (`windows-latest`). Real Eaglesoft typing is checked by a person on-site (README, "At the dental office").
- 2026-12-04: **Scheduled loop monitor (per Stephen).** An automated T3 Code scheduled task monitors the loop every 25 minutes under the strict stop and recovery caps in `docs/decisions/003-loop-monitoring.md`.

## Project procedures

- **Changing a profile key.** Change the JSON in `profiles/`, add or update the matching test in `src/keymap.test.ts`, keep unverified keys marked unverified, and note in the plan log who checked any verified key in the real software and when.
