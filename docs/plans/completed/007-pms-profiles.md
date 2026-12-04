---
id: 7
status: done
depends_on: [6]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/keymap.test.ts, src/desktop/host.test.ts, src/desktop/save-form.test.ts, src/desktop/onboarding.test.ts, src/desktop/custom-profiles.test.ts, src/desktop/reload.test.ts, src/desktop/settings-actions.test.ts]
code: [src/keymap.ts, src/load-profiles.ts, profiles/open_dental.json, profiles/dentrix.json, profiles/dentrix_ascend.json, profiles/curve_hero.json, profiles/denticon.json, profiles/softdent.json, profiles/practiceworks.json, profiles/patterson_fuse.json, profiles/tab32.json, src/desktop/host.ts, src/desktop/custom-profiles.ts, src/desktop/reload.ts, src/desktop/save-form.ts, src/desktop/onboarding.ts, src/desktop/settings-actions.ts, src/desktop/pill.ts, src/desktop/settings.ts, desktop/settings.html, desktop/style.css]
log: docs/plans/logs/007-pms-profiles.md
invariants: [INV-3, INV-4, INV-5, INV-6]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src/keymap.ts, src/keymap.test.ts, src/load-profiles.ts, src/desktop/, desktop/settings.html, desktop/style.css]
proof: node --test src/keymap.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts src/desktop/custom-profiles.test.ts src/desktop/reload.test.ts src/desktop/settings-actions.test.ts, pnpm test, pnpm run build:desktop, and node scripts/merge-pr.mjs --check
matched_plan: no, also extracted DOM-free settings-actions.ts (two-press delete button and Mark verified refresh) and createPendingProfile in reload.ts to eliminate UI/reload races
---

# 007: Multi-software dental PMS profile library and custom profile manager

## Goal

Ship unverified starting profiles for 9 dental PMS apps alongside Eaglesoft and Generic, and add an in-app custom profile manager (create, duplicate, edit, delete, import, export JSON stripping all secrets).

## Done when

- [x] `src/keymap.ts` accepts `/^[a-z][a-z0-9_]{0,63}$/` profile names (supporting `tab32` and numbered custom profiles), rejects reserved JS keys (`constructor`, `prototype`, `toString`, `valueOf`, `__proto__`), and requires non-empty trimmed `label`; `src/load-profiles.ts` loads `profiles/*.json` in deterministic sorted order.
- [x] All 9 new PMS profiles ship in `profiles/` (`open_dental`, `dentrix`, `dentrix_ascend`, `curve_hero`, `denticon`, `softdent`, `practiceworks`, `patterson_fuse`, `tab32`) with `program_match` omitted (`INV-4`), `ten_to_fifteen: "not_set"`, and all 8 `verified` keys set to `false` (`INV-6`, `CL-1`); `BASE_PROFILES` in `src/desktop/host.ts` matches `profiles/*.json` identically, and `README.md` documents all 9 as unverified (head agent per CORE-3).
- [x] `src/desktop/custom-profiles.ts` and `src/desktop/host.ts` persist custom profiles in optional `Settings.customProfiles` (keeping empty/partial `settingsFrom` defaults intact) with DOM-free create, duplicate, edit, delete, export, and import operations that allowlist only `Profile` fields, strip all secrets (`INV-5`), never quote raw input in errors (`INV-3`, `INV-5`), protect shipped profiles from overwrite/delete, deduplicate names, and reset all 8 `verified` flags to `false` on create, duplicate, import, and export (`INV-6`).
- [x] `src/desktop/save-form.ts`, `src/desktop/onboarding.ts`, `src/desktop/pill.ts`, `src/desktop/settings.ts`, `src/desktop/settings-actions.ts`, `src/desktop/reload.ts`, `desktop/settings.html`, and `desktop/style.css` wire custom profiles into Settings, the 60-second key tester (including `sameChecked` and target-change check clearing), and the pill engine (clean fallback to `eaglesoft` if the active custom profile is deleted), passing `pnpm test`, `pnpm run build:desktop`, and `node scripts/merge-pr.mjs --check`.

## Not in this slice

- On-site verification of any PMS profile (Slice 011, blocked on Stephen).
- Speech reconnect hardening, USB mic hot-swap, and 32-tooth Practice drill (Slice 008).
- macOS native `CGEvent` key injection and `.dmg` CI (Slice 009).

## Tasks

