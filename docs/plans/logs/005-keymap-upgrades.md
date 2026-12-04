# 005: Keymap engine upgrades for Eaglesoft and all dental software log

## 2026-12-04 builder: Task 1 keymap engine upgrades, verified flags, profiles, README

Status per item:

- `src/keymap.ts`: done. `f1`..`f12` in `NAMED_KEYS`; `parseKeySpec`; `TEN_TO_FIFTEEN_STYLES` adds `plus_then_digit`, `shift_digit`, `alt_digit`, `custom`; `ten_to_fifteen_keys` validated and required for `custom`; `encodeDepth` for the new styles; `parseKeySpec` used in `validateProfile` and `encodeActions`; `describeKey` shows `F1`..`F12`; `parseProgramMatch` and the comma-only and path checks; `VERIFIABLE_KEYS`, `VerifiableKey`, `VerifiedMap`, `verified` validation, `isKeyVerified` (fail-closed), `unverifiedKeysForActions`.
- `profiles/eaglesoft.json`: done. `verified` has `window_match: true`, the other 7 keys `false`.
- `profiles/generic.json`: done. `verified` has `window_match: false`, `program_match: false`, the 6 action keys `true`.
- `README.md`: NOT done by the builder. `scripts/check-plans.mjs` lists `README.md` as head-agent only, so `merge-pr.mjs --check` fails if a builder edits it. The proposed patch is below for the head agent to apply on a lead branch.
- `src/keymap.test.ts`: done. 12 new tests (25 total), against the real `profiles/*.json` plus invalid inputs. No existing test changed.

What the runs showed:

