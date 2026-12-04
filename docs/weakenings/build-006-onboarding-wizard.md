# Weakenings on build/006-onboarding-wizard

- src/desktop/save-form.test.ts: two fixtures now start with the same `window_match` and `program_match` the form saves, because a target change now clears key checks (R1.2); each test still checks the same hidden values and checks.
