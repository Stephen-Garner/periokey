## 2026-12-04 builder: Task 2 Round 1 fixes (R1.1 to R1.6)

- R1.1 done: `keptFromEdit` (`src/desktop/save-form.ts`) saves a blank `window_match` or `program_match` on a custom profile as `""`, so the target moves and every check clears (`INV-4`, `INV-6`). Tests: `save-form.test.ts`, "clearing window_match/program_match ... saves it empty" and "Mark verified after clearing ...". All 4 fail with the fix removed.
- R1.2 done: new `createPendingProfile` in `src/desktop/reload.ts`, used by `pill.ts`. A pick of a known profile clears an older pending pick. Test: `reload.test.ts`, "a newer pick of a known profile beats an older pick that waits on a reload" (fails with the fix removed), plus one test that a pending pick still applies.
- R1.3 done: `keptFromEdit` checks `isShippedProfile`, and a custom profile's own checks drop any field a saved edit already moved; a moved target sets key checks to false. Tests: `save-form.test.ts`, 4 "does not re-mark ..." tests for Save and Mark verified. All 4 fail with the filter removed.
- R1.4 done: `settings.ts` resets the delete button text when disarming.
- R1.5 done: `saveCheck` calls `fillProfiles(profileName())`.
- R1.6 done: `duplicateProfile` trims the default label stem to `LABEL_MAX - 5`. Test: `custom-profiles.test.ts`, "duplicate of a custom profile with a long label still fits the label limit" (fails with the fix removed).
- Runs: `node --test` on `save-form`, `custom-profiles`, `reload`, `onboarding`, `host`, `settings-state` test files: all pass (30, 11, 5, 32, 35, 4). `docs/verify.md` has no section for the desktop Settings window, so the commit is stamped `Verified: tests, checks`; R1.4 and R1.5 are UI lines with no automated test.

### Handoff

- Files changed: `src/desktop/save-form.ts` (R1.1, R1.3), `src/desktop/reload.ts` and `pill.ts` (R1.2), `settings.ts` (R1.4, R1.5), `custom-profiles.ts` (R1.6), the matching test files, `docs/findings/build-007-custom-profiles.md`, a new reason line in `docs/weakenings/build-007-custom-profiles.md` (the `reload.test.ts` import line), the plan Decision log, this note.
- Left: Round 2 review.
- Traps: the work was done on local branch `build/007-custom-profiles-r2` (the real branch is checked out in another worktree), so `merge-pr.mjs --check --fast` run locally looks for `docs/weakenings/build-007-custom-profiles-r2.md`; on the pushed branch the reason file is `build-007-custom-profiles.md`.
