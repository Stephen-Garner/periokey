# Weakenings on build/007-custom-profiles

- src/desktop/host.test.ts: skip: "right" is the dental profile skip key inside a new custom-profile fixture, and activeProfile is a new import for the new tests; no existing test was skipped or changed.
- src/desktop/onboarding.test.ts: skip: "right" is the dental profile skip key inside the new clinicProfile custom-profile fixture used by new tests; no existing test was skipped or changed.
- src/desktop/save-form.test.ts: skip: "right" is the dental profile skip key inside the new clinic custom-profile fixtures used by new tests; no existing test was skipped or changed.
- src/desktop/reload.test.ts: only the import line changed to add createPendingProfile for two new tests; no existing test, name, or assertion was removed or changed.
