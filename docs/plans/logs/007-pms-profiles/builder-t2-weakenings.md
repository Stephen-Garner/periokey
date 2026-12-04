## 2026-12-04 builder: Task 2 weakening reasons (head note head-t2-precheck.md)

- Done: added `docs/weakenings/build-007-custom-profiles.md` with one reason line each for `src/desktop/host.test.ts`, `src/desktop/onboarding.test.ts`, and `src/desktop/save-form.test.ts`. Each says `skip: "right"` is the dental profile skip key in new custom-profile fixtures and no existing test was skipped or changed.
- Proof: `node scripts/test-changes.mjs` lists all 3 with a reason and no "no reason line yet". `node --test src/desktop/custom-profiles.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts`: 99 pass, 0 fail. `pnpm run build:desktop`: done. `node scripts/merge-pr.mjs --check --fast`: all 12 checks passed (test skipped by `--fast`).
- No product code or test changed in this chunk.

Handoff: files changed: `docs/weakenings/build-007-custom-profiles.md` (new reason lines), this note. Left: dual blind review of Task 2. Trap: the reason file is named for the pushed branch `build/007-custom-profiles`, not the local `-w` branch; `test-changes.mjs` reads every file in `docs/weakenings/`, so it still matches.
