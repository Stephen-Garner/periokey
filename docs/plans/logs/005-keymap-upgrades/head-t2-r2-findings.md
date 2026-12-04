# Slice 005 Task 2 (`005-2`) Round 2 Review Findings

Reviewed commit: `4272a2f` (`origin/build/005-focus-and-backends`, PR #50)
Official receipt: `docs/receipts/005-2-00fd324a.json` (Codex Astra: `changes needed`, 2 important, 0 nit, `SECURITY: open`, all 4 weakenings allowed; Gemini 4 Neon High: `approve`, 0 important, 0 nit, `SECURITY: clear`, all 4 weakenings allowed).

## Findings to address

- **R2.1 Important** (`src/desktop/save-form.ts:66`):
  - Settings cannot repair an invalid hidden (non-form) value in `settings.profileEdits[profile]`. Example: `settings.profileEdits.generic.after_each_depth = "invalid"` (or invalid `bleeding_steps_back_first` or invalid `ten_to_fifteen_keys`). Because `profilesSafe` falls back to defaults, Settings opens and shows the default profile, but `saveForm` copies the invalid hidden value from `previous` into `next.profileEdits[profile]` and then `profilesWith(next.profileEdits)` rejects the save, leaving the user stuck with no UI input to fix it.
  - **Fix**: In `src/desktop/save-form.ts`, validate each hidden (non-form) field copied from `previous` before keeping it (for example, test each hidden key `[field, value]` against the shipped base profile with `profilesWith({ [profile]: { [field]: value } })` or validate per field, and if invalid, omit that invalid hidden field so the shipped default recovers cleanly! Also if a hidden verifiable field like `after_each_depth` or `ten_to_fifteen_keys` was invalid and dropped, do not preserve `verified[field]` for it). Add a regression test in `src/desktop/save-form.test.ts` reproducing `generic.after_each_depth: "invalid"` (and invalid hidden `bleeding_steps_back_first` / `ten_to_fifteen_keys`), saving an unrelated setting (such as hotkey), confirming Save succeeds cleanly, drops the invalid hidden value back to the default profile, and keeps valid hidden values intact.

- **R2.2 Important** (`src/injector.test.ts:329`, `src/win-helper.ps1`, SECURITY):
  - The wrong-program test in `src/injector.test.ts` uses a fake helper that emits `F\tMISMATCH` and `LOST_FOCUS 0` itself, so removing `ProgramMatches` / `TargetMatches` from the real `src/win-helper.ps1` would leave the test suite green.
  - **Fix**:
    1. In `src/win-helper.ps1`: extract pure testable static methods on `PkWin` (`ProgramMatchesPath(string path, string programMatch)` used by `ProgramMatches(IntPtr h, string programMatch)`, and `RunKeys(string[] keys, int start, Func<bool> beforeFirst, Func<bool> beforeEach, Action<string> send)` or equivalent pure helper used by the `K` handler so the exact first-key and between-keys checking logic is shared and executable!), AND add an optional `-SelfTest` `param([switch]$SelfTest)` mode at the top of `src/win-helper.ps1` that loads `PkWin` (without opening stdin/pill/Win32 hooks) and exercises:
       - `ProgramMatchesPath` for exact match (`Eaglesoft.exe`), multi-exe comma match (`chrome.exe, msedge.exe`), mismatch (`notepad.exe`), substring non-match (`mychrome.exe`), empty, and comma-only `programMatch`;
       - First-key refusal (`LOST_FOCUS 0`, 0 keys sent) when title matches but program differs;
       - Between-keys focus/program switch (`LOST_FOCUS 1`, only 1 of 3 keys sent) when the foreground window or program changes between key 1 and key 2!
       (Exit 0 on pass, non-zero with message on failure.)
    2. In `src/injector.test.ts`:
       - Always (on macOS, Linux, and Windows, never skipped):
         (a) Read the real `src/win-helper.ps1` file and verify that `ProgramMatches` calls `ProgramMatchesPath`, `WindowMatches` returns `false` on empty needle, `TargetMatches` requires BOTH `ProgramMatches` and `WindowMatches`, `Focus` calls `TargetMatches`, the `F` handler decodes `$program` from `$fparts[2]` and calls `Focus($match, $program)`, and the `K` handler decodes `$program` from `$parts[3]` and checks `TargetMatches` BEFORE the first key (`LOST_FOCUS 0`) AND inside the per-key loop BEFORE `SendWait` (`LOST_FOCUS $sent`) so removing either guard from `src/win-helper.ps1` immediately fails the test on every OS!
         (b) Test `windowsInjectorFromProcess` on BOTH first-key wrong-program refusal (`LOST_FOCUS 0`) and between-keys focus/program loss (`LOST_FOCUS 1` of 3 keys).
       - On Windows (`if (process.platform === "win32")`, inside the test so `windows-latest` CI runs it live with zero skipped tests on macOS/Ubuntu): spawn `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <path to src/win-helper.ps1> -SelfTest` and assert exit code 0! That compiles and executes the real C# `PkWin` code on Windows CI.

## Required files on the PR branch

1. Merge `origin/main` into the PR branch (using a local `build/005-focus-and-backends-fix2` branch from `origin/build/005-focus-and-backends`, then pushing `git push origin HEAD:build/005-focus-and-backends`).
2. Append Round 2 answers in `docs/findings/build-005-focus-and-backends.md` (keeping R1.1..R1.5 intact, 10 to 300 chars per note):
   - `- R2.1 Important: fixed: ...`
   - `- R2.2 Important: fixed: ...`
3. Update `docs/weakenings/build-005-focus-and-backends.md` (every line <= 300 chars!) if `node scripts/test-changes.mjs` flags any file.
4. Run `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`, `pnpm run build:desktop`, `cargo fmt --check` and `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Prove both fixes with tests that fail without them (CORE-9). Stamp product-code commit `Verified: tests, checks`.
