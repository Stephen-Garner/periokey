# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 007 is `done` and merged on `main` (PR #81 at `0f23216`, PR #87 at `d946274`)** with parallel blind 0/0 approvals from Codex Astra (`docs/receipts/007-1-63580fbc.json`, `docs/receipts/007-2-28660936.json`) and Gemini 4 Neon High, plus all 357 Node tests and desktop bundle builds passing.
- All 7 product invariants (`INV-1` through `INV-7`) in `docs/invariants.md` remain `protected`.
- PerioKey now ships 11 dental PMS profiles (`eaglesoft`, `open_dental`, `dentrix`, `dentrix_ascend`, `curve_hero`, `denticon`, `softdent`, `practiceworks`, `patterson_fuse`, `tab32`, `generic`) with all 9 new profiles honestly unverified (`program_match` omitted, `ten_to_fifteen: "not_set"`, all 8 `verified` flags `false`, documented in `README.md`), plus an in-app desktop custom profile manager (`custom-profiles.ts`, `settings-actions.ts`, `reload.ts`) supporting create, duplicate, edit, two-press delete, import, and export with strict 14-field allowlist secret-stripping and unverified resets.
- Unplanned roadmap rows are now 008 through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed) and `origin/build/001-core-engine-2` (PR #17 closed): historical parked reference branches, superseded by merged Slices 001 to 007.
- `lead/007-thread` (PR #78): Slice 007 head thread record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 008**: Speech, mic, and foot-pedal hardening (OpenAI and Deepgram reconnect resilience, USB mic hot-swap detection, HIPAA BAA provider guidance in Settings, flexible hotkey and foot-pedal support, and a full-mouth 32-tooth Practice drill).

## Watch out for
- Split Slice 008 into 2 focused tasks (e.g. Task 1 speech reconnect resilience, USB mic hot-swap detection, and flexible hotkey/foot-pedal support; Task 2 HIPAA BAA provider guidance in Settings and full-mouth 32-tooth Practice drill + tests) so dual reviews converge within `maxTaskReviewRounds` (4).
- Never log or quote audio, transcripts, or API keys in reconnect or error messages (`INV-3`, `INV-5`), and keep explicit provider selection with zero silent fallback (`INV-5`).
- Watch `planMaxBytes` (12,288 bytes) and `test-changes.mjs` false positives on object keys named `skip:`; always run `node scripts/test-changes.mjs` and `node scripts/receipt.mjs fingerprints origin/<branch>` before starting reviewers.
- Always pass unique single-token `Task: 008-1` / `008-2`, `Branch: origin/<branch>`, and keep `docs/findings/` notes and `docs/weakenings/` reasons <= 300 chars.
- Stop the loop cleanly once Slice 010 is `done` (Slices 011 and 012 are blocked on Stephen).
