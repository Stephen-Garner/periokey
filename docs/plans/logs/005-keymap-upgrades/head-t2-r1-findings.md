# Slice 005 Task 2 (`005-2`) Round 1 Review Findings

Reviewed commit: `16869ad` (`origin/build/005-focus-and-backends`, PR #50)
Official receipt: `docs/receipts/005-2-6d726b5b.json` (Codex Astra: `changes needed`, 3 important, 0 nit, `SECURITY: open`, all 4 weakenings allowed; Gemini 4 Neon High: `changes needed`, 2 important, 1 nit, all 4 weakenings allowed).
Note: GitHub Actions `CI/checks` and `CI/windows-desktop` (including Windows `cargo test` and NSIS build) both passed on `16869ad`.

## Findings to address

- **R1.1 Important** (`src/engine.ts:249`, `src/injector.ts`, `src/win-helper.ps1`, INV-4 / SECURITY):
  - Live mode on the local Node host (`src/server.ts`) can type into the wrong program: `src/engine.ts` only checks `!targetProgram()` when `deps.noProgramNote` is set (which `src/server.ts` omits), AND `src/injector.ts` + `src/win-helper.ps1` check only `windowMatch` and ignore `programMatch`. Another program with a matching title can receive live chart entries.
  - **Fix**:
    1. In `src/engine.ts`, require `targetProgram()` unconditionally in Live mode for BOTH hosts (remove the `deps.noProgramNote &&` condition, falling back to a clear default software-agnostic note like `'Set "program_match" in the active profile (for example Eaglesoft.exe, or chrome.exe, msedge.exe) to use Live mode.'` when `deps.noProgramNote` is omitted).
    2. In `src/injector.ts`: update `focusCommand(windowMatch, programMatch = "")` to send `F\t<matchB64>\t<programB64>` and `typeCommand(keys, delayMs, windowMatch = "", programMatch = "")` to send `K\t<delayMs>\t<matchB64>\t<programB64>\t...keys`, and pass `programMatch` through `windowsInjectorFromProcess` on both `focusCheck` and `type`.
    3. In `src/win-helper.ps1`: update `PkWin` with `GetWindowThreadProcessId`, `OpenProcess` (`PROCESS_QUERY_LIMITED_INFORMATION = 0x1000`), `QueryFullProcessImageNameW`, and `CloseHandle` (matching `src-tauri/src/keys.rs`, never returning or logging paths or titles); add `ProgramMatches(IntPtr h, string programMatch)` splitting `programMatch` on `,`, trimming, ignoring empty entries, returning `false` when empty/comma-only, and matching the executable file name case-insensitively; make `WindowMatches(IntPtr h, string needle)` return `false` when `needle` is empty; add `TargetMatches(IntPtr h, string windowMatch, string programMatch)` requiring BOTH `ProgramMatches` AND `WindowMatches`; update `F` and `K` handlers to decode `$program` (base64, default `""` if omitted) and enforce `TargetMatches` before typing AND before every single key in the loop!
    4. Tests: update existing Live tests in `src/engine.test.ts` and `src/injector.test.ts` (documenting any updated existing assertions in `docs/weakenings/build-005-focus-and-backends.md`), AND add new Node-host tests proving: (a) Live start without `noProgramNote` is refused when `program_match` is missing or comma-only; (b) `focusCommand` and `typeCommand` carry base64 `programMatch` (including comma-separated lists like `chrome.exe, msedge.exe`); (c) `windowsInjectorFromProcess` passes `programMatch` to the helper and when the title matches but the program differs (`F\tMISMATCH` or `LOST_FOCUS 0`), Live mode pauses and types zero keys!

- **R1.2 Important** (`src/desktop/host.ts:101`):
  - Changing `bleeding_steps_back_first` (e.g. `false` -> `true`) changes what the `bleeding` action types (`B` vs `Left, B, Right`), yet `profilesWith` did not treat a change to `bleeding_steps_back_first` as invalidating `verified.bleeding`.
  - **Fix**: In `src/desktop/host.ts` (`profilesWith` / `mergeVerified`), treat `bleeding_steps_back_first` differing from `base.bleeding_steps_back_first` as a change to `bleeding`, resetting `verified.bleeding = false` unless `edit.verified.bleeding` is explicitly provided. Add a unit test in `src/desktop/host.test.ts` proving changing `bleeding_steps_back_first` on `generic` marks `bleeding` unverified and causes Live mode (`unverifiedKeysForActions`) to refuse bleeding until re-verified.

- **R1.3 Important** (`src/desktop/save-form.ts:54-71, 105`, caught by both Astra and Neon High):
  - `saveForm` rebuilds `profileEdits[profile]` only from the fields present in `desktop/settings.html` (which omits `after_each_depth` and `bleeding_steps_back_first`), and `keptFromEdit` compared `fresh[field] === shown[field]` even for verifiable fields absent from the form (`after_each_depth`). Saving an unrelated setting (such as hotkey or mic) silently wipes saved `after_each_depth` / `bleeding_steps_back_first` edits AND drops `verified.after_each_depth`!
  - **Fix**: In `src/desktop/save-form.ts`, collect the set of field names present in `form.keyFields()`. Preserve saved non-form profile fields from `previous` (such as `after_each_depth`, `bleeding_steps_back_first`, `ten_to_fifteen_keys`) whenever the form has no field for them, and for any verifiable field NOT in `form.keyFields()`, preserve boolean `previous.verified[field]` instead of comparing against `undefined` in `fresh`. Add regression tests in `src/desktop/save-form.test.ts` using a form with the 8 fields from `desktop/settings.html` (no `after_each_depth` or `bleeding_steps_back_first` inputs) proving that changing only the hotkey preserves `after_each_depth: "tab"`, `bleeding_steps_back_first: true`, `verified.after_each_depth: true`, and the resulting encoded key sequence!

- **R1.4 Important** (Neon High Finding 2, `src/desktop/save-form.ts:62-69`):
  - If `settings.json` has malformed `"profileEdits": { "eaglesoft": { "verified": null } }` (or an array/non-object), `keptFromEdit` only checked `verified === undefined` and crashed with `TypeError: Cannot read properties of null` before `profilesWith` validation ran, preventing recovery from Settings.
  - **Fix**: Guard `typeof verified !== "object" || verified === null || Array.isArray(verified)` before indexing `verified` in `keptFromEdit` (treating malformed `previous.verified` as empty so saving clean form values recovers cleanly instead of crashing). Add a regression test in `src/desktop/save-form.test.ts`.

- **R1.5 Nit** (Neon High Finding 3, `src/desktop/host.ts:119-123`):
  - In `mergeVerified`, skipping overwrite only when `typeof editVerified[field] === "boolean"` caused invalid non-boolean `edit.verified[field]` values (like `{ window_match: "yes" }`) to be silently overwritten with `false` when `window_match` also changed, bypassing `validateProfile`'s rejection.
  - **Fix**: Check `Object.hasOwn(editVerified, field) && editVerified[field] !== undefined` so non-boolean values pass through to `validateProfile` and are rejected consistently. Add a unit test in `src/desktop/host.test.ts`.

## Required files on the PR branch

1. Merge `origin/main` into the PR branch (using a local `build/005-focus-and-backends-fix1` branch from `origin/build/005-focus-and-backends` if `build/005-focus-and-backends` is checked out in another worktree, then pushing `git push origin HEAD:build/005-focus-and-backends`).
2. Add answers in `docs/findings/build-005-focus-and-backends.md` (10 to 300 chars per note, exact format):
   - `- R1.1 Important: fixed: ...`
   - `- R1.2 Important: fixed: ...`
   - `- R1.3 Important: fixed: ...`
   - `- R1.4 Important: fixed: ...`
   - `- R1.5 Nit: fixed: ...`
3. Update `docs/weakenings/build-005-focus-and-backends.md` if `node scripts/test-changes.mjs` flags any updated test assertions (keep the filename matching the PR branch `build-005-focus-and-backends.md`!).
4. Run `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`, `pnpm run build:desktop`, `cargo fmt --check` and `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Prove each Important fix with a test that fails without it (CORE-9). Stamp product-code commit `Verified: tests, checks`.
