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
