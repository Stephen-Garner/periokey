# Task 1 Round 1 findings (`origin/build/007-pms-profiles-2` at `1016cd9`)

- **R1.1 [Important]** `README.md:124`, missing verification notice on the PR branch. `origin/build/007-pms-profiles-2` branched off `origin/main` before PR #82 (`e0416c6`) landed the `README.md` table listing all 9 new shipped dental PMS profiles as unverified (`CL-1`).

## How to fix

1. Start from `origin/build/007-pms-profiles-2` (`1016cd9`) on a local branch (e.g. `git switch -c build/007-pms-profiles-2-r2 origin/build/007-pms-profiles-2`, since `build/007-pms-profiles-2` is checked out in an earlier worktree).
2. Run `git fetch -q origin && git merge origin/main --no-edit` so the branch inherits `README.md` from PR #82 (`e0416c6`) and `docs/receipts/007-1-1f513156.json`. Confirm `README.md` lists all 9 new profiles (`open_dental`, `dentrix`, `dentrix_ascend`, `curve_hero`, `denticon`, `softdent`, `practiceworks`, `patterson_fuse`, `tab32`) as unverified (`CL-1`).
3. Create `docs/findings/build-007-pms-profiles-2.md` with:
   `- R1.1 Important: fixed: merged origin/main (PR #82), which lists all 9 new PMS profiles as unverified in README.md (CL-1).`
   (Keep the note under 300 characters.)
4. Run `node --test src/keymap.test.ts src/desktop/host.test.ts`, `pnpm run build:desktop`, and `node scripts/merge-pr.mjs --check --fast` (or verify all checks pass).
5. Commit with `Verified: tests, checks` and push `git push origin HEAD:build/007-pms-profiles-2` to update PR #81.
