# Slice 006 Task 2 Round 2 findings

Reviewed commit: `8743bbc` on `build/006-onboarding-wizard` (PR #70). R1.1 through R1.4 and the `save-form.test.ts` weakening are verified and accepted by both reviewers.

- **R2.1 [Important] `src/desktop/settings.ts:534`, missing automated tests for the Settings onboarding controls changed by R1.5 through R1.7.** Add unit tests that actually drive the Settings onboarding control logic (e.g. by extracting a small DOM-free onboarding UI controller helper in `src/desktop/onboarding.ts` used directly by `src/desktop/settings.ts`, and testing it in `src/desktop/onboarding.test.ts` with fake clock/countdown and fake `invoke`) proving:
  1. Profile switch cancels an active test countdown and an in-flight `detect` and discards any late reply so neither status text nor `useProgram` / `markTarget` state is overwritten (R1.5).
  2. An invalid test (blank window/program filter or unset/custom key) refuses immediately BEFORE starting any countdown tick (`countdownSteps === 0`) and never calls `test_send_keys` (R1.6).
  3. An existing warning tone (`"warn"`) on the detect status is cleared at the start of a new detect, on cancel, on applying the detected program, on a successful target mark, and on profile switch (R1.7).
- **R2.2 [Nit] `src/desktop/settings.ts:678`, cancelling while a window check (`detect`) is waiting for a reply leaves the last countdown message on screen.** In the cancel handler, set the detect status text to `"Cancelled."` (in addition to clearing warning tone and hiding the Cancel button), and cover cancellation while `detectForeground` is pending in the new controller tests (proving status becomes `"Cancelled."`, Cancel hides, and the late reply is discarded).
- **R2.3 [Nit] `src/desktop/settings.ts:482`, misleading `"not set"` preview label for `custom` 10-to-15 maps.** When `step.field === "ten_to_fifteen" && profile.ten_to_fifteen === "custom"`, show `"custom (not testable here)"` (via a pure helper tested in `onboarding.test.ts`) instead of `"not set"`.

Please fix R2.1 through R2.3 on `build/006-onboarding-wizard`:
1. Merge `origin/main` into `build/006-onboarding-wizard` first so the branch includes the Round 2 receipt (`docs/receipts/006-2-b1895ea8.json`).
2. Prove R2.1 (each of R1.5, R1.6, R1.7 + R2.2 pending-detect cancel) and R2.3 with tests that fail when the fix is removed (CORE-9), without adding fixed `setTimeout` waits (use an injectable `delay` / promise controller in tests so zero new weakenings are introduced!).
3. Add concise answer lines (`- R2.1 Important: fixed: ...`, `- R2.2 Nit: fixed: ...`, `- R2.3 Nit: fixed: ...`) in `docs/findings/build-006-onboarding-wizard.md`, keeping EVERY note strictly between 10 and 280 characters, and run `node scripts/findings.mjs build/006-onboarding-wizard` to confirm exit 0.
4. Run `node --test src/config.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts src/desktop/settings-state.test.ts`, `pnpm run build:desktop`, `node scripts/test-changes.mjs`, and `node scripts/merge-pr.mjs --check --fast`. Stamp final code commit `Verified: tests, checks`.