- `node --test src/keymap.test.ts`: 25 pass, 0 fail.
- Neighbor files still pass with the new `verified` field: `src/engine.test.ts` 45 pass, `src/injector.test.ts` 19 pass, `src/desktop/host.test.ts` 20 pass, `src/desktop/settings-state.test.ts` 4 pass.
- `docs/verify.md` practice recipe on port 4327 (driven over the page's `/ws` socket with the same `profile` and `simulate` messages the page sends): generic profile gave `3 2 B`, then `1 2` for "twelve", then `⌫` for "back"; no server errors. Server stopped by PID.
- Tests that prove each feature: "parseKeySpec reads modifier chords...", "parseKeySpec refuses empty, dangling...", "every F1 to F12...", "command keys can be modifier chords and F keys", "the new ten to fifteen styles...", "custom ten to fifteen types exactly...", "custom ten to fifteen keys are checked...", "program_match lists one or more...", "shipped profiles mark Eaglesoft keys unverified...", "isKeyVerified fails closed...", "verified must be an object...", "unverifiedKeysForActions names each...".

Handoff:

- Code commit: `0594ab2`. Files: `src/keymap.ts` (engine upgrades), `src/keymap.test.ts` (tests), `profiles/eaglesoft.json` and `profiles/generic.json` (`verified` flags), this plan's Decision log, this log.
- Left for Task 2: Live-mode enforcement of `unverifiedKeysForActions` in `src/engine.ts` (until then only the existing `prev_tooth` Live refusal applies), `parseProgramMatch` in `engine.ts`, OS backends, and Settings.
- Trap for Task 2: `src/desktop/settings.ts` fills the `ten_to_fifteen` select from `TEN_TO_FIFTEEN_STYLES`, so it now offers `custom`. Picking `custom` in Settings without `ten_to_fifteen_keys` makes the profile fail validation. Task 2 should hide `custom` there or handle the error.
- Trap: the injector already sends `mods`, but `f1`..`f12` are not in `SENDKEYS_NAMED`, `MAC_KEY_CODES`, or `keys.rs` yet (Task 2). Until then a profile using an F key would validate but not type in Live mode.

### Proposed README.md patch (head agent to apply)

The patch adds `program_match` and `verified` rows, marks `undo`, `skip`, and `after_each_depth` as not checked, adds "How to write a key", "Ways to type 10 to 15", and "Verified keys" sections, and updates on-site steps 2 to 5 so the checker sets `verified.<key>` to `true` (Alt+g now works as `alt+g`). Unchecked Eaglesoft keys stay marked unverified (`CL-1`). Note: the "Verified keys" section says Live mode refuses unchecked keys; that becomes true when Task 2 merges.

```diff
diff --git a/README.md b/README.md
index 8439ec7..9ce81af 100644
--- a/README.md
+++ b/README.md
@@ -52,15 +52,61 @@ Eaglesoft is the default profile: `profiles/eaglesoft.json`. Each line is one se
 
 | Setting | Now | What it means |
 |---|---|---|
-| `window_match` | `Perio Exam` | PerioKey types only while a window with this in its title is in front. Eaglesoft's perio window is titled `New Perio Exam for - <Patient> (<ID>)` |
+| `window_match` | `Perio Exam` | PerioKey types only while a window with this in its title is in front. Eaglesoft's perio window is titled `New Perio Exam for - <Patient> (<ID>)`. **Checked on-site** |
+| `program_match` | not set | Optional. The program's file name, such as `Eaglesoft.exe`. List several with commas: `chrome.exe, msedge.exe`. File names only, never a folder path. Not checked yet |
 | `ten_to_fifteen` | `not_set` | How to type 10 to 15. **Not known yet**, so PerioKey refuses 10 to 15 (buzz, nothing typed) |
 | `bleeding` | `b` | Key that marks bleeding. Not checked yet (see step 3) |
-| `undo` | `backspace` | Key for "back" |
-| `skip` | `right` | Key for "skip" |
-| `after_each_depth` | `none` | Extra key after each depth: none, tab, enter, or space |
+| `undo` | `backspace` | Key for "back". Not checked yet (see step 4) |
+| `skip` | `right` | Key for "skip". Not checked yet (see step 4) |
+| `after_each_depth` | `none` | Extra key after each depth: none, tab, enter, or space. Not checked yet (see step 1) |
 | `inter_key_delay_ms` | `40` | Wait between keys, in milliseconds. Raise it if keys get lost |
-| `prev_tooth` | `left` | Key that jumps back one 3-site group, for "redo that tooth". Not checked yet (see step 5), so Live mode refuses it |
+| `prev_tooth` | `left` | Key that jumps back one 3-site group, for "redo that tooth". Not checked yet (see step 5) |
 | `bleeding_steps_back_first` | `false` | If true, bleeding presses Left, then the bleeding key, then Right |
+| `verified` | see below | Which keys a person has checked in the real software |
+
+### How to write a key
+
+A key setting (`bleeding`, `undo`, `skip`, `prev_tooth`) holds one key:
+
+- One character: `b`, `g`, `/`, `+`.
+- A named key: `backspace`, `delete`, `left`, `right`, `up`, `down`, `tab`, `enter`, `space`, or `f1` to `f12`.
+- A combo (keys held together): put `ctrl+`, `alt+`, or `shift+` in front, such as `alt+g`, `ctrl+z`, or `ctrl+shift+f1`. Each one may appear once. `shift++` means Shift and the plus key.
+
+Upper and lower case do not matter for `ctrl`, `alt`, `shift`, and named keys. Anything else (`meta+g`, `alt+`, `alt+alt+g`) is refused when PerioKey starts.
+
+### Ways to type 10 to 15
+
+Set `ten_to_fifteen` to one of these. The examples type 12:
+
+| Style | Keys for 12 |
+|---|---|
+| `two_digits` | 1, then 2 |
+| `ctrl_digit` | Ctrl+2 |
+| `alt_digit` | Alt+2 |
+| `shift_digit` | Shift+2 |
+| `slash_then_digit` | /, then 2 |
+| `minus_then_digit` | -, then 2 |
+| `plus_then_digit` | +, then 2 |
+| `alt_equals_digit` | Alt+=, then 2 |
+| `shift_one_digit` | Shift+1, then 2 |
+| `custom` | Whatever `ten_to_fifteen_keys` lists for `"12"` |
+| `not_set` | Nothing; PerioKey refuses 10 to 15 |
+
+For `custom`, list all six depths. Each value is one key, or a list of keys typed in order:
+
+```json
+"ten_to_fifteen": "custom",
+"ten_to_fifteen_keys": {
+  "10": "f10", "11": ["ctrl+1", "1"], "12": "alt+2",
+  "13": "alt+3", "14": "alt+4", "15": "alt+5"
+}
+```
+
+### Verified keys
+
+`verified` marks which keys a person has checked in the real dental software. Each entry is `true` (checked) or `false` (not checked). A key left out counts as not checked. The keys it can list are `window_match`, `program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, and `prev_tooth`.
+
+In Eaglesoft, only `window_match` is `true`. Everything else stays `false` until someone checks it on-site and notes who checked it and when. Plain single digits 1 to 9 are always allowed, since number keys were checked on-site. Practice mode uses every key, checked or not. Only change a flag to `true` after you have seen the key work in a practice patient's chart.
 
 Checked on-site in Eaglesoft:
 
@@ -71,10 +117,10 @@ Checked on-site in Eaglesoft:
 Still to check by hand, once, in a **practice patient's** perio chart (about 30 seconds):
 
 1. **Single digits.** Type `3`. Does the cursor jump to the next site by itself? If it needs Tab or Enter, set `after_each_depth`.
-2. **10 mm or more.** Find how Eaglesoft takes 12 (Ctrl+2? a key and then 2?). Set `ten_to_fifteen` to the match: `ctrl_digit` (Ctrl+2), `minus_then_digit` (- then 2), `slash_then_digit` (/ then 2), `alt_equals_digit` (Alt+= then 2), `shift_one_digit` (Shift+1 then 2), or `two_digits` (1 then 2).
-3. **Bleeding.** Eaglesoft's button reads `Bleedin_g_`, with the `g` underlined. An underlined letter is a keyboard shortcut. After typing a depth, try `b`, then `g`, then `Alt+g`. Use the one that marks the site. For `g`, set `bleeding` to `g`. `Alt+g` needs a small code change first (a profile key cannot hold Alt yet), so tell the builder. If it marks the next site instead of the one just typed, set `bleeding_steps_back_first` to `true`.
-4. **Undo and skip.** Check that Backspace clears the last site and Right arrow skips one.
-5. **Redo a tooth.** `prev_tooth` is `left`, a guess: it should jump back one group of 3 sites. It is **not checked yet**, so "redo that tooth" works only in Practice. Press Left once after a full tooth and see where the cursor lands. If it lands at the start of that tooth's 3 sites, tell the builder so Live mode can use it.
+2. **10 mm or more.** Find how Eaglesoft takes 12 (Ctrl+2? a key and then 2?). Set `ten_to_fifteen` to the matching style from the table above, or use `custom` and list the keys. Then set `verified.ten_to_fifteen` to `true`.
+3. **Bleeding.** Eaglesoft's button reads `Bleedin_g_`, with the `g` underlined. An underlined letter is a keyboard shortcut. After typing a depth, try `b`, then `g`, then `Alt+g`. Use the one that marks the site. For `g`, set `bleeding` to `g`. For `Alt+g`, set it to `alt+g`. Then set `verified.bleeding` to `true`. If it marks the next site instead of the one just typed, set `bleeding_steps_back_first` to `true`.
+4. **Undo and skip.** Check that Backspace clears the last site and Right arrow skips one. If they do, set `verified.undo` and `verified.skip` to `true`.
+5. **Redo a tooth.** `prev_tooth` is `left`, a guess: it should jump back one group of 3 sites. It is **not checked yet**, so "redo that tooth" works only in Practice. Press Left once after a full tooth and see where the cursor lands. If it lands at the start of that tooth's 3 sites, set `verified.prev_tooth` to `true`.
 The only other profile is `generic` (any notepad or grid, for testing). It types 10 to 15 as two digits.
 
 ## Live mode on Windows
```

## 2026-12-04 builder: Task 1 Round 1 review fixes (R1.1, R1.2)

- R1.1 done: merged `origin/main` into the branch (merge commit `22c7b86`), so `README.md` now has the PR #46 text. `README.md` was not edited by the builder.
- R1.2 done: `programMatchProblems` in `src/keymap.ts` checks the raw `program_match` for control characters before split and trim. New test "program_match refuses control characters anywhere, even at entry edges" in `src/keymap.test.ts` covers `"chart.exe\n,other.exe"`, `"\tchart.exe"`, `"Eaglesoft.exe\n"`, `"chrome.exe,\n,msedge.exe"`, `"\n"`, and DEL, and keeps spaces around commas passing. CORE-9: with the fix reverted the test fails (1 fail); restored, all 26 keymap tests pass.
- Run: no `docs/verify.md` section fits (validation-only change, no page behavior); the unit tests are the proof.
- Checks: `node scripts/merge-pr.mjs --check --fast` passed all 12 checks (test skipped by `--fast`). `node --test src/keymap.test.ts`: 26 pass, 0 fail.

Handoff: files changed are `src/keymap.ts` (raw control-char check), `src/keymap.test.ts` (new test), `docs/findings/build-005-keymap-engine.md` (R1.1, R1.2 answers), plus the plan Decision log and this note. Work was on local branch `build/005-keymap-engine-fix1` because `build/005-keymap-engine` is checked out in another worktree; pushed to `origin/build/005-keymap-engine`. Nothing left for this round.

## 2026-12-04 builder: Task 2 OS typing backends, Live verified enforcement, software-agnostic messages

Each item, with what the run showed and the test that proves it:

- Done: `focusProblem(status, windowMatch, profileLabel?)` names `profileLabel?.trim() || "Dental software"`. Test: "the not-focused note names the profile's software..." (`src/injector.test.ts`); engine passes the label ("live: the focus pause names the profile's software, not Eaglesoft").
- Done: `f1`..`f12` in `SENDKEYS_NAMED` (`{F1}`..`{F12}`) and `MAC_KEY_CODES` (122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111). `isolatedDesktopWarning` says "the dental software". Tests: "F1 to F12 become SendKeys..." and the extended isolated-desktop test.
- Done: engine uses `parseProgramMatch` in `targetProgram()` (cleaned list joined by `,`), label-based tooth-jump and missing-`prev_tooth` notes, and Live refusal of unchecked keys (buzz, zero keys, note "Not checked in <label> yet: <key names>. ..."). Practice still runs every key. Tests in `src/engine.test.ts`: one per unchecked key (bleeding, undo, skip, prev_tooth, ten_to_fifteen, after_each_depth), mixed all-or-nothing, checked modifier combos + F-key + prev_tooth + 10 to 15 typing, single digits 1 to 9 still type, missing prev_tooth key, Practice fills the chart, comma-only/blank `program_match` blocks Start, multi-program list reaches every check.
- Done: `src-tauri/src/keys.rs` `named_vk(key) -> Option<(u16, bool)>` (F1..F12 = 0x70..0x7B) used by `win::virtual_key`; `program_is` matches a comma list exactly, case-insensitively, and refuses empty or comma-only. Rust tests: `named_keys_map_to_windows_virtual_key_codes`, `program_may_list_several_file_names_split_by_commas`, `several_programs_still_need_the_title_to_match`, plus Windows-only `named_codes_equal_the_windows_constants`.
- Done: `profilesWith` merges `{ ...base.verified, ...edit.verified }` and sets `verified[field] = false` when an edit changes a field's value (for `ten_to_fifteen`, the style or `ten_to_fifteen_keys`) without an explicit `edit.verified[field]`. A non-object `verified` is passed through so validation refuses it. `saveForm` carries `ten_to_fifteen_keys` and keeps `verified` only for fields whose form value equals the value shown before. Tests in `src/desktop/host.test.ts` and `src/desktop/save-form.test.ts`.
- Done: pill `noProgramNote` is software-agnostic and mentions comma lists; Settings heading reads `${profile.label} keys` (`#keysHeading`), each key's `unverified` badge has `data-verified` and hides via `isKeyVerified`; the `ten_to_fifteen` dropdown is refilled in `fillKeys` and offers `custom` only when the profile has `ten_to_fifteen_keys` or is already `custom` (`tenToFifteenChoices`, in `host.ts` so it is testable).

Run (`docs/verify.md` practice page, port 4323, driven over its WebSocket): generic gave `3 2 B`, `1 2`, `⌫`; eaglesoft gave `3 2 B`, `(10-15 key not set for Patterson Eaglesoft)`, `⌫` (Practice still runs unchecked keys). No server errors. Server stopped by PID.

CORE-9: with each fix turned off the tests fail: Live refusal off, 8 engine fails; `verified` reset off, 2 host/save-form fails; `saveForm` carry off, 2 fails; `parseProgramMatch` off, 3 engine fails; `{F5}` removed, 1 injector fail; Rust `program_is` first-entry only, 2 Rust fails. All restored.

Checks: `node scripts/merge-pr.mjs --check --fast`: all 12 passed. `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`: all pass. `cargo fmt --check` clean, `cargo test`: 34 passed, `cargo clippy --all-targets`: no warnings. `pnpm run build:desktop`: built. `pnpm test` (full run): not run here; builders run single files, and merge runs it.

Handoff:
- Files: `src/focus.ts` (label in focus note), `src/injector.ts` (F-keys, agnostic warning), `src/engine.ts` (Live enforcement, program list, label notes), `src-tauri/src/keys.rs` (`named_vk`, multi-exe `program_is`, tests), `src/desktop/host.ts` (`verified` merge/reset, `tenToFifteenChoices`), `src/desktop/save-form.ts` (carry `verified` and `ten_to_fifteen_keys`), `src/desktop/pill.ts` (note), `src/desktop/settings.ts` + `desktop/settings.html` (heading, badges, dropdown), tests, `docs/weakenings/build-005-focus-and-backends.md`.
- Trap: the Windows Rust build could not be checked on macOS (`ring` needs Windows C headers), so `win::virtual_key` and the Windows-only test are checked only by Windows CI. Types were reasoned: `named_vk` gives `u16`, flags map to `KEYBD_EVENT_FLAGS`.
- Left: nothing in scope. `README.md` (head-only) could mention comma lists in `program_match` under Live mode; the Task 1 README text already covers it.
- Code commit: 03d3643.

## 2026-12-04 builder: Task 2 Round 1 review fixes (R1.1 to R1.5)

- R1.1 done: `src/engine.ts` refuses Live without `program_match` on both hosts (default note names `program_match` when the host gives none). `src/injector.ts` sends the program as base64 on `F` and `K`. `src/win-helper.ps1` adds `ProgramMatches` (file name, comma list, empty means no match), `WindowMatches` refuses an empty title, and `TargetMatches` needs both, checked before typing and before every key. Tests: "server live: a program file name of ... refuses Start even with no host note" (3), "server live: the title matches but another program is in front, so Live pauses and types nothing", "server live: the checked program in front lets the same phrase through" (`src/engine.test.ts`); "the Windows helper gets the program file name on every focus check and typed phrase" plus the updated command tests (`src/injector.test.ts`).
- R1.2 done: `valueOf` in `src/desktop/host.ts` treats `[bleeding, bleeding_steps_back_first]` as the bleeding value. Test: "stepping back before bleeding changes what bleeding types, so bleeding needs a new check" (also shows `unverifiedKeysForActions` names bleeding).
- R1.3 done: `keptFromEdit` in `src/desktop/save-form.ts` keeps every saved value with no input on the form, and keeps those checks. Test: "Save from the real Settings page keeps saved values and checks it has no field for" (8 real page fields; key sequence 3, Tab, Left, B, Right).
- R1.4 done: a `verified` that is not a plain object reads as no checks. Tests: "Save repairs a settings file whose saved checks are null / [] / "yes" instead of crashing".
- R1.5 done: `mergeVerified` skips the reset for any own, non-undefined edit check. Test: "a check that is not true or false is refused even when the edit also changes that key".
- CORE-9: each fix reverted on its own made its tests fail (engine refusal 3, focus command 2, bleeding 1, non-boolean 1, Save checks 1, Save values 1, malformed verified 3); restored, all pass.
- Run: not run. No `docs/verify.md` section covers Live mode or the desktop Settings page, and the Windows helper runs only on Windows CI and on-site. Practice mode is unchanged.
- Checks: listed in the commit and the report.

Handoff:
- Files: `src/engine.ts`, `src/injector.ts`, `src/win-helper.ps1` (program check), `src/desktop/host.ts` (bleeding check, non-boolean checks), `src/desktop/save-form.ts` (keep unshown values, malformed verified), their tests, `docs/findings/build-005-focus-and-backends.md`, `docs/weakenings/build-005-focus-and-backends.md`.
- Trap: `win-helper.ps1` C# was not compiled here (macOS). It mirrors `src-tauri/src/keys.rs`; the first real check is Windows CI only if a test loads the helper, otherwise on-site.
- Setup for the office: the Node host now also needs `program_match` in the profile for Live mode. README (head-only) could say so.
- Left: nothing in scope. Built on local branch `build/005-focus-and-backends-fix1`, pushed to `origin/build/005-focus-and-backends`.

Decisions (Task 2 R1 builder; the plan file is at its size cap, so they live here): the Node host's default note names `program_match`. The Windows helper reads the program with `QueryFullProcessImageNameW` and compares only the file name, never returning it. An F or K command with no program field reads as blank, so it never matches. `bleeding_steps_back_first` counts as part of `bleeding` for checks. Save keeps every saved profile value the Settings page has no input for; a malformed `verified` reads as no checks.

## 2026-12-04 builder: Task 2 Round 2 review fixes (R2.1, R2.2)

Branch `build/005-focus-and-backends` (merged `origin/main` first).

- R2.1 done. `src/desktop/save-form.ts`: `keptFromEdit` now gets the profile name. If all hidden (non-form) values plus the form's values validate, all are kept. Otherwise each hidden value is kept only if it validates alone with the form's values; an invalid one is dropped, so the shipped default comes back. A dropped value's `verified` flag is dropped too. Proof: 3 new tests in `src/desktop/save-form.test.ts` (invalid `after_each_depth`, `bleeding_steps_back_first`, `ten_to_fifteen_keys`). With the fix removed: 3 fail. With only the check-drop removed: 1 fails.
- R2.2 done. `src/win-helper.ps1`: new `PkWin.ProgramMatchesPath(path, list)` (used by `ProgramMatches`) and `PkWin.RunKeys(keys, start, beforeFirst, beforeEach, send)` (used by the `K` handler; checks before the first key, then before every key). New `-SelfTest` switch: checks exact, case, comma-list, other-program, substring, empty, comma-only, and no-path matches, plus all keys sent, first-key refusal (`LOST_FOCUS 0`), and program or window change after key 1 (`LOST_FOCUS 1`, 1 of 3 sent); exits 0 or 1. It loads `PkWin` only; no stdin, pill, or key watch. `src/injector.test.ts`: (a) reads the real script on every OS and checks each guard; (b) new between-keys `LOST_FOCUS 1` of 3 test (first-key `LOST_FOCUS 0` test already existed); (c) on Windows runs `powershell.exe ... -SelfTest` and needs exit 0 (returns early elsewhere, so 0 skipped). Mutation proof on macOS: removing the program check in `TargetMatches`, the per-key check, the first-key check, `ProgramMatchesPath` in `ProgramMatches`, the program in `F`, or the K first guard each made 1 test fail.
- Not proven here: PowerShell is not on this Mac, so the `-SelfTest` code and the new `RunKeys` call have not been run. Windows CI (`windows-latest`) is the first run. Errors from `SendWait` now pass through a delegate, so the `ERR` reply uses `GetBaseException().Message`.
- Decision: `RunKeys` returns the reply; the `K` handler passes scriptblocks as `Func[bool]` and `Action[string]` (run on the same thread, so this works in Windows PowerShell 5.1).
- Plan file was over `planMaxBytes` after the merge, so two old Decision log lines were shortened (same meaning).

Checks: `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`: 154 pass, 0 fail, 0 skipped. `pnpm run build:desktop`: built. `cargo fmt --check`: clean. `cargo test`: 34 passed. `node scripts/merge-pr.mjs --check --fast`: see commit report.

Handoff: files changed: `src/desktop/save-form.ts` (R2.1), `src/desktop/save-form.test.ts` (R2.1 tests; `saveEdit` takes an optional profile), `src/win-helper.ps1` (R2.2), `src/injector.test.ts` (R2.2 tests). Left: Windows CI must pass the live self-test. Trap: keep the exact `K` handler text in step with the regex in `src/injector.test.ts`.

## 2026-12-04 builder: Task 2 R3.1

Branch `build/005-focus-and-backends` (built on local `build/005-focus-and-backends-fix3`, merged `origin/main` first).

- R3.1 done. `src/desktop/save-form.ts`: `keptFromEdit` no longer takes the Settings fallback (`shown`). It builds `before = {shipped base, ...old edit}` and `after = {shipped base, ...kept hidden values, ...form values}` and keeps a check only if `sameChecked(before, after, field)`. `src/desktop/host.ts`: new exported `sameChecked` (wraps the existing `valueOf`, so `bleeding` includes `bleeding_steps_back_first` and `ten_to_fifteen` includes `ten_to_fifteen_keys`); `mergeVerified` now calls it (same behavior).
- Tests (`src/desktop/save-form.test.ts`): the R2.1 loop now runs on `eaglesoft` with only real verifiable keys in `verified`, and checks that the dropped value's check (or its parent's: `bleeding` for `bleeding_steps_back_first`, `ten_to_fifteen` for `ten_to_fifteen_keys`) is gone and reads `false`, while the others stay `true`. New: "Save from shipped defaults shown after an invalid edit does not keep the bleeding / ten_to_fifteen check" (form filled from `profilesSafe`).
- CORE-9: with the old `save-form.ts` and `host.ts`, 4 of these tests fail (after_each_depth, bleeding_steps_back_first, fallback bleeding, fallback ten_to_fifteen). The ten_to_fifteen_keys case already passed before, because the old rule dropped any check on an unkept hidden field. Restored: all pass.
- Run: not run. No `docs/verify.md` section covers the desktop Settings page.
- Plan file was over `planMaxBytes` after the merge. Moved these Task 1 Decision log lines here (unchanged) and merged the Task 2 R1/R2 pointers:
- Task 1 builder: `parseKeySpec` peels `ctrl+`/`alt+`/`shift+` prefixes only while a non-empty base remains, so `+` and `shift++` parse as the plus key and `alt+` is refused. Modifier order is kept as written. Single-character base keys keep their case (as before); named keys and modifiers are lowercased.
- Task 1 builder: a blank or whitespace-only `program_match` stays valid (means "not set", as today); only a non-blank string with zero entries (`","`) is refused. Path-like entries are refused with one message.
- Task 1 builder: `ten_to_fifteen_keys` is validated whenever present, even if the style is not `custom`, so a typo is caught before someone switches to `custom`.
- Task 1 builder: `encodeActions` returns `null` (refuses the phrase) if a command key fails to parse; a fail-closed backstop behind validation.
- Task 1 builder: README is head-agent only; the proposed patch is in the plan log.
- Task 1 R1 builder: any control character anywhere in `program_match` (even alone, like `"\n"`) is refused with the existing "file names, not paths" message; a blank or spaces-only value stays valid as "not set".

