# Slice 005 Task 2 (`005-2`) Round 4 Review Findings (Final Grace Round)

Reviewed commit: `3b88f20` (`origin/build/005-focus-and-backends`, PR #50)
Official receipt: `docs/receipts/005-2-9a64af65.json` (Codex Astra: `changes needed`, 1 important, 0 nit; Gemini 4 Neon High: `approve`, 0 important, 0 nit, `SECURITY: clear`; `CI/checks` and `CI/windows-desktop` both green on `3b88f20`).

## Single finding to address

- **R4.1 Important** (`src/desktop/host.ts:95`, SECURITY / INV-6):
  - `sameChecked` used `JSON.stringify([a.ten_to_fifteen, a.ten_to_fifteen_keys]) === JSON.stringify([b.ten_to_fifteen, b.ten_to_fifteen_keys])`. Because `JSON.stringify` converts `undefined` inside an array into `null`, `ten_to_fifteen_keys: null` (invalid, dropped by Save) compared equal to `ten_to_fifteen_keys: undefined` (missing), keeping `verified.ten_to_fifteen: true` after dropping the invalid `null` map!
  - **Fix**:
    1. In `src/desktop/host.ts`: replace the `JSON.stringify`-based `sameValue` and array-wrapping `valueOf` with a clean recursive `sameValue(a: unknown, b: unknown): boolean` using `Object.is`, array element comparison, and own-key plain-object comparison (so `undefined` and `null` are never equal, `NaN` and `null` are never equal, and plain objects compare independent of key order), and compare `ten_to_fifteen` separately from `ten_to_fifteen_keys` and `bleeding` separately from `bleeding_steps_back_first` inside `sameChecked(a, b, field)`.
    2. In `src/desktop/save-form.test.ts` (and `src/desktop/host.test.ts`): add regression tests covering `ten_to_fifteen_keys: null` (and `bleeding_steps_back_first: null`) on `eaglesoft` with `verified: { ten_to_fifteen: true, bleeding: true }`, proving Save drops the invalid `null` value AND clears the corresponding `verified` flag (`false`), and proving `sameChecked` treats `undefined` vs `null` as unequal while treating equivalent `ten_to_fifteen_keys` objects (even with different key order) as equal.

## Required files on the PR branch

1. Merge `origin/main` into the PR branch (using a local `build/005-focus-and-backends-fix4` branch from `origin/build/005-focus-and-backends`, then pushing `git push origin HEAD:build/005-focus-and-backends`).
2. Append Round 4 answer in `docs/findings/build-005-focus-and-backends.md` (keeping R1.1..R3.1 intact, 10 to 300 chars):
   - `- R4.1 Important: fixed: ...`
3. Check `docs/weakenings/build-005-focus-and-backends.md` (every line <= 300 chars) and keep `docs/plans/active/005-keymap-upgrades.md` <= 12288 bytes (put detailed notes in `docs/plans/logs/005-keymap-upgrades.md`).
4. Run `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`, `pnpm run build:desktop`, `cargo fmt --check` and `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Prove R4.1 fails without the fix (CORE-9). Stamp product-code commit `Verified: tests, checks`.
