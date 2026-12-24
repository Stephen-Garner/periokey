# PerioKey

A hygienist says pocket depths out loud ("three two three"), and PerioKey types them into the dental software's perio chart. It only types keys, the same as a person at the keyboard. It works with any dental software that takes keyboard input.

Speech goes to one speech-to-text service (Deepgram or OpenAI). Fixed rules turn clean charting words into numbers; an optional AI filter handles messy spoken corrections (such as "actually make it 3 3 2") and is locked strictly to chart actions, never free text. Audio and words stay in memory. Nothing is saved to disk or written to a log.

For step-by-step office installation, HIPAA BAA setup, Windows/macOS permissions, foot pedals, and the 60-second key verification workflow, read the turnkey **[Office Deployment Guide](docs/office-setup.md)**.

## Desktop app (Windows and macOS)

PerioKey ships as a native Tauri v2 desktop app (no Node install needed at the chair):

- **Windows:** download the `.exe` installer from GitHub Releases and run it (installs for the current user; no administrator rights needed unless the dental software itself runs as administrator).
- **macOS:** download the `.dmg` disk image from GitHub Releases, drag PerioKey to Applications, and grant **Microphone** and **Accessibility** access in System Settings.
- **No-focus floating pill:** stays small on top without stealing focus from the dental software, with a tray icon to open **Settings**.
- **Built-in Settings window:** manages mode (`practice` or `live`), speech service and API keys (stored in Windows Credential Manager or macOS Keychain, never saved in `settings.json` and never shown back in Settings), microphone picker with USB hot-swap recovery, global hotkey and USB foot-pedal capture (`toggle` or `hold` push-to-talk), per-provider HIPAA BAA acknowledgement, custom PMS profiles (create, duplicate, delete, import/export JSON with secrets stripped and patient window titles blocked), the **Office setup & 60-second key tester**, and a **32-tooth Practice chart** with a guided full-mouth drill.

## Run locally in Practice mode (Node server, no dental software needed)

You need Node 22.18 or newer and pnpm.

```sh
pnpm install
cp .env.example .env      # then paste a key in .env (see below), or leave it blank
pnpm start
```

Open http://localhost:4317 in Chrome or Edge.

- **No key yet?** Type a phrase in the box ("three two bleeding", "back") and press **Say it**. The 32-tooth practice chart fills in (or try the **full-mouth drill (32 teeth)**), and you see the exact keys PerioKey would send. Eaglesoft's 10 to 15 mm key is not set yet, so "twelve" buzzes there; switch the profile to **Generic** to try "twelve".
- **With a key:** press **Start listening** (or F9) and speak. The page says **Connecting...** until the speech service is ready, then a soft ready tone plays and it says **Listening**. Wait for that tone before your first number. A soft tick means a phrase was accepted. A low buzz and **Repeat** mean it was refused and nothing was typed.
- **Hands-free:** click **Start listening** once in this tab so the browser allows the microphone. After that, F9 or the foot pedal starts and pauses listening while the dental software is in front. If the browser still blocks the mic, PerioKey pauses and asks you to click once.

## Add your speech key

- **Desktop app:** open **Settings**, choose **Deepgram** or **OpenAI**, paste the key, and press **save**. PerioKey saves the key in the OS credential store (Windows Credential Manager or macOS Keychain) and strips any plain-text keys from `settings.json`. It never shows a saved key again.
- **Local Node server:** open `.env` and fill in **one** line:

```
DEEPGRAM_API_KEY=your-key-here      # the default: Deepgram Nova-3 streaming
OPENAI_API_KEY=your-key-here        # the other choice: OpenAI gpt-4o-transcribe
```

Restart with `pnpm start`. The page shows "Deepgram key set" or "OpenAI key set". It never shows the key. `.env` is in `.gitignore`, so the key never goes into git. If you explicitly pick a provider (`STT_PROVIDER=deepgram` or `STT_PROVIDER=openai`, or in desktop Settings), PerioKey never silently falls back to the other provider.

## What you can say

| Say | What happens |
|---|---|
| 1 to 48 depths, like "three two three" | Each one is typed, in order |
| "ten" to "fifteen" | Typed as one depth, using the software's own key for 10 or more |
| "bleeding" or "bleed" after a depth | Marks that site as bleeding |
| "back" or "undo" | Undoes the last site |
| "skip" | Moves to the next site without typing a number |
| "redo that tooth" / previous tooth | Jumps back one 3-site group (`prev_tooth`, once verified) |
| "pause" or "stop" | Stops listening |

Sound-alike words count too: "to/too" = 2, "for/fore" = 4, "ate" = 8, "won" = 1, "tree" = 3.

