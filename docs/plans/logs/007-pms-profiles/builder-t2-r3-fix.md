## 2026-12-04 builder: Task 2 Round 3 fix (R3.1)

- R3.1 done. `commitCheck` in `src/desktop/settings-actions.ts` no longer takes a profile string. Its steps now include `currentProfile()`, read after `save` resolves, and `src/desktop/settings.ts` wires it to `profileName`. A dropdown change made while the save is in flight is kept.
- Test: `a profile picked while Mark verified saves stays picked after the save` in `src/desktop/settings-actions.test.ts` holds `save` open, switches `clinic` to `generic`, then resolves and checks `refreshProfiles` got `generic`.
- CORE-9: reading `currentProfile()` before `await steps.save(next)` made that test fail (1 fail); restoring the fix made it pass.
- Runs: `node --test src/desktop/settings-actions.test.ts src/desktop/custom-profiles.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts` 81 pass, 0 fail. `pnpm run build:desktop` built `desktop/js/settings.js`.

### Decision log (for the plan; the plan file is at its 12,288-byte cap)

- The getter replaces the `wanted` string argument instead of sitting beside it, so no caller can pass a stale profile again.

### Handoff

- Files: `src/desktop/settings-actions.ts` (getter step, read after save), `src/desktop/settings.ts` (wires `currentProfile: profileName`), `src/desktop/settings-actions.test.ts` (new race test; old tests pass the getter).
- Left: fresh review of Task 2. Traps: none new.
