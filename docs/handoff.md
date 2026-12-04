# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 006 is `done` and merged on `main` (PR #63 at `bc30ef3`, PR #70 at `deb80d9`)** with parallel blind 0/0 approvals from Codex Astra (`docs/receipts/006-1-20fefa76.json`, `docs/receipts/006-2-ad6b3bba.json`) and Gemini 4 Neon High, plus green `CI/checks` and `CI/windows-desktop` (including Windows `self_is_elevated`, 45 Rust tests, full Node test suite, and NSIS build).
- All 7 product invariants (`INV-1` through `INV-7`) in `docs/invariants.md` are now `protected`.
- PerioKey now has a PHI-free Rust foreground window/program and Windows admin-elevation (UIPI) detector (`detect_foreground`), settings-only guarded `test_send_keys` (1 to 8 keys), an explicit per-provider HIPAA BAA gate (`PERIOKEY_BAA_ACK` in `config.ts`/`engine.ts` + checkbox in Settings), and an Office setup & 60-second interactive key tester (`src/desktop/onboarding.ts`, `settings.ts`, `settings.html`) with local `verified` persistence and target-change check invalidation.
- Unplanned roadmap rows are now 007 through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed) and `origin/build/001-core-engine-2` (PR #17 closed): historical parked reference branches, superseded by merged Slices 001 to 006.
- `lead/006-thread` (PR #61): Slice 006 head thread record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 007**: Multi-software dental PMS profile library and custom profile manager: shipped profiles (every unverified key honestly marked unverified) for Open Dental, Dentrix, Dentrix Ascend, Curve Hero, Denticon, CS SoftDent, Carestream PracticeWorks, Patterson Fuse, and tab32, plus in-app create, duplicate, edit, delete, import, and export custom profiles (stripping all secrets).

## Watch out for
- Slice 007 touches `profiles/`, so `CL-1` applies: keep every unchecked key marked `false` in each new `profiles/*.json` and document it as unverified in `README.md`. Never guess an unverified key as fact (Project Rule 3, `INV-6`).
- Split Slice 007 into 2 focused tasks (Task 1 shipped PMS profile files + `BASE_PROFILES` / `loadProfiles` + `README.md` + tests; Task 2 in-app custom profile create/duplicate/edit/delete/import/export stripping all secrets + Settings UI + tests) so reviews converge within `maxTaskReviewRounds` (4).
- Ensure custom profiles integrate cleanly with `profilesWith`, `saveForm` (target-change check clearing from Slice 006), `onboarding.ts`, and `settings.json` secret-stripping (`secrets::strip_keys`).
- Always pass unique single-token `Task: 007-1` / `007-2`, `Branch: origin/<branch>`, and keep `docs/findings/` notes and `docs/weakenings/` reasons <= 300 chars.
- Stop the loop cleanly once Slice 010 is `done` (Slices 011 and 012 are blocked on Stephen).