**All or nothing.** If any part of a phrase is wrong (a single depth over 15, a 0, more than 48 depths, signed/decimal numbers, or invalid tooth numbers), PerioKey types nothing and buzzes. So a refused phrase never moves the chart's cursor. Ordinary talk with no perio words ("how was your weekend") is ignored with no buzz. When an OpenAI key is configured and the optional AI correction filter is enabled (`AI_FILTER` not `off`), messy spoken corrections are converted strictly to validated chart actions (depths 1 to 15, bleeding, back, skip, prev_tooth, pause, or Practice tooth edits), never free text.

**Digits run together.** If the speech service writes "123", PerioKey types 1, 2, 3. "10" to "15" written alone stay one depth.

**Tooth numbers with the AI filter off.** "Next tooth three two three" types 3, 2, 3. PerioKey does not move to a tooth you name, and a real tooth number said without a break before the depths can be typed as a reading: "tooth three three two three" types 3, 3, 2, 3. Say only the depths, and check your phrases in Practice mode first with the same AI filter setting. It shows the numbers and types nothing into other programs.

## At the dental office: Patterson Eaglesoft

Eaglesoft is the default profile: `profiles/eaglesoft.json`. Each line is one setting you can change in desktop Settings or in any text editor:

| Setting | Now | What it means |
|---|---|---|
| `window_match` | `Perio Exam` | PerioKey types only while a window with this in its title is in front. Eaglesoft's perio window is titled `New Perio Exam for - <Patient> (<ID>)`. **Checked on-site** |
| `program_match` | not set | Required for Live mode. The program's file name, such as `Eaglesoft.exe`. List several with commas: `chrome.exe, msedge.exe`. File names only, never a folder path. **Not checked yet** |
| `ten_to_fifteen` | `not_set` | How to type 10 to 15. **Not known yet**, so PerioKey refuses 10 to 15 (buzz, nothing typed) |
| `bleeding` | `b` | Key that marks bleeding. **Not checked yet** (see step 3) |
| `undo` | `backspace` | Key for "back". **Not checked yet** (see step 4) |
| `skip` | `right` | Key for "skip". **Not checked yet** (see step 4) |
| `after_each_depth` | `none` | Extra key after each depth: none, tab, enter, or space. **Not checked yet** (see step 1) |
| `inter_key_delay_ms` | `40` | Wait between keys, in milliseconds (0 to 1000). Raise it if keys get lost |
| `prev_tooth` | `left` | Key that jumps back one 3-site group, for "redo that tooth". **Not checked yet** (see step 5) |
| `bleeding_steps_back_first` | `false` | If true, bleeding presses Left, then the bleeding key, then Right |
| `verified` | see below | Which keys a person has checked in the real software |

### How to write a key

A key setting (`bleeding`, `undo`, `skip`, `prev_tooth`) holds one key:

- One character: `b`, `g`, `/`, `+`.
- A named key: `backspace`, `delete`, `left`, `right`, `up`, `down`, `tab`, `enter`, `space`, or `f1` to `f12`.
- A combo (keys held together): put `ctrl+`, `alt+`, or `shift+` in front, such as `alt+g`, `ctrl+z`, or `ctrl+shift+f1`. Each one may appear once. `shift++` means Shift and the plus key.

Upper and lower case do not matter for `ctrl`, `alt`, `shift`, and named keys. Anything else (`meta+g`, `alt+`, `alt+alt+g`) is refused when PerioKey starts.

### Ways to type 10 to 15

Set `ten_to_fifteen` to one of these. The examples type 12:

| Style | Keys for 12 |
|---|---|
| `two_digits` | 1, then 2 |
| `ctrl_digit` | Ctrl+2 |
| `alt_digit` | Alt+2 |
| `shift_digit` | Shift+2 |
| `slash_then_digit` | /, then 2 |
| `minus_then_digit` | -, then 2 |
| `plus_then_digit` | +, then 2 |
| `alt_equals_digit` | Alt+=, then 2 |
| `shift_one_digit` | Shift+1, then 2 |
| `custom` | Whatever `ten_to_fifteen_keys` lists for `"12"` |
| `not_set` | Nothing; PerioKey refuses 10 to 15 |

For `custom`, list all six depths. Each value is one key, or a list of keys typed in order:

```json
"ten_to_fifteen": "custom",
"ten_to_fifteen_keys": {
  "10": "f10", "11": ["ctrl+1", "1"], "12": "alt+2",
  "13": "alt+3", "14": "alt+4", "15": "alt+5"
}
```

### Verified keys

