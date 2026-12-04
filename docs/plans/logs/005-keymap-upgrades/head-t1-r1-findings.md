# Slice 005 Task 1 (`005-1`) Round 1 Review Findings

Reviewed commit: `5e59144` (`origin/build/005-keymap-engine`, PR #45)
Official receipt: `docs/receipts/005-1-192a2c76.json` (Codex Astra: `changes needed`, 2 important, 0 nit; Gemini 4 Neon High: `approve`, 0 important, 1 nit matching R1.2).

## Findings to address

- **R1.1 Important** (`README.md:55`, `CL-1`): The branch was cut before PR #46 merged the `README.md` update onto `origin/main`, so `README.md` on the branch still lacked the new key formats, F1 to F12, depth styles, program lists, and unverified labels for Eaglesoft `undo`, `skip`, `after_each_depth`, and `program_match`.
  - **Fix**: Merge `origin/main` into the PR branch (`git merge origin/main`) so the merged `README.md` (from PR #46) and Round 1 receipt are present on the PR branch. Do not edit `README.md` directly (lead-only file).

- **R1.2 Important** (`src/keymap.ts:172-175`): `validateProfile` accepts control characters in `program_match` when they sit at the edges of entries or alone between commas (for example `"chart.exe\n,other.exe"`, `"\tchart.exe"`, `"Eaglesoft.exe\n"`, `"chrome.exe,\n,msedge.exe"`), because `parseProgramMatch` trims each segment before `hasControlChar` runs.
  - **Fix**: In `programMatchProblems` (or `validateProfile`), check `hasControlChar(value)` on the raw `program_match` string BEFORE splitting or trimming (while still allowing ordinary spaces around commas like `"chrome.exe, msedge.exe"` and empty/whitespace-only? Note: keep `""` allowed as unset, and reject any ASCII control character `\x00-\x1f` or `\x7f` anywhere in `program_match`). Add unit tests in `src/keymap.test.ts` covering `"chart.exe\n,other.exe"`, `"\tchart.exe"`, `"Eaglesoft.exe\n"`, and `"chrome.exe,\n,msedge.exe"` (proving each fails without the fix per CORE-9) while keeping ordinary spaces around commas passing.

## Required files on the PR branch

1. Answer both findings in `docs/findings/build-005-keymap-engine.md` (10 to 300 chars per note, exact format):
   - `- R1.1 Important: fixed: ...`
   - `- R1.2 Important: fixed: ...`
   Run `node scripts/findings.mjs` to confirm zero owed answers.
2. Keep `docs/weakenings/build-005-keymap-engine.md` up to date if `node scripts/test-changes.mjs` flags any file.
3. Push updated commits to `origin/build/005-keymap-engine` (updating PR #45). If `build/005-keymap-engine` is checked out in another worktree, create a local `build/005-keymap-engine-fix1` branch from `origin/build/005-keymap-engine`, merge `origin/main`, commit your fix (stamped `Verified: tests, checks`), and push with `git push origin HEAD:build/005-keymap-engine` (note: keep the findings and weakenings filenames `docs/findings/build-005-keymap-engine.md` and `docs/weakenings/build-005-keymap-engine.md` matching the PR branch!).
