---
id: 5
status: in_progress
depends_on: [4]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/keymap.test.ts, src/injector.test.ts, src/engine.test.ts, src/desktop/host.test.ts]
code: [src/keymap.ts, src/focus.ts, src/injector.ts, src/engine.ts, src-tauri/src/keys.rs, src/desktop/host.ts, src/desktop/pill.ts, src/desktop/settings.ts, desktop/settings.html, profiles/eaglesoft.json, profiles/generic.json]
log: docs/plans/logs/005-keymap-upgrades.md
invariants: [INV-1, INV-3, INV-4, INV-6]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src/keymap.ts, src/keymap.test.ts, profiles/eaglesoft.json, profiles/generic.json, src/focus.ts, src/injector.ts, src/engine.ts, src-tauri/src/keys.rs, src/desktop/, desktop/settings.html]
proof: node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts, pnpm test, pnpm run build:desktop, cargo test in src-tauri/, and node scripts/merge-pr.mjs --check
---

# 005: Keymap engine upgrades for Eaglesoft and all dental software

## Goal

Upgrade the keymap, focus, and OS typing layers for modifier combos, function keys (`f1` to `f12`), expanded `ten_to_fifteen` styles (including a custom 10 to 15 map), comma-separated multi-executable `program_match`, per-key `verified` flags enforced in Live mode, and software-agnostic focus and UI messages.

## Done when

- [x] `src/keymap.ts` supports modifier combos (`ctrl+...`, `alt+...`, `shift+...`, multi-modifier chords, literal `+` and `shift++`), `f1` to `f12` in `NAMED_KEYS`, expanded `TEN_TO_FIFTEEN_STYLES` (`plus_then_digit`, `shift_digit`, `alt_digit`, `custom` with `ten_to_fifteen_keys`), comma-separated `program_match` (`parseProgramMatch`), and per-key `verified` flags (`VERIFIABLE_KEYS`, `isKeyVerified`, `unverifiedKeysForActions`), tested in `src/keymap.test.ts` against real `profiles/*.json` files.
- [x] `profiles/eaglesoft.json` and `profiles/generic.json` declare explicit `verified` flags (`eaglesoft.json` marks only `window_match: true` and keeps `program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, `prev_tooth` as `false`), and `README.md` documents the new key formats while keeping unchecked Eaglesoft keys marked unverified (`CL-1`).
- [ ] `src/injector.ts` (`SENDKEYS_NAMED`, `MAC_KEY_CODES`) and `src-tauri/src/keys.rs` (`named_vk` + `SendInput`) support `f1` to `f12` and modifier combos, and `src-tauri/src/keys.rs` `program_is` matches comma-separated multi-executable `program_match` (`chrome.exe, msedge.exe`) by exact case-insensitive file name, with passing Node and Rust unit tests.
- [ ] `src/engine.ts` enforces `unverifiedKeysForActions` in Live mode (all-or-nothing refusal with buzz and zero keys typed while Practice still fills the chart and single digits 1 to 9 with `after_each_depth: "none"` still type), and uses `parseProgramMatch` so blank or comma-only `program_match` blocks Live mode.
- [ ] Focus, desktop warning, engine refusal, pill `noProgramNote`, and Settings key heading and `unverified` badges (`src/focus.ts`, `src/injector.ts`, `src/engine.ts`, `src/desktop/pill.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, `src/desktop/host.ts`) are software-agnostic, merge/reset `verified` flags safely in `profilesWith`, and pass `pnpm test`, `pnpm run build:desktop`, `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check`.

## Not in this slice

- Interactive 60-second key tester, foreground window/UIPI detector, and HIPAA BAA gate (Slice 006).
- Additional shipped dental PMS profile files beyond `eaglesoft.json` and `generic.json` (Slice 007).
- macOS native `CGEvent` key delivery and Accessibility check (Slice 009).

## Tasks