`verified` marks which keys a person has checked in the real dental software. Each entry is `true` (checked) or `false` (not checked). A key left out counts as not checked. The 8 keys it tracks are `window_match`, `program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, and `prev_tooth`.

In Eaglesoft, only `window_match` is `true` (`Perio Exam`). Everything else stays `false` until someone checks it on-site and notes who checked it and when. Plain single digits 1 to 9 (with `after_each_depth: "none"`) are allowed in Eaglesoft once `window_match` and `program_match` are verified, since number keys were checked on-site. Live mode refuses any phrase that uses an unverified key all-or-nothing (zero keys typed). Practice mode uses every key, checked or not. Only change a flag to `true` after you have seen the key work in a practice patient's chart (or use the desktop app's **Office setup & 60-second key tester**).

Checked on-site in Eaglesoft:

- The perio window title is `New Perio Exam for - <Patient> (<ID>)`, inside `Chart for - <Patient>`. So `window_match` is `Perio Exam`.
- Set the exam's process order to `1-16,16-1,32-17,17-32`. Missing teeth are skipped by Eaglesoft itself.
- Normal number keys and the number pad type straight into the chart. No buttons need clicking.

Still to check by hand (or with the desktop 60-second key tester), once, in a **practice patient's** perio chart:

1. **Program name and single digits.** Confirm the Eaglesoft `.exe` name (`program_match`), then type `3`. Does the cursor jump to the next site by itself? If it needs Tab or Enter, set `after_each_depth`.
2. **10 mm or more.** Find how Eaglesoft takes 12 (Ctrl+2? a key and then 2?). Set `ten_to_fifteen` to the matching style from the table above, or use `custom` and list the keys. Then set `verified.ten_to_fifteen` to `true`.
3. **Bleeding.** Eaglesoft's button reads `Bleedin_g_`, with the `g` underlined. An underlined letter is a keyboard shortcut. After typing a depth, try `b`, then `g`, then `Alt+g`. Use the one that marks the site. For `g`, set `bleeding` to `g`. For `Alt+g`, set it to `alt+g`. Then set `verified.bleeding` to `true`. If it marks the next site instead of the one just typed, set `bleeding_steps_back_first` to `true`.
4. **Undo and skip.** Check that Backspace clears the last site and Right arrow skips one. If they do, set `verified.undo` and `verified.skip` to `true`.
5. **Redo a tooth.** `prev_tooth` is `left`, a guess: it should jump back one group of 3 sites. It is **not checked yet**, so "redo that tooth" works only in Practice until verified. Press Left once after a full tooth and see where the cursor lands. If it lands at the start of that tooth's 3 sites, set `verified.prev_tooth` to `true`.

### Other shipped dental software profiles (all unverified)

PerioKey also ships 9 starting profiles for other dental software, plus `generic` (for Practice testing, where 10 to 15 types as two digits and all 8 `verified` keys are `false` / unverified). None of the 9 dental software profiles below has been checked in the real software yet: every one omits `program_match`, sets `ten_to_fifteen` to `not_set`, and marks all 8 keys in `verified` (`window_match`, `program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, `prev_tooth`) as `false` (unverified). Live mode refuses to start until an office checks the executable name (`program_match`) and verifies keys in a practice patient.

| Profile | Software | Starting `window_match` (unverified) | `program_match` | Verified keys |
|---|---|---|---|---|
| `profiles/open_dental.json` | Open Dental | `Open Dental` | not set (unverified) | none (all 8 `false`) |
| `profiles/dentrix.json` | Dentrix | `Perio` | not set (unverified) | none (all 8 `false`) |
| `profiles/dentrix_ascend.json` | Dentrix Ascend | `Dentrix Ascend` | not set (unverified; browser PMS, check e.g. `chrome.exe, msedge.exe`) | none (all 8 `false`) |
| `profiles/curve_hero.json` | Curve Hero | `Curve` | not set (unverified; browser PMS, check e.g. `chrome.exe, msedge.exe`) | none (all 8 `false`) |
| `profiles/denticon.json` | Denticon | `Denticon` | not set (unverified; browser PMS, check e.g. `chrome.exe, msedge.exe`) | none (all 8 `false`) |
| `profiles/softdent.json` | CS SoftDent | `SoftDent` | not set (unverified) | none (all 8 `false`) |
| `profiles/practiceworks.json` | Carestream PracticeWorks | `PracticeWorks` | not set (unverified) | none (all 8 `false`) |
| `profiles/patterson_fuse.json` | Patterson Fuse | `Fuse` | not set (unverified; browser PMS, check e.g. `chrome.exe, msedge.exe`) | none (all 8 `false`) |
| `profiles/tab32.json` | tab32 | `tab32` | not set (unverified; browser PMS, check e.g. `chrome.exe, msedge.exe`) | none (all 8 `false`) |

You can also create, duplicate, edit, delete, import, and export custom profiles inside desktop Settings. Exports strip all API keys/secrets, reset all `verified` flags to `false`, and refuse recognizable patient names or chart IDs in `window_match`.

## Live mode on Windows and macOS

For complete installation, permissions, and key-verification steps, see **[docs/office-setup.md](docs/office-setup.md)**.

