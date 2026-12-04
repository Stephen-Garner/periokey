## 2026-12-04 builder: Task 1 Round 1 fix (R1.1)

- R1.1 done: merged `origin/main` (PR #82, `e0416c6`; PR #83) into `build/007-pms-profiles-2`. `README.md` now has the "Other shipped dental software profiles (all unverified)" table listing all 9 new profiles (`open_dental`, `dentrix`, `dentrix_ascend`, `curve_hero`, `denticon`, `softdent`, `practiceworks`, `patterson_fuse`, `tab32`) as unverified (CL-1). Merge had no conflicts.
- No product code changed, so no new test: the fix is a docs merge. Proof is the README table itself (grep for each profile name).

### Handoff

- Files changed: `docs/findings/build-007-pms-profiles-2.md` (R1.1 answer), this note. Everything else comes from the merge of `origin/main`.
- Left: Round 2 review.
- Traps: none.