1. **Keymap engine upgrades, per-key `verified` flags, profiles, and README (`build/005-keymap-engine`)**:
   - In `src/keymap.ts`:
     - Add `"f1"`..`"f12"` to `NAMED_KEYS`.
     - Add `parseKeySpec(spec: string): Keystroke | null`: parses optional non-duplicate modifier prefixes (`ctrl`, `alt`, `shift`, case-insensitive, canonicalized lowercase) separated by `+`, then a base key (`NAMED_KEYS` case-insensitively canonicalized lowercase, or one printable non-control char rejecting `\x00-\x1f` and `\x7f`). Supports literal `"+"` and `"shift++"`; rejects empty strings, `"alt+"`, unknown modifiers (`"meta+g"`), duplicate modifiers (`"alt+alt+g"`), and control chars.
     - Expand `TEN_TO_FIFTEEN_STYLES` with `"plus_then_digit"`, `"shift_digit"`, `"alt_digit"`, and `"custom"`.
     - Add optional `ten_to_fifteen_keys?: Partial<Record<"10" | "11" | "12" | "13" | "14" | "15", string | string[]>>` on `Profile`. Validate when present (plain non-array object, keys `"10"`..`"15"` only, each value a valid key spec or non-empty array of valid key specs); require all six keys `"10"`..`"15"` when `ten_to_fifteen === "custom"`.
     - Encode new styles in `encodeDepth`: `plus_then_digit` -> `[key("+"), key(digit)]`, `shift_digit` -> `[key(digit, ["shift"])]`, `alt_digit` -> `[key(digit, ["alt"])]`, `custom` -> mapped `Keystroke[]` (or `null` defensively if missing).
     - Use `parseKeySpec` in `validateProfile` and `encodeActions` for `bleeding`, `undo`, `skip`, and optional `prev_tooth`. Format `"f1"`..`"f12"` uppercase (`"F1"`..`"F12"`) in `describeKey`.
     - Add `parseProgramMatch(programMatch?: string): string[]` (split on `,`, trim, drop empty). In `validateProfile`, if `program_match` is a non-empty trimmed string, require at least one entry, reject empty comma-only strings (e.g. `","`, `" , "`), and reject `/` `\` or control chars in any entry.
     - Add `VERIFIABLE_KEYS` (`window_match`, `program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, `prev_tooth`), `VerifiableKey`, `VerifiedMap`, optional `verified?: VerifiedMap` on `Profile` (validate plain non-array object, known keys only, boolean values only), `isKeyVerified(profile, field)` (fail-closed: `profile.verified?.[field] === true`), and `unverifiedKeysForActions(actions, profile)` (deduped unverified keys used by `actions`: `depth >= 10` -> `ten_to_fifteen`, `depth` with `after_each_depth !== "none"` -> `after_each_depth`, `bleeding` -> `bleeding`, `back` -> `undo`, `skip` -> `skip`, `prev_tooth` -> `prev_tooth`).
   - Update `profiles/eaglesoft.json` (`verified`: `window_match: true`, all other 7 keys `false`) and `profiles/generic.json` (`verified`: `window_match: false`, `program_match: false`, all 6 action keys `true`).
   - Update `README.md` to document modifier combos, `f1`..`f12`, new `ten_to_fifteen` styles, comma-separated `program_match`, and `verified` flags, keeping unchecked Eaglesoft keys marked unverified (`CL-1`).
   - Add thorough unit tests in `src/keymap.test.ts` (real `profiles/*.json` + all new features and invalid inputs). Do not weaken existing tests. Stamp final commit `Verified: tests, checks`.