### Desktop app (recommended)

1. Install the PerioKey Windows `.exe` or macOS `.dmg` from GitHub Releases.
2. Open **Settings**, enter your Deepgram or OpenAI API key, select your microphone and dental software profile, and confirm your signed HIPAA BAA checkbox.
3. Open your dental software on a **practice patient** and run **Office setup & 60-second key tester** to verify `window_match`, `program_match`, and each action key.
4. Switch Mode to **live**, open the perio chart, click into the first site, and press your hotkey or foot pedal (default `F9`) to speak.

### Local Node server fallback (Windows Live mode; macOS Practice only)

1. Install Node 22.18 or newer from https://nodejs.org, then clone or copy this folder to the office PC.
2. Double-click `start-periokey.bat`. The first time, it installs what PerioKey needs. Then it opens http://localhost:4317 and starts PerioKey. Keep its black window open while you work. If Eaglesoft runs as administrator, right-click the file and pick **Run as administrator** instead.
3. In `.env`, set `PERIOKEY_MODE=live`, set `PERIOKEY_BAA_ACK=deepgram` (or `openai`), and verify `window_match` and `program_match` in the profile.
4. Open the perio chart in Eaglesoft, click into the first site, and press F9 (or the foot pedal) to start.

- **Updating (local Node):** `start-periokey.bat` runs `git pull --ff-only` and reinstalls packages if `package.json` changed. `update-periokey.bat` updates without starting.
- **PowerShell errors about `npm.ps1`:** use `npm.cmd install --omit=dev` and `node src/server.ts`, or use the `.bat` files.
- **macOS Live mode:** Live typing on macOS is supported **only in the native macOS desktop app (`.dmg`)**, which verifies Accessibility permission (`AXIsProcessTrusted`), frontmost PID, focused window (`AXFocusedWindow`), held modifiers, and Stop before every key and delivers via PID-bound `CGEventPostToPid`. The standalone Node web server disables macOS Live typing and runs Practice mode only.
- **Normal Windows Desktop and admin rights (UIPI):** Windows blocks a normal program from typing into a program run as administrator, and keys from a hidden/sandboxed desktop never reach Eaglesoft. PerioKey checks both and warns you; if Eaglesoft runs as administrator, run PerioKey as administrator too.
- **Perio Exam inside the Chart window & Windows `SendInput` boundary:** PerioKey checks the active foreground window, matched exam/focused ancestor `HWND`, executable file name, held physical modifiers, and Stop signal before every single key, and never logs window titles. See `docs/office-setup.md` and `docs/architecture.md` for details on the Windows `SendInput` OS-level focus boundary.
- **Foot pedal and hotkeys:** supports `F1` to `F24`, `Pause`, `ScrollLock`, `Insert`, media keys, and `Ctrl`/`Alt`/`Shift` combos (bare printable letters, digits, and bare `Space` are rejected). Supports both `toggle` (press to start/stop) and `hold` (push-to-talk while held, `PERIOKEY_HOTKEY_MODE=hold`). Use **capture key / pedal** in desktop Settings to bind a USB pedal.
- **Speech drops and USB mic hot-swap:** brief network drops trigger up to 3 automatic reconnect retries (~5 seconds total) with zero audio sent during retry; if it does not recover, PerioKey pauses and tells you to check the internet connection and API key. Unplugging or switching a USB microphone is handled cleanly without hanging active capture.

## Before real patients: HIPAA

Speech about a patient's mouth is health information. Before live use with real patients:

- Sign a **Business Associate Agreement (BAA)** with the speech provider you use (Deepgram or OpenAI). A BAA is a contract where the company promises to protect health data the way HIPAA requires.
- For OpenAI, also ask for **Zero Data Retention** on the account, and ensure the BAA covers the optional AI correction filter if enabled.
- PerioKey already asks Deepgram not to use audio for model training (`mip_opt_out=true`), saves nothing itself, and keeps **Live mode locked (`INV-7`)** until you confirm a signed BAA for the chosen speech service (checkbox in desktop Settings or `PERIOKEY_BAA_ACK` in `.env`). This is setup help, not legal advice; your office and its compliance advisor decide whether your agreement covers clinical use.

## Checks

```sh
pnpm test                                  # Node unit tests (parser, keymap, engine, speech, server, desktop UI)
pnpm exec tsc --noEmit                     # TypeScript type check
pnpm run check:version                     # version sync and Windows/macOS installer metadata
pnpm run build:desktop                     # bundle desktop frontend into desktop/js/
(cd src-tauri && cargo fmt --check && cargo test --locked)  # Rust backend tests
node scripts/merge-pr.mjs --check --fast   # kit rule, lint, secret, and format checks
```

How the code fits together: `docs/architecture.md`. Office setup: `docs/office-setup.md`.
