# Slice 005 Task 2 (`005-2`) Round 3 Review Findings

Reviewed commit: `8efdd18` (`origin/build/005-focus-and-backends`, PR #50)
Official receipt: `docs/receipts/005-2-d044125a.json` (Codex Astra: `changes needed`, 1 important, 0 nit; Gemini 4 Neon High: `changes needed`, 1 important, 0 nit, exact same finding; R2.2 accepted and closed by both; `CI/windows-desktop` passed on `8efdd18`, including `win-helper.ps1 -SelfTest`).

## Single finding to address

- **R3.1 Important** (`src/desktop/save-form.ts:91-98`, INV-6 / R2.1 completion, reported by both Astra and Neon High):
  - `keptFromEdit` can transfer `verified: true` onto a different key or keep `verified: true` after a companion hidden field is dropped during R2.1 recovery:
    1. **Fallback `shown` promotes unverified defaults**: when `settings.profileEdits[profile]` has any invalid hidden field (such as `after_each_depth: "invalid"`), `profilesSafe` falls back to the shipped base profile (`shown`), so Settings displays e.g. Eaglesoft's shipped default `bleeding: "b"`. On Save, `fresh.bleeding === shown.bleeding` (`"b" === "b"`) is trivially `true` even though the office previously checked `old.bleeding = "alt+g"` (`old.verified.bleeding = true`). `keptFromEdit` copies `verified.bleeding: true` onto the unverified shipped default `"b"`.
    2. **Dropped companion hidden fields keep parent's `verified` flag**: `bleeding` also depends on `bleeding_steps_back_first`, and `ten_to_fifteen` also depends on `ten_to_fifteen_keys`. When an invalid `bleeding_steps_back_first` (e.g. `"yes"`) or invalid `ten_to_fifteen_keys` is dropped during R2.1 recovery, `keptFromEdit` still kept `verified.bleeding: true` or `verified.ten_to_fifteen: true`.
    3. **Regression test gap (`src/desktop/save-form.test.ts:313-352`)**: the existing R2.1 test wrote `verified: { [field]: true }` (putting non-verifiable keys `bleeding_steps_back_first` / `ten_to_fifteen_keys` into `verified`), used `generic`, and asserted `saved.verified?.bleeding === true` even after `bleeding_steps_back_first` was dropped.
  - **Fix**:
    1. In `src/desktop/save-form.ts` (`keptFromEdit`):
       - Look up the shipped base profile `const base = profilesWith({}).get(profile);` (not the `profilesSafe` fallback `shown`).
       - For each `field` in `VERIFIABLE_KEYS`, compute:
         - The previously checked effective value: `prevVal = Object.hasOwn(old, field) ? old[field] : base?.[field]`.
         - The resulting saved effective value: `nextVal = onForm.has(field) ? (Object.hasOwn(fresh, field) ? fresh[field] : base?.[field]) : (Object.hasOwn(kept, field) ? kept[field] : base?.[field])`.
       - Keep `oldVerified[field]` (when `typeof oldVerified[field] === "boolean"`) ONLY IF:
         - `nextVal === prevVal`, AND
         - If `field === "bleeding"`: `(Object.hasOwn(kept, "bleeding_steps_back_first") ? kept.bleeding_steps_back_first : base?.bleeding_steps_back_first) === (Object.hasOwn(old, "bleeding_steps_back_first") ? old.bleeding_steps_back_first : base?.bleeding_steps_back_first)` (so dropping an invalid `bleeding_steps_back_first` or changing it drops `verified.bleeding`), AND
         - If `field === "ten_to_fifteen"`: deep-equality check between `(Object.hasOwn(kept, "ten_to_fifteen_keys") ? kept.ten_to_fifteen_keys : base?.ten_to_fifteen_keys)` and `(Object.hasOwn(old, "ten_to_fifteen_keys") ? old.ten_to_fifteen_keys : base?.ten_to_fifteen_keys)` (using `sameTenToFifteenKeys` or equivalent, so dropping an invalid `ten_to_fifteen_keys` drops `verified.ten_to_fifteen`).
       - Note: double-check `profilesWith` (`src/desktop/host.ts`) does not need changes, or export `sameTenToFifteenKeys` from `src/desktop/host.ts` to avoid duplicating comparison logic!
    2. In `src/desktop/save-form.test.ts`:
       - Fix the R2.1 test assertions (so invalid `bleeding_steps_back_first` with `verified: { bleeding: true }` drops `verified.bleeding`, and invalid `ten_to_fifteen_keys` with `verified: { ten_to_fifteen: true }` drops `verified.ten_to_fifteen`, testing on `eaglesoft` where shipped defaults are `verified: false`!).
       - Add the exact Astra + Neon regression test on `eaglesoft`: saved `profileEdits.eaglesoft = { bleeding: "alt+g", verified: { bleeding: true }, after_each_depth: "invalid" }`, form filled from fallback `profilesSafe` (`bleeding: "b"`), click Save -> returns `"Saved."`, drops `after_each_depth`, saves `bleeding: "b"`, and `profilesWith(saved.profileEdits).get("eaglesoft")?.verified?.bleeding` is `false` (NEVER promoted to `true`!). Also verify the same for `ten_to_fifteen: "custom"` + `verified: { ten_to_fifteen: true }` + `after_each_depth: "invalid"` falling back to `ten_to_fifteen: "not_set"`!

## Required files on the PR branch

1. Merge `origin/main` into the PR branch (using a local `build/005-focus-and-backends-fix3` branch from `origin/build/005-focus-and-backends`, then pushing `git push origin HEAD:build/005-focus-and-backends`).
2. Append Round 3 answer in `docs/findings/build-005-focus-and-backends.md` (keeping R1.1..R2.2 intact, 10 to 300 chars):
   - `- R3.1 Important: fixed: ...`
3. Check `docs/weakenings/build-005-focus-and-backends.md` (every line <= 300 chars!) and `docs/plans/active/005-keymap-upgrades.md` (keep <= 12288 bytes; put detailed notes in `docs/plans/logs/005-keymap-upgrades.md`).
4. Run `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`, `pnpm run build:desktop`, `cargo fmt --check` and `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Prove R3.1 fails without the fix (CORE-9). Stamp product-code commit `Verified: tests, checks`.
