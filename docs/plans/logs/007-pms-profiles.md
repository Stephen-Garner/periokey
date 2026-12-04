# 007: Multi-software dental PMS profile library and custom profile manager log

## 2026-12-04 builder: Task 1, multi-software PMS profile library and alphanumeric profile names

- Done: `src/keymap.ts` accepts `/^[a-z][a-z0-9_]{0,63}$/` names through new exported `isProfileName`, refuses `constructor`, `prototype`, `toString`, `valueOf`, `__proto__`, and needs a non-empty trimmed `label`. Tests: "profile names may hold digits after a first letter, but not reserved words or odd characters" and "a profile label must hold visible text" in `src/keymap.test.ts` (both fail when the reserved-name and label checks are removed).
- Done: `src/load-profiles.ts` sorts `.json` file names before loading. Test: "profiles load in file-name order". Trap: on macOS this test passes even without the sort, because APFS already lists files in name order; it can only fail on Linux or Windows CI.
- Done: 9 new files in `profiles/` (open_dental, dentrix, dentrix_ascend, curve_hero, denticon, softdent, practiceworks, patterson_fuse, tab32), no `program_match`, `ten_to_fifteen: "not_set"`, all 8 `verified` false. Test: "every new dental program profile starts unchecked, with no program name and no 10 to 15 keys".
- Done: `src/desktop/host.ts` imports all 11 into `BASE_PROFILES` and exports `BASE_PROFILE_NAMES`. Test: "the desktop app ships exactly the profiles in profiles/, in the same order and with the same values" in `src/desktop/host.test.ts` (fails when one import is dropped).
- Edited existing test: the "only Eaglesoft and generic ship" test now expects all 11 names; logged in `docs/weakenings/build-007-pms-profiles.md`.
- Run (`docs/verify.md`, practice page): started `PORT=4325 pnpm start`, connected over the page's WebSocket, the profile list held all 11 names in sorted order, picked `tab32`, sent "three two bleeding", "twelve", "back"; the grid showed 3 2 B, then 12, then ⌫, no error in the terminal. Stopped by PID.
- Checks: `node --test src/keymap.test.ts src/desktop/host.test.ts` 59 pass, 0 fail; `pnpm test` (through the test slot) 314 pass, 0 fail; `pnpm run build:desktop` done; `node scripts/merge-pr.mjs --check --fast` "All 12 checks passed".

Handoff:
- Files: `src/keymap.ts` (name and label rules), `src/load-profiles.ts` (sort), `src/desktop/host.ts` (11 base profiles, `BASE_PROFILE_NAMES`), `src/keymap.test.ts` and `src/desktop/host.test.ts` (tests), `profiles/*.json` (9 new), `docs/weakenings/build-007-pms-profiles.md`.
- Left for the head agent: `README.md` must list the 9 new profiles as unverified (CORE-3, CL-1). Slice close: add the 9 `profiles/*.json` files to the plan's `code:` list.
- Left for Task 2: reuse `isProfileName` and `BASE_PROFILE_NAMES`. Note: `validateProfile` errors still start with `bad profile ${String(p.name)}`, which quotes the raw name; Task 2's import path must not pass those messages through unchanged (INV-3, INV-5).

## 2026-12-04 builder: Task 1 pre-review fixes (head note head-t1-precheck.md)

- Done: `src/load-profiles.ts` takes an optional `listDir` (default `readdirSync`). The test "profiles load in file-name order, so the list is the same on every computer" now feeds `["tab32.json", "curve_hero.json", "eaglesoft.json"]` and expects `curve_hero`, `eaglesoft`, `tab32`. Proof (CORE-9): with `.toSorted()` removed the test failed (29 pass, 1 fail); put back, 30 pass, 0 fail.
- Done: `docs/weakenings/build-007-pms-profiles.md` replaced by `docs/weakenings/build-007-pms-profiles-2.md`, with one reason line each for `src/desktop/host.test.ts` and `src/keymap.test.ts`. `node scripts/test-changes.mjs` shows a reason for both.
- Run: no product behavior changed (only a test seam), so no practice-page run this time; the earlier run above still holds.
- Checks: `node --test src/keymap.test.ts src/desktop/host.test.ts` 59 pass, 0 fail; `pnpm test` (through the test slot) 314 pass, 0 fail; `pnpm run build:desktop` done; `node scripts/merge-pr.mjs --check --fast` "All 12 checks passed".

Handoff:
- Files: `src/load-profiles.ts` (optional `listDir`), `src/keymap.test.ts` (load-order test), `docs/weakenings/build-007-pms-profiles-2.md` (reasons), plan Decision log.
- Left: unchanged from the note above (README for the head agent, Task 2 items).

## 2026-12-04 builder: Task 2, in-app custom profile manager

Code commit: `14d312c` (`Verified: tests, checks`).

