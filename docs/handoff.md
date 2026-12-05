# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 012 is built, CI-green, and blind-approved by Gemini 4 Neon High across both tasks, waiting ONLY on Stephen to merge PR #153 (`lead/neon-only-review`).**
  - **PR #150 (`012-1`, `build/012-rust-injection-fixes` at `b518820`)**: Round 2 approved `0/0` by Gemini 4 Neon High (`LEVEL: deep`, `SECURITY: clear`, weakening allowed); all 3 CI jobs (`CI/checks`, `CI/macos-desktop`, `CI/windows-desktop` with 77 Windows Rust tests + `-SelfTest`) green.
  - **PR #156 (`012-2`, `build/012-desktop-ui-fixes` at `9583b44`)**: Round 1 approved `0 important, 1 nit` by Gemini 4 Neon High (`LEVEL: standard`, `SECURITY: clear`, all 7 weakenings allowed); all 3 CI jobs green.
- PR #154 (Neon-only docs/rules) is merged on `main`. PR #153 (`scripts/kit.config.json`: `models.reviewer: "antigravity/gemini-4-neon"`, `models.headAgent: []`, `features.testReasons: "observe"`) waits on Stephen to merge on GitHub because `origin/main` still has `features.testReasons: true` requiring a Codex/Claude JSONL receipt.
- Slices 002 through 009 and Slice 011 are `done`; Slices 000, 001, and 010 are `parked`. All 7 invariants (`INV-1` through `INV-7`) are `protected`. Automated loop is ON.

## Open branches
- `lead/neon-only-review` (PR #153): waiting on Stephen to merge on GitHub.
- `build/012-rust-injection-fixes` (PR #150) and `build/012-desktop-ui-fixes` (PR #156): approved, CI-green, ready to merge via `merge-pr.mjs` right after PR #153 merges.
- `lead/012-thread` (PR #148): Slice 012 head draft thread record (stays open until Slice 012 closes and hands off to Slice 013).
- `origin/build/000-tauri-desktop`, `origin/build/001-core-engine-2`, `origin/build/010-core-sweep-fixes`: historical parked reference branches.

## Next step
- As soon as Stephen merges **PR #153**, merge **PR #150** (`node scripts/merge-pr.mjs 150 --wait 240 --no-clean`), then merge **PR #156** (`node scripts/merge-pr.mjs 156 --wait 240 --no-clean`), close **Slice 012** (updating `reviewer: "antigravity/gemini-4-neon"` on the plan), and hand off to **Slice 013** (`docs/invariants.md`, `README.md`, `docs/office-setup.md`, and `.github/workflows/release.yml` SHA pinning).

## Watch out for
- Never use Codex Astra (`gpt-6.2-astra`) for code reviews; use ONLY fresh blind Gemini 4 Neon High subagents (`AGENTS.md`, `docs/project-rules.md`).
- Do not stop the loop until Slice 013 is `done`; Slice 013 will stop the loop cleanly under stop condition #2 (Slices 014 and 015 wait on Stephen).
