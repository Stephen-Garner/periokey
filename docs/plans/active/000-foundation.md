---
id: 0
status: parked
depends_on: []
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/parser.test.ts, src/keymap.test.ts, src/injector.test.ts, src/stt.test.ts, src/config.test.ts]
code: [src/parser.ts, src/keymap.ts, src/injector.ts, src/win-helper.ps1, src/stt.ts, src/config.ts, src/server.ts, public/, profiles/]
log: docs/plans/logs/000-foundation.md
invariants: none
risk: high
undo: revert the merge commit, then turn the hooks off with git config --unset core.hooksPath
owns: [AGENTS.md, docs/, scripts/, .githooks/]
proof: the output of node scripts/merge-pr.mjs --check, and a blocked commit and push
---

# 000: Foundation

## Goal

Any new AI thread can open the repo, learn the project and its rules from the files alone, and pick up the next slice, with checks that block rule-breaking changes.

## Done when

- [ ] `AGENTS.md` is filled in (project facts, project rules) with no `<...>` left.
- [ ] `scripts/kit.config.json` names the models and the check commands, and marks the full test command with `"slot": true`.
- [ ] `docs/spec.md` holds what we build and why, with open questions in its last section.
- [ ] `docs/roadmap.md`, `docs/handoff.md`, `docs/architecture.md`, `docs/glossary.md`, and `docs/project-rules.md` are filled in.
- [ ] The test runner's worker limits are set as `docs/agents/ram-rules.md` says, or the project has no test runner.
- [ ] `node scripts/check-plans.mjs` passes, and `node --test scripts/*.test.mjs` passes.
- [ ] `node scripts/merge-pr.mjs --check` passes on this branch.
- [ ] The git hooks are on (`git config core.hooksPath .githooks`): a commit with an em dash in a Markdown file is blocked, and a push straight to `main` is refused.
- [ ] A fresh reviewer on a different model approved the foundation.

## Tasks

1. Fill in the project's own files: `AGENTS.md`, the settings, and the docs.
2. Set the test runner's limits and pick port ranges.
3. Run every check, and prove the hooks block a bad commit and a push to `main`.
4. Blind review by a different model.

## Decision log

## Review

Round 1 (2026-12-04): reviewed 672c649 (Astra changes needed: 1 important provider fallback, 1 nit README; Neon High approve with 4 nits).
Round 2 (2026-12-04): reviewed 7b0e37b (Astra changes needed: 2 important settings read block and partial save form; Neon High approve with 2 nits).
Round 3 (2026-12-04): reviewed b01a344 (Astra and Neon High changes needed: 1 important Rust load_settings_at error handling).
Round 4 (2026-12-04): reviewed f3448c54 (Neon High approve 0/0; Astra changes needed: 2 important, empty file vs missing file and reloadSeq unit test).
Parked per REV-6 on 2026-12-04: PR #1 (61 files, 12 commits) split into clean Slices 001 (core engine and provider safety) and 002 (Tauri v2 desktop app with R4.1 and R4.2 fixed). Reference branch `origin/build/000-tauri-desktop` kept on GitHub.
