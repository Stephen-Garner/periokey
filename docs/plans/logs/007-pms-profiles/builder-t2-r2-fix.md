## 2026-12-04 builder: Task 2 Round 2 fix (R2.1)

- R2.1 done: new `src/desktop/settings-actions.ts` holds two DOM-free helpers that `settings.ts` now uses. `createDeleteButton` arms on the first press, and on the second press sets the text back to "delete" before the write starts. `commitCheck` saves, keeps the new settings, rebuilds the profile dropdown, then tells the pill.
- Test (delete): `settings-actions.test.ts`, 3 cases "a second delete press shows "delete" again when the save fails / the write throws at once / another write is busy". All 3 fail with the `setLabel(DELETE_LABEL)` line removed.
- Test (dropdown): `settings-actions.test.ts`, "Mark verified after a rename refreshes the profile dropdown with the new label". It fails with the `refreshProfiles` call removed. Passing `fillKeys` in its place would not type-check (it takes a `Profile`, not a name).
- Runs: `node --test` on `settings-actions`, `custom-profiles`, `onboarding`, `save-form` test files: 80 pass, 0 fail. `pnpm run build:desktop`: built. `docs/verify.md` has no section for the desktop Settings window, so the commit is stamped `Verified: tests, checks`.
- Plan size: merging `origin/main` put the plan at 12481 bytes, over the 12288 limit. I shortened the Task 2 Decision log lines. Their full text is below.

### Task 2 Decision log lines, full text (moved from the plan)

- Task 2 builder: `sanitizeProfile` and `PROFILE_FIELDS` live in `host.ts` (re-exported from `custom-profiles.ts`) to avoid an import loop; it also allowlists inside `ten_to_fifteen_keys` and `verified`.
- Task 2 builder: `settingsFrom` drops custom entries with a shipped or bad name or that fail validation; `profilesSafe` skips a broken one.
- Task 2 builder: a custom edit sits in `profileEdits` while the form works; Save and Mark verified fold it into `customProfiles` (`foldCustomEdits`). Its own checks clear on a window or program change.
- Task 2 builder: new profiles copy `generic`; delete needs a second press (no `confirm()` in Tauri); the pill holds a pick for a not-yet-loaded profile until its next reload. Details: plan log, Task 2 note.

### Handoff

- Files: `src/desktop/settings-actions.ts` (new helpers), `src/desktop/settings-actions.test.ts` (new tests), `src/desktop/settings.ts` (uses the helpers; no behavior change), plan Decision log (shortened, one R2 line).
- Left: review. Traps: none new. Setup: none.