Checks: `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`: 156 pass, 0 fail, 0 skipped. `pnpm run build:desktop`: built. `cargo fmt --check`: ok. `cargo test`: 34 pass. `node scripts/merge-pr.mjs --check --fast`: see report.

Handoff: files changed: `src/desktop/save-form.ts` and `src/desktop/host.ts` (R3.1), `src/desktop/save-form.test.ts` (tests), `docs/findings/build-005-focus-and-backends.md` (R3.1 answer), plan Decision log (trimmed). Left: nothing in scope.

## 2026-12-04 builder: Task 2 R4.1

Branch `build/005-focus-and-backends` (built on local `build/005-focus-and-backends-fix4`, merged `origin/main` first; the one conflict in the plan Decision log kept the branch's lines, which already point to the moved Task 1 notes).

- R4.1 done. `src/desktop/host.ts`: removed `valueOf` and the `JSON.stringify` `sameValue`. New recursive `sameValue` uses `Object.is`, then element-by-element for arrays, then own keys for plain objects (key order ignored; `null` vs missing, `NaN` vs `null`, `{a: undefined}` vs `{}` all unequal). `sameChecked` now compares the field and its companion (`ten_to_fifteen_keys`, `bleeding_steps_back_first`) as two separate values. `mergeVerified` and `keptFromEdit` use it unchanged.
- Tests: `src/desktop/host.test.ts` new "a check compares its companion strictly" (null vs missing for both companions is unequal; reordered key maps equal; a changed key unequal). `src/desktop/save-form.test.ts` R2.1 loop gained `ten_to_fifteen_keys: null` and `bleeding_steps_back_first: null` on `eaglesoft`: Save drops the value and the check reads `false`.
- CORE-9: with the old `host.ts`, 2 tests fail (the new host test and the `ten_to_fifteen_keys: null` Save test). The `bleeding_steps_back_first: null` case already passed, because shipped eaglesoft sets it to `false`, and `null` vs `false` differed even as JSON. Restored: all pass.
- Decision: own-key compare treats a key holding `undefined` as different from a missing key (strictest choice; saved JSON never holds `undefined`).
- Run: not run. No `docs/verify.md` section covers the desktop Settings page.

Checks: `node --test src/keymap.test.ts src/injector.test.ts src/engine.test.ts src/desktop/host.test.ts src/desktop/save-form.test.ts`: 159 pass, 0 fail, 0 skipped. `pnpm run build:desktop`: built. `cargo fmt --check`: ok. `cargo test`: 34 pass. `node scripts/merge-pr.mjs --check --fast`: see report.

Handoff: files changed: `src/desktop/host.ts` (R4.1), `src/desktop/host.test.ts` and `src/desktop/save-form.test.ts` (tests), `docs/findings/build-005-focus-and-backends.md` (R4.1 answer), plan Decision log (one short R4.1 line). Left: nothing in scope.
