---
id: 7
status: in_progress
depends_on: [6]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/keymap.test.ts, src/desktop/host.test.ts, src/desktop/save-form.test.ts, src/desktop/onboarding.test.ts]
code: [src/keymap.ts, src/load-profiles.ts, src/desktop/host.ts, src/desktop/save-form.ts, src/desktop/onboarding.ts, src/desktop/pill.ts, src/desktop/settings.ts, desktop/settings.html, desktop/style.css]
log: docs/plans/logs/007-pms-profiles.md
invariants: [INV-3, INV-4, INV-5, INV-6]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src/keymap.ts, src/keymap.test.ts, src/load-profiles.ts, src/desktop/, desktop/settings.html, desktop/style.css]
proof: node --test src/keymap.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts src/desktop/onboarding.test.ts src/desktop/custom-profiles.test.ts, pnpm test, pnpm run build:desktop, and node scripts/merge-pr.mjs --check
---

# 007: Multi-software dental PMS profile library and custom profile manager

## Goal

Ship unverified starting profiles for 9 dental PMS apps alongside Eaglesoft and Generic, and add an in-app custom profile manager (create, duplicate, edit, delete, import, export JSON stripping all secrets).

## Done when

- [ ] `src/keymap.ts` accepts `/^[a-z][a-z0-9_]{0,63}$/` profile names (supporting `tab32` and numbered custom profiles), rejects reserved JS keys (`constructor`, `prototype`, `toString`, `valueOf`, `__proto__`), and requires non-empty trimmed `label`; `src/load-profiles.ts` loads `profiles/*.json` in deterministic sorted order.
- [ ] All 9 new PMS profiles ship in `profiles/` (`open_dental`, `dentrix`, `dentrix_ascend`, `curve_hero`, `denticon`, `softdent`, `practiceworks`, `patterson_fuse`, `tab32`) with `program_match` omitted (`INV-4`), `ten_to_fifteen: "not_set"`, and all 8 `verified` keys set to `false` (`INV-6`, `CL-1`); `BASE_PROFILES` in `src/desktop/host.ts` matches `profiles/*.json` identically, and `README.md` documents all 9 as unverified (head agent per CORE-3).
- [ ] `src/desktop/custom-profiles.ts` and `src/desktop/host.ts` persist custom profiles in optional `Settings.customProfiles` (keeping empty/partial `settingsFrom` defaults intact) with DOM-free create, duplicate, edit, delete, export, and import operations that allowlist only `Profile` fields, strip all secrets (`INV-5`), never quote raw input in errors (`INV-3`, `INV-5`), protect shipped profiles from overwrite/delete, deduplicate names, and reset all 8 `verified` flags to `false` on create, duplicate, import, and export (`INV-6`).
- [ ] `src/desktop/save-form.ts`, `src/desktop/onboarding.ts`, `src/desktop/pill.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, and `desktop/style.css` wire custom profiles into Settings, the 60-second key tester (including `sameChecked` and target-change check clearing), and the pill engine (clean fallback to `eaglesoft` if the active custom profile is deleted), passing `pnpm test`, `pnpm run build:desktop`, and `node scripts/merge-pr.mjs --check`.

## Not in this slice

- On-site verification of any PMS profile (Slice 011, blocked on Stephen).
- Speech reconnect hardening, USB mic hot-swap, and 32-tooth Practice drill (Slice 008).
- macOS native `CGEvent` key injection and `.dmg` CI (Slice 009).

## Tasks

1. **Multi-software dental PMS profile library and alphanumeric profile names (`build/007-pms-profiles`)**:
   - `src/keymap.ts`: allow `/^[a-z][a-z0-9_]{0,63}$/` profile names while rejecting reserved JS keys (`constructor`, `prototype`, `toString`, `valueOf`, `__proto__`); require non-empty trimmed `label`.
   - `src/load-profiles.ts`: sort `.json` filenames before loading.
   - Add 9 new files in `profiles/` (leave `eaglesoft.json` and `generic.json` untouched):
     - `open_dental.json` (`Open Dental`, `window_match: "Open Dental"`)
     - `dentrix.json` (`Dentrix`, `window_match: "Perio"`)
     - `dentrix_ascend.json` (`Dentrix Ascend`, `window_match: "Dentrix Ascend"`)
     - `curve_hero.json` (`Curve Hero`, `window_match: "Curve"`)
     - `denticon.json` (`Denticon`, `window_match: "Denticon"`)
     - `softdent.json` (`CS SoftDent`, `window_match: "SoftDent"`)
     - `practiceworks.json` (`Carestream PracticeWorks`, `window_match: "PracticeWorks"`)
     - `patterson_fuse.json` (`Patterson Fuse`, `window_match: "Fuse"`)
     - `tab32.json` (`tab32`, `window_match: "tab32"`)
     - Every new file MUST omit `program_match`, set `ten_to_fifteen: "not_set"`, `after_each_depth: "none"`, `bleeding: "b"`, `undo: "backspace"`, `skip: "right"`, `prev_tooth: "left"`, `inter_key_delay_ms: 40`, `bleeding_steps_back_first: false`, and all 8 `verified` flags `false`.
   - `src/desktop/host.ts`: import all 9 new profiles into `BASE_PROFILES` (`eaglesoft`, the 9 PMSes, `generic`) and export `BASE_PROFILE_NAMES` (`ReadonlySet<string>`).
   - Tests (`src/keymap.test.ts`, `src/desktop/host.test.ts`): verify all 11 profiles validate; verify all 9 new profiles have `program_match === undefined`, `ten_to_fifteen === "not_set"`, and all 8 `verified` flags `false`; test alphanumeric names (`tab32`) and reserved/bad names; verify `BASE_PROFILES` matches `loadProfiles("profiles")` identically. Log any edited existing tests in `docs/weakenings/build-007-pms-profiles.md` (REV-7). Do NOT edit `README.md` (lead-only, CORE-3).
   - Run `pnpm test`, `pnpm run build:desktop`, `node scripts/merge-pr.mjs --check --fast`. Stamp final commit `Verified: tests, checks`.

2. **In-app custom profile manager: create, duplicate, edit, delete, import, export stripping all secrets (`build/007-custom-profiles`)**:
   - Create `src/desktop/custom-profiles.ts` (DOM-free):
     - `sanitizeProfile(raw)`: strict allowlist copying only the 14 `Profile` fields, stripping all unknown/secret keys (`OPENAI_API_KEY`, `DEEPGRAM_API_KEY`, `env`, `apiKey`, `token`, `secret`, `password`, etc.).
     - `unverifiedMap()` (all 8 `VERIFIABLE_KEYS` `false`) and `slugifyProfileName(label, taken)` (valid `/^[a-z][a-z0-9_]{0,63}$/` avoiding `taken`, `BASE_PROFILE_NAMES`, and reserved JS keys).
     - `createCustomProfile(settings, label)` and `duplicateProfile(settings, sourceName, newLabel?)`: write sanitized unverified custom profile into `settings.customProfiles` and select it in `env.PMS_PROFILE`.
     - `deleteCustomProfile(settings, name)`: refuse shipped/missing names, remove from `customProfiles` (omitting empty map) and `profileEdits`, reset `env.PMS_PROFILE` to `"eaglesoft"` if active.
     - `exportProfileJson(profile)`: validate, allowlist-sanitize, reset `verified` to all `false`, return formatted JSON with zero secrets.
     - `importProfileJson(settings, rawText)`: cap size at 65536 bytes, parse safely without ever quoting `rawText` in errors (`INV-3`, `INV-5`), strip all non-profile/secret fields, auto-deduplicate `name` against shipped and existing names, reset all 8 `verified` flags to `false` (`INV-6`), validate via `validateProfile`, and select the imported profile.
   - `src/desktop/host.ts`: add optional `customProfiles?: Record<string, Profile>` on `Settings` (keep `settingsFrom("")` returning `{ env: {}, mic: "", profileEdits: {} }`); allowlist-sanitize `customProfiles` on load and save; update `profilesWith(edits, customProfiles?)` and `profilesSafe(edits, customProfiles?)` (skipping invalid custom entries safely without dropping shipped or valid custom profiles); export `isShippedProfile(name)`.
   - `src/desktop/save-form.ts`, `src/desktop/onboarding.ts`, `src/desktop/pill.ts`: thread `settings.customProfiles` through `profilesWith`, `profilesSafe`, `keptFromEdit`, `formProfile`, `testerProfile`, and `withVerifiedFlag`. Allow editing custom `label` without invalidating key checks; preserve `sameChecked` and target-change check clearing on custom profiles; store custom profile edits in `next.customProfiles[profile]` and clear redundant `profileEdits[profile]`.
   - `desktop/settings.html`, `desktop/style.css`, `src/desktop/settings.ts`: add compact custom profile controls in the keys pane (`profile label` for custom profiles, new-profile label + `new`, `duplicate`, `delete` for custom profiles only, `import json` file picker, `export json` download). Run all writes through `oneWrite`/`settingsState.beforeWrite()`, cancel onboarding via `onboarding.switchProfile()`, guard `#profile` selection against deleted names, send `{ type: "profile", name }`, and emit `settings-changed`.
   - Tests (`src/desktop/custom-profiles.test.ts`, plus integration tests in `host.test.ts`, `save-form.test.ts`, `onboarding.test.ts`): test secret stripping, error-no-leak on `.env`/secret files, `verified` reset on import/duplicate/export, target-change check clearing on custom profiles, shipped-profile protection, active-delete fallback, and corrupt custom profile resilience.
   - Run `pnpm test`, `pnpm run build:desktop`, `node scripts/merge-pr.mjs --check --fast`. Stamp final commit `Verified: tests, checks`.