- Done: `src/desktop/custom-profiles.ts` (DOM-free): `sanitizeProfile` (re-exported from host), `unverifiedMap`, `slugifyProfileName`, `createCustomProfile`, `duplicateProfile`, `deleteCustomProfile`, `exportProfileJson`, `importProfileJson` (64 KB cap, fixed-text errors that name only allowlisted fields). Proof: `src/desktop/custom-profiles.test.ts` (10 tests: secret stripping incl. nested maps, slug rules, create, duplicate, delete fallback, export, import rename and reset, no-leak on `.env` and secret files, size cap).
- Done: `src/desktop/host.ts`: optional `Settings.customProfiles` (`settingsFrom("")` still returns `{ env: {}, mic: "", profileEdits: {} }`), allowlisted on load and save, `profilesWith(edits, custom?)`, `profilesSafe(edits, custom?)` skipping only the broken custom entry, `isShippedProfile`, `foldCustomEdits`, `activeProfile`. Proof: 6 new tests in `src/desktop/host.test.ts`.
- Done: `save-form.ts`, `onboarding.ts`, `pill.ts`: custom profiles go through `keptFromEdit`, `formProfile`, `testerProfile`, `withVerifiedFlag`, and the pill engine; edits fold into `customProfiles[name]`; a label edit keeps checks; a window or program change clears every key check on a custom profile. Proof: 4 new tests in `save-form.test.ts`, 4 in `onboarding.test.ts`.
- Done: `desktop/settings.html`, `desktop/style.css`, `src/desktop/settings.ts`: new-profile name box, `new`, `duplicate`, `delete` (custom only, press twice), `import json` file picker, `export json` download, `profile label` field (custom only). All writes go through `oneWrite` and `settingsState.beforeWrite()`, call `onboarding.switchProfile()`, rebuild the dropdown through `activeProfile`, emit `settings-changed`, then send `{ type: "profile", name }`.
- Proof the tests can fail (CORE-9): with the custom-check read in `keptFromEdit` switched off, 4 target-change tests failed (save-form 2, onboarding 2); with the `verified` reset removed from `addCustom` and import, 3 custom-profiles tests failed. Both put back: all pass.
- Run: not run in the real app. The desktop windows need Tauri on Windows, and `docs/verify.md` has only the browser practice page, which this task does not touch. So the stamp is `Verified: tests, checks`, as the plan asks. A person should click through new, duplicate, label edit + save, delete, import, and export once in the desktop app.
- Checks: `node --test src/desktop/custom-profiles.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts src/desktop/host.test.ts src/keymap.test.ts` all pass; `pnpm test` (through the test slot) 338 pass, 0 fail; `pnpm run build:desktop` done; `node scripts/merge-pr.mjs --check --fast` "All 12 checks passed"; `node scripts/test-changes.mjs` no weakenings.

Handoff:
- Files: `src/desktop/custom-profiles.ts` (new, manager operations), `src/desktop/custom-profiles.test.ts` (new), `src/desktop/host.ts` (setting, allowlist, custom-aware profile maps), `src/desktop/save-form.ts` and `src/desktop/onboarding.ts` (thread custom profiles, fold edits), `src/desktop/pill.ts` (custom profiles in the engine, eaglesoft fallback, held profile pick), `src/desktop/settings.ts`, `desktop/settings.html`, `desktop/style.css` (controls), three test files extended, plan Decision log.
- Left: a hands-on desktop click-through (above). Head agent: add `src/desktop/custom-profiles.ts` to the plan's `code:` and `src/desktop/custom-profiles.test.ts` to `tests:` (frontmatter is not mine to edit), and add custom profiles to `docs/architecture.md` (Desktop UI row) and `README.md` if wanted.
- Traps: Tauri's webview has no `confirm()`, hence the press-twice delete. Export download uses a blob link; if WebView2 blocks downloads in some setup, a Tauri save dialog would be the fallback.

Decision details (short forms are in the plan's Decision log):
- `sanitizeProfile` and the 14-field `PROFILE_FIELDS` allowlist live in `host.ts`, because host sanitizes on load and save and `custom-profiles.ts` imports host. Inside `ten_to_fifteen_keys` only depths 10 to 15 are kept, inside `verified` only the 8 keys, so no unknown key name reaches a saved file or an error message.
- `settingsFrom` uses the map key as the profile name and drops an entry with a shipped name, a bad name, or one that fails `validateProfile`, so one broken entry cannot block startup or every later Save. `profilesSafe` tries a broken custom entry without its edit, then skips it.
- Duplicate copies the source as it is now (saved edits included), labelled `<label> copy` unless a name is typed. Labels are trimmed and capped at 80 characters.
- Import: a taken or shipped `name` gets `_2`, `_3`; a missing name is made from the label. Errors are fixed text plus failing allowlisted field names.
- Export takes what the form shows now (the tester's profile), so it matches the screen.
- The label field is `data-key="label"`, switched off for shipped profiles; `keyFields()` skips switched-off fields, so a shipped label is never saved as an edit.
- The pill falls back to `eaglesoft` through `activeProfile` when the saved profile name is missing.