2. **OS typing backends, Live-mode `verified` enforcement, and software-agnostic focus and Settings messages (`build/005-focus-and-backends`)**:
   - Update `src/focus.ts`: make `focusProblem(status, windowMatch, profileLabel?)` software-agnostic (`profileLabel?.trim() || "Dental software"`).
   - Update `src/injector.ts`: add `f1`..`f12` to `SENDKEYS_NAMED` (`{F1}`..`{F12}`) and `MAC_KEY_CODES` (`122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111`); change `isolatedDesktopWarning` from `"Eaglesoft"` to `"the dental software"`.
   - Update `src/engine.ts`: pass `profiles.get(state.profile)?.label` to `focusProblem`; use `parseProgramMatch` in `targetProgram()`; make Live tooth-jump and missing `prev_tooth` messages software-agnostic via `profile.label`; enforce `unverifiedKeysForActions` in Live mode (refuse whole phrase with buzz, zero keys typed, software-agnostic note naming unverified key(s) and `profile.label`; Practice still runs unverified keys).
   - Update `src-tauri/src/keys.rs`: extract cross-platform testable `named_vk(key: &str) -> Option<(u16, bool)>` (including `"f1"`..`"f12"` -> `0x70`..`0x7B`, `false`) used by `win::virtual_key`; upgrade `program_is(path, wanted)` for comma-separated exact case-insensitive executable matching (`chrome.exe, msedge.exe`, ignoring empty entries and returning `false` on empty/comma-only `wanted`); add Rust unit tests for `named_vk` and multi-exe `program_is` / `target_matches`.
   - Update `src/desktop/host.ts` (`profilesWith` merges `verified` cleanly and resets `verified[field] = false` when an edit changes a verifiable field's value without explicit `edit.verified[field]`), `src/desktop/pill.ts` (software-agnostic `noProgramNote` mentioning comma-separated executables), `desktop/settings.html` (software-agnostic heading/subtitle + `data-verified` attributes), and `src/desktop/settings.ts` (update `#keysHeading` to `${profile.label} keys` and toggle `[data-verified]` badges via `isKeyVerified`).
   - Update/add tests in `src/injector.test.ts`, `src/engine.test.ts` (update the Live AI-correction test to use a verified `undo` profile with a weakening reason in `docs/weakenings/build-005-focus-and-backends.md`, and add tests for all-or-nothing unverified refusal, verified modifier combos, verified `prev_tooth`/`ten_to_fifteen`, comma-only `program_match` block, and software-agnostic focus notes), and `src/desktop/host.test.ts`. Run `pnpm test`, `pnpm run build:desktop`, `cargo fmt --check`, `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Stamp final commit `Verified: tests, checks`.

## Decision log

- Marked only `window_match: true` in `profiles/eaglesoft.json` and kept `program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, and `prev_tooth` explicitly `false`, matching `docs/spec.md` section 9, `CL-1`, and `INV-6`. Single digits 1 to 9 with `after_each_depth: "none"` remain allowed in Live mode because plain number keys were confirmed on-site.
- Split Slice 005 into Task 1 (`build/005-keymap-engine`) and Task 2 (`build/005-focus-and-backends`) to keep each PR small and reviewable within round limits.
- Task 1 builder: `parseKeySpec` peels `ctrl+`/`alt+`/`shift+` prefixes only while a non-empty base remains, so `+` and `shift++` parse as the plus key and `alt+` is refused. Modifier order is kept as written. Single-character base keys keep their case (as before); named keys and modifiers are lowercased.
- Task 1 builder: a blank or whitespace-only `program_match` stays valid (means "not set", as today); only a non-blank string with zero entries (`","`) is refused. Path-like entries are refused with one message.
- Task 1 builder: `ten_to_fifteen_keys` is validated whenever present, even if the style is not `custom`, so a typo is caught before someone switches to `custom`.
- Task 1 builder: `encodeActions` now returns `null` (refuse the phrase) if a command key fails to parse, instead of pushing a raw string. Validation already blocks this; it is a fail-closed backstop for profiles edited after load.
- Task 1 builder: `README.md` is head-agent only (`scripts/check-plans.mjs` `leadOnlyPaths`), so the builder could not edit it. The full proposed README patch is in the plan log for the head agent to apply.
- Task 1 R1 builder: any control character anywhere in `program_match` (even alone, like `"\n"`) is refused with the existing "file names, not paths" message; a blank or spaces-only value stays valid as "not set".
- Task 2 builder: Live checks a missing key ("not set") before unchecked keys. `named_vk` uses numeric codes, matched to `windows-sys` by a Windows test. Changing `ten_to_fifteen_keys` unchecks `ten_to_fifteen`; `saveForm` keeps `verified` for untouched values and `ten_to_fifteen_keys`. Details: plan log.
- Task 2 R1: see plan log.

## Review

Task 1 (`005-1`, PR #45):
Round 1 (2026-12-04): reviewed 5e59144, changes needed, 2 important (Astra receipt 005-1-192a2c76.json) and 0 important, 1 nit (Neon High approve).
Round 2 (2026-12-04): reviewed 2cf6dcc, approve, 0 findings (Astra receipt 005-1-bdb8e300.json + Neon High, LEVEL deep, CL-1 ok, weakening allowed). Merged PR #45 at 6991bc0.

Task 2 (`005-2`, PR #50):
Round 1 (2026-12-04): reviewed 16869ad, changes needed, 3 important (Astra receipt 005-2-6d726b5b.json, SECURITY open) and 2 important, 1 nit (Neon High).
Round 2 (2026-12-04): reviewed 4272a2f, changes needed, 2 important (Astra receipt 005-2-00fd324a.json, SECURITY open) and 0 findings (Neon High approve).