## Decision log

- `profiles/` is a `productPaths` root (`forbidBroadOwns`) and `maxOwnsPerSlice` is 10, so `owns` lists the code/UI paths while the 9 new `profiles/*.json` files remain flat in `profiles/` (matching `docs/architecture.md` and `loadProfiles`), listed in Task 1 and added to `code:` at slice close.
- All 9 new shipped PMS profiles omit `program_match`, set `ten_to_fifteen: "not_set"`, and set all 8 `verified` flags to `false`, so Live mode refuses to run before an office checks the executable name and keys (`INV-4`, `INV-6`, `CL-1`).
- Custom profiles live in optional `Settings.customProfiles`, sanitized via a strict `Profile` allowlist on load, save, import, and export (`INV-5`). Imported and duplicated profiles reset all 8 `verified` flags to `false` (`INV-6`).
- `README.md` is lead-only (CORE-3), so the head agent updates `README.md` before Task 1 review (`CL-1`).
- Task 1 builder: reserved profile names are matched exactly (`constructor`, `prototype`, `toString`, `valueOf`, `__proto__`); only `constructor` and `prototype` can pass the lowercase pattern, the rest are listed so the rule still holds if the pattern ever widens. The check lives in exported `isProfileName` so Task 2's `slugifyProfileName` can reuse it.
- Task 1 builder: `BASE_PROFILES` order is `eaglesoft`, the 9 new programs in plan order, then `generic`; `BASE_PROFILE_NAMES` is built from that list so it never drifts from it.
- Task 1 builder: a label is only checked for non-empty trimmed text; the stored label is not trimmed, so existing saved labels keep their exact text.
- Task 1 pre-review fix: `loadProfiles(dir, listDir = readdirSync)` takes an optional file lister, so a test can hand it an unsorted list; product callers are unchanged.
- Task 2 builder: `sanitizeProfile` and `PROFILE_FIELDS` live in `host.ts` (re-exported from `custom-profiles.ts`) to avoid an import loop; it also allowlists inside `ten_to_fifteen_keys` and `verified`.
- Task 2 builder: `settingsFrom` drops custom entries with a shipped or bad name or that fail validation; `profilesSafe` skips a broken one.
- Task 2 builder: a custom edit sits in `profileEdits` while the form works; Save and Mark verified fold it into `customProfiles` (`foldCustomEdits`). Its own checks clear on a window or program change.
- Task 2 builder: new profiles copy `generic`; delete needs a second press (no `confirm()` in Tauri); the pill holds a pick for a not-yet-loaded profile until its next reload. Details: plan log, Task 2 note.
- Task 2 R1 fix: blank custom target saves as `""`; pick helper in `reload.ts`.

## Review

Task 1 (`007-1`, PR #81):
Round 1 (2026-12-04): reviewed 1016cd9, changes needed, 1 important (Astra receipt 007-1-1f513156.json: PR branch predated PR #82 README.md update; LEVEL deep, SECURITY clear, 2 weakenings allowed) and 0 important, 0 nit (Neon High approve).
Round 2 (2026-12-04): reviewed 4426d01, approve, 0 findings (Astra receipt 007-1-63580fbc.json + Neon High, LEVEL deep, SECURITY clear, 2 weakenings allowed, CL-1 ok). Merged PR #81 at 0f23216.

Task 2 (`007-2`, PR #87):
Round 1 (2026-12-04): reviewed ffd2251, changes needed, 2 important (Astra receipt 007-2-d710a45b.json; 3 weakenings allowed) and 1 important, 4 nit (Neon High changes needed; 3 weakenings allowed).
Round 2 (2026-12-04): reviewed eb27c9e, changes needed, 1 important (Astra receipt 007-2-5346a121.json: R1.1, R1.2, R1.3, R1.6 and all 4 weakenings accepted; add tests proving R1.4 and R1.5) and 0 important, 0 nit (Neon High approve).
