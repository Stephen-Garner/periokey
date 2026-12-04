# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: Starter kit 5.5.1 and `cross-spawn` 7.1.2 audit fix merged in PR #7.
- Slice 000 (`000-foundation.md`) is `parked` per REV-6 after PR #1 (61 files, 12 commits) hit `maxTaskReviewRounds` (4/4) with Neon High approving 0/0 and Astra finding 2 small items (R4.1 empty vs missing settings file, R4.2 `reloadSeq` test). Remote branch `origin/build/000-tauri-desktop` is preserved on GitHub as reference.
- Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).
- Full roadmap (Slices 001 to 011) is set: finalize Eaglesoft and Windows installability first (001 to 005), then multi-software PMS profiles, speech/mic hardening, macOS desktop, and full security sweep (006 to 009). Slices 010 and 011 are blocked on Stephen (on-site Eaglesoft check and HIPAA BAA).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed): reference code for Slices 001 and 002.
- `lead/000-loop-launch-thread` (PR #8): this thread's record, merged last.

## Next step
- Plan and build Slice 001 (Core engine extraction, strict provider safety, shared chart/audio/focus modules, and README `prev_tooth` patch), porting cleanly from `origin/build/000-tauri-desktop` with small commits, Claude Opus 5.5 `fastMode: true` builder, and parallel blind reviews from Codex Astra + Gemini 4 Neon `thought_level: "high"`.

## Watch out for
- Finished Codex Astra sessions move to `~/.codex/archived_sessions/rollout-*.jsonl`; pass that path to `node scripts/receipt.mjs make` and run `pnpm exec prettier --write` on the receipt if needed.
- Never run `receipt.mjs fingerprints` on two different refs in one reviewer session.
- Keep Slices 001 through 009 focused (1 to 2 tasks, small diffs) so every PR approves in 1 to 2 rounds.
- Slices 010 and 011 require Stephen on-site / HIPAA BAA; stop the loop cleanly once Slice 009 is `done`.
