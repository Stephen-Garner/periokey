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
