# Task 2 Round 3 findings (`origin/build/007-custom-profiles` at `066ab57`)

Start from `origin/build/007-custom-profiles` (`066ab57`) on a local branch (e.g. `git switch -c build/007-custom-profiles-r4 origin/build/007-custom-profiles`), merge `origin/main` cleanly (`git fetch -q origin && git merge origin/main --no-edit`), fix R3.1 below, prove the new test fails without the fix (CORE-9), append `- R3.1 Important: fixed: ...` (10 to 300 chars) to `docs/findings/build-007-custom-profiles.md`, and push `git push origin HEAD:build/007-custom-profiles` (then detach HEAD).

Important: keep `docs/plans/active/007-pms-profiles.md` at or under 12,288 bytes (do not expand the plan file; put your detailed note in `docs/plans/logs/007-pms-profiles/builder-t2-r3-fix.md`).

## Findings

- **R3.1 [Important]** `src/desktop/settings.ts:587` (`src/desktop/settings-actions.ts`): finishing a Mark verified save can undo a newer profile choice. `commitCheck` currently receives a string `profile` captured before `await deps.save(next)` and passes that stale string to `deps.refreshProfiles(profile)` after `save` resolves. If the user switches the profile dropdown from `clinic` to `generic` while `save` is in flight, the dropdown snaps back to `clinic`.
  - Fix: pass a getter (for example `currentProfile: () => string`) into `commitCheck` (wired to `profileName` in `src/desktop/settings.ts`) and read `deps.currentProfile()` AFTER `await deps.save(next)` when calling `deps.refreshProfiles(deps.currentProfile())`.
  - Test: in `src/desktop/settings-actions.test.ts`, add a test that holds the `save` promise open while `selected` changes from `"clinic"` to `"generic"`, then resolves `save` and asserts that `refreshProfiles` is called with `"generic"` (leaving `"generic"` selected, not reverting to `"clinic"`). Prove this test fails if `currentProfile()` is read before `await deps.save(next)` instead of after (CORE-9).
  - Run `node --test src/desktop/settings-actions.test.ts src/desktop/custom-profiles.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts`, `pnpm run build:desktop`, and `node scripts/merge-pr.mjs --check --fast`. Stamp the code commit `Verified: tests, checks`.
