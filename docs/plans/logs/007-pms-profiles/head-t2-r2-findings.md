# Task 2 Round 2 findings (`origin/build/007-custom-profiles` at `eb27c9e`)

Start from `origin/build/007-custom-profiles` (`eb27c9e`) on a local branch (e.g. `git switch -c build/007-custom-profiles-r3 origin/build/007-custom-profiles`), merge `origin/main` cleanly (`git fetch -q origin && git merge origin/main --no-edit`), fix R2.1 below, prove each test fails when its fix is removed (CORE-9), append `- R2.1 Important: fixed: ...` (10 to 300 chars) to `docs/findings/build-007-custom-profiles.md`, update `docs/weakenings/build-007-custom-profiles.md` if `node scripts/test-changes.mjs` flags any new weakening, and push `git push origin HEAD:build/007-custom-profiles` (then detach HEAD).

## Findings

- **R2.1 [Important]** `src/desktop/settings.ts:594`, missing tests for two fixes marked `fixed` (R1.4 and R1.5). R1.4 resets the Delete button text to `"delete"` when the second press disarms it (including when deletion fails or is busy). R1.5 refreshes the `#profile` dropdown with the edited custom label immediately after saving via Mark verified (`saveCheck`). Extract tiny DOM-free testable helpers used directly by `settings.ts` (for example in `src/desktop/custom-profiles.ts` or `src/desktop/settings-actions.ts`) and add unit tests covering both:
  1. Pressing Delete twice when deletion fails (or `saveSettings` throws / `oneWrite` is busy) disarms and resets the button label back to `"delete"` (prove this test fails if the `"delete"` label reset is removed).
  2. Renaming a custom profile and saving a verification mark (`saveCheck`) refreshes the profile dropdown list with the updated label immediately (prove this test fails if `fillProfiles` is replaced by `fillKeys` or omitted).
  Run `node --test` on the affected test files, `pnpm run build:desktop`, and `node scripts/merge-pr.mjs --check --fast`. Stamp the code commit `Verified: tests, checks`.
