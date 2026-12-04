# Head note: Task 2 pre-review weakening reasons (from origin/build/007-custom-profiles at 9540ccf)

During head-agent fast checks against `origin/main`, `node scripts/test-changes.mjs` reported 3 weakenings on `origin/build/007-custom-profiles` with no reason lines yet:

1. `src/desktop/host.test.ts`: `test-skipped` (`skip: "right",` in a custom profile fixture and added import `activeProfile,`)
2. `src/desktop/onboarding.test.ts`: `test-skipped` (`skip: "right",` in a custom profile fixture and top-level helper `const clinicProfile = {`)
3. `src/desktop/save-form.test.ts`: `test-skipped` (`skip: "right",` in custom profile fixtures and top-level helper `const clinic = {`)

(Note: `skip: "right"` is a dental profile key field, not a skipped test, and all existing tests and assertions remain untouched.)

## What to do

1. Start from `origin/build/007-custom-profiles` (`9540ccf`) on a local branch (e.g. `git switch -c build/007-custom-profiles-w origin/build/007-custom-profiles`, since `build/007-custom-profiles` is checked out in an earlier worktree).
2. Create `docs/weakenings/build-007-custom-profiles.md` with one plain sentence (<= 300 chars) for each of `src/desktop/host.test.ts`, `src/desktop/onboarding.test.ts`, and `src/desktop/save-form.test.ts` explaining that `skip: "right"` is the dental profile key field in new custom-profile fixtures and no existing test was skipped or changed.
3. Verify `node scripts/test-changes.mjs` (compare against `origin/main` and confirm all 3 show a reason line with zero "no reason line yet" lines; note that `test-changes.mjs` uses the local branch name, so double-check `docs/weakenings/build-007-custom-profiles.md` matches the exact paths and format), run `node --test src/desktop/custom-profiles.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts`, and `pnpm run build:desktop`.
4. Commit and push `git push origin HEAD:build/007-custom-profiles`, then detach HEAD.