1. **Multi-software dental PMS profile library and alphanumeric profile names (`build/007-pms-profiles-2`, merged PR #81 at `0f23216`)**:
   - `src/keymap.ts`: exported `isProfileName` (`/^[a-z][a-z0-9_]{0,63}$/`, blocking reserved JS keys) and required non-empty trimmed `label`.
   - `src/load-profiles.ts`: sorted `.json` filenames deterministically with injectable `listDir` for cross-OS testability.
   - Shipped 9 unverified PMS profiles in `profiles/` (`open_dental`, `dentrix`, `dentrix_ascend`, `curve_hero`, `denticon`, `softdent`, `practiceworks`, `patterson_fuse`, `tab32`) omitting `program_match`, setting `ten_to_fifteen: "not_set"`, and marking all 8 `verified` flags `false`.
   - `src/desktop/host.ts`: imported all 11 profiles into `BASE_PROFILES`, exported `BASE_PROFILE_NAMES`, and verified exact disk/desktop parity in `src/keymap.test.ts` and `src/desktop/host.test.ts`. Updated `README.md` (PR #82, `CL-1`).

2. **In-app custom profile manager: create, duplicate, edit, delete, import, export stripping all secrets (`build/007-custom-profiles`, merged PR #87 at `d946274`)**:
   - `src/desktop/host.ts` and `src/desktop/custom-profiles.ts`: optional `Settings.customProfiles` sanitized via strict 14-field `Profile` allowlist (`sanitizeProfile`) on load, save, import, and export; `unverifiedMap`, `slugifyProfileName`, `createCustomProfile`, `duplicateProfile` (clamping long label stems), `deleteCustomProfile`, `exportProfileJson`, and `importProfileJson` (64 KB cap, safe non-leaking errors, auto-deduplicated names, all 8 `verified` reset to `false`).
   - `src/desktop/save-form.ts`, `src/desktop/onboarding.ts`, `src/desktop/reload.ts`, `src/desktop/settings-actions.ts`, `src/desktop/pill.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, `desktop/style.css`: wired custom profiles, explicit empty target clearing and unproven-check filtering, `createPendingProfile` reload race guard, DOM-free `createDeleteButton` and `commitCheck` helpers, and full unit tests (`357` passing).

## Decision log

- `profiles/` is a `productPaths` root (`forbidBroadOwns`) and `maxOwnsPerSlice` is 10, so `owns` lists the code/UI paths while the 9 new `profiles/*.json` files remain flat in `profiles/` (matching `docs/architecture.md` and `loadProfiles`) and are listed in `code:` here.
- All 9 new shipped PMS profiles omit `program_match`, set `ten_to_fifteen: "not_set"`, and set all 8 `verified` flags to `false`, so Live mode refuses to run before an office checks the executable name and keys (`INV-4`, `INV-6`, `CL-1`).
- Custom profiles live in optional `Settings.customProfiles`, sanitized via a strict `Profile` allowlist on load, save, import, and export (`INV-5`). Imported and duplicated profiles reset all 8 `verified` flags to `false` (`INV-6`).
- `README.md` is lead-only (CORE-3), so the head agent updated `README.md` before Task 1 review (`CL-1`).
- Task 1 builder: `isProfileName` rejects reserved JS property names; `BASE_PROFILES` keeps `eaglesoft`, the 9 new PMSes, then `generic`; `loadProfiles` accepts optional `listDir` so load-order tests fail on macOS if sorting is removed.
- Task 2 builder and fixes: `sanitizeProfile` lives in `host.ts` (avoiding import cycles); invalid custom entries drop on load; custom edits fold into `customProfiles` on Save and Mark verified (clearing checks on blanked targets and unproven saved edits); `createPendingProfile` in `reload.ts` prevents delayed reloads from reverting a newer profile pick; `createDeleteButton` and `commitCheck` in `settings-actions.ts` make the two-press delete reset and post-save dropdown refresh testable without a DOM. Full notes in `docs/plans/logs/007-pms-profiles.md`.

## Review

Task 1 (`007-1`, PR #81):
- R1: 1016cd9, changes needed, 1 imp (Astra `007-1-1f513156.json`); Neon High approve (0/0).
- R2: 4426d01, approve, 0/0 (Astra `007-1-63580fbc.json` + Neon High, deep, SECURITY clear, CL-1 ok). Merged PR #81 at `0f23216`.

Task 2 (`007-2`, PR #87):
- R1: ffd2251, changes needed, 2 imp (Astra `007-2-d710a45b.json`); Neon High 1 imp, 4 nit.
- R2: eb27c9e, changes needed, 1 imp (Astra `007-2-5346a121.json`); Neon High approve (0/0).
- R3: 066ab57, changes needed, 1 imp (Astra `007-2-0651a9e7.json`); Neon High approve (0/0).
- R4: dd5bba7, approve, 0/0 (Astra `007-2-28660936.json` + Neon High, standard, 4 weakenings allowed). Merged PR #87 at `d946274`.
Review: approved by codex/gpt-6.2-astra on 2026-12-04
