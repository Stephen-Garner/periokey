# PerioKey Office Setup Guide

This guide is for the dental office: the hygienist who will use PerioKey and whoever sets up the office computers. Follow it in order. Plan about 30 minutes the first time.

PerioKey listens to a hygienist say pocket depths ("three two three") and types them into the perio chart of the dental software, the same way a person types on a keyboard. It saves no audio and no words.

**The one rule that matters most:** do every test on a **practice patient** (a fake patient the office makes for testing). Never test on a real patient's chart.

## Contents

1. Install PerioKey
2. Add your speech service key
3. HIPAA: sign a BAA before real patients
4. Microphone, hotkey, and foot pedal
5. Windows: admin rights and how typing is kept safe
6. macOS: Accessibility and Microphone permissions
7. Office setup and the 60-second key tester
8. Dental software profiles and custom profiles
9. Full-mouth practice drill
10. Turn on Live mode
11. Troubleshooting

## 1. Install PerioKey

There are two ways to run PerioKey. Use the desktop app unless you have a reason not to.

### The desktop app (recommended)

Download the newest version from the PerioKey releases page on GitHub: https://github.com/Stephen-Garner/periokey/releases/latest

**Windows (PerioKey setup `.exe`):**

1. Download the file that ends in `-setup.exe` and double-click it.
2. The installer puts PerioKey in the current Windows user's account. It does **not** need admin rights.
3. The app is not yet signed with a paid Microsoft certificate. Windows SmartScreen (a Windows warning screen for new programs) may say "Windows protected your PC". Click **More info**, then **Run anyway**.

**macOS (PerioKey `.dmg`, macOS 11 or newer):**

1. Download the file that ends in `.dmg`, open it, and drag PerioKey into Applications.
2. The app is not yet signed with a paid Apple certificate. The first time you open it, macOS may refuse. Open **System Settings > Privacy & Security**, scroll down, and click **Open Anyway** next to PerioKey.
3. Give it Accessibility and Microphone access (section 6).

**After install:** PerioKey shows a small floating bar (the "pill") and an icon in the tray (Windows, by the clock) or menu bar (macOS). The tray menu has **Settings & Practice**, **Check for Updates**, and **Quit**. Every setting in this guide is in the Settings window.

**Updates:** use **Check for Updates** in the tray menu. When an update is ready, PerioKey shows a short note.

### Fallback: the local Node server (Windows only for Live mode)

The older way runs PerioKey as a small program in a black terminal window, with a web page at http://localhost:4317. Use it only if the desktop app will not install.

1. Install Node 22.18 or newer from https://nodejs.org.
2. Copy the PerioKey folder to the office PC.
3. Double-click `start-periokey.bat`. The first time, it installs what PerioKey needs. Each later start pulls the newest version first. Keep its black window open while you work.
4. Settings live in a file named `.env` in the PerioKey folder (copy `.env.example` to make it).

On macOS, the Node server runs **Practice mode only**. Live mode in the Node server refuses to start on macOS and says to use Practice mode. Use the desktop app for Live mode on a Mac.

## 2. Add your speech service key

PerioKey sends the hygienist's voice to one speech service, which turns it into words. You choose **Deepgram** or **OpenAI**. You need an API key (a long password that lets PerioKey use your account) from that company.

- Deepgram key: https://console.deepgram.com
- OpenAI key: https://platform.openai.com/api-keys

**In the desktop app:**

1. Open **Settings & Practice** from the tray menu.
2. Pick the **speech service**.
3. Paste the key into the matching box (**openai key** or **deepgram key**) and press **save**.

PerioKey stores the key in the computer's own password store: **Windows Credential Manager** on Windows, or the **macOS Keychain** on a Mac. It is never written to PerioKey's `settings.json` file and is never shown again in Settings. To remove saved keys, press **clear saved keys**.

**In the Node server:** put the key on one line in `.env`, either `DEEPGRAM_API_KEY=` or `OPENAI_API_KEY=`, then restart. `.env` stays on that computer and is never shared.

**Older installs:** early versions saved keys in plain text in `settings.json`. PerioKey moves such a key into the password store by itself. If that move fails, PerioKey pauses the mic and Live mode and says an older key is still saved in plain text. Live mode stays off until the move succeeds. To fix it, check that PerioKey can write to its settings folder and to the password store, then press **save** or restart PerioKey.

## 3. HIPAA: sign a BAA before real patients

**This is setup help, not legal advice.** The office and its compliance advisor decide whether an agreement covers its use.

What the hygienist says about a patient's mouth is health information under HIPAA (the US law that protects health data). Before PerioKey hears a real patient, the office must sign a **Business Associate Agreement (BAA)** with the speech service it uses. A BAA is a contract in which the company promises to protect health data the way HIPAA requires.

| | Deepgram | OpenAI |
|---|---|---|
| How to get a BAA | Deepgram offers one to healthcare customers on paid plans (Growth or Enterprise). Contact Deepgram sales to confirm your plan qualifies. | Email baa@openai.com for a BAA for your API organization. |
| Data kept | PerioKey asks Deepgram on every connection not to keep audio for model training (`mip_opt_out=true`). That is not a substitute for a BAA. | OpenAI usually also sets the organization to Zero Data Retention (ZDR), so it keeps no copy of the audio or text. |
| Which key to use | A key from the Deepgram project the BAA covers. | A key from the OpenAI organization the BAA covers. |
| AI correction filter | Not used. | With an OpenAI key, an optional AI filter sends unclear spoken corrections (such as "actually make it 3 3 2") to OpenAI. The same BAA must cover it. In the Node server, `AI_FILTER=off` in `.env` turns it off. |

Keep a copy of the signed BAA in the office's compliance records.

**Live mode stays locked until you confirm the BAA.** In Settings, check the box **the office has a signed HIPAA BAA with Deepgram** (or OpenAI, matching the chosen service) and press **save**. The check counts only for that one service. A BAA box checked for Deepgram never unlocks Live mode with OpenAI, and the other way around. Until the box is checked, the badge reads "no BAA saved: live mode stays off". Practice mode does not need the box.

In the Node server, the same lock is the `PERIOKEY_BAA_ACK` line in `.env`, for example `PERIOKEY_BAA_ACK=deepgram`. Only the exact names `deepgram` and `openai` count.

## 4. Microphone, hotkey, and foot pedal

### Microphone

1. Plug in the USB microphone or headset before you open Settings.
2. In Settings, pick it under **microphone**. If the list is empty, allow microphone access when asked (on a Mac, see section 6).

If the saved USB mic is unplugged while PerioKey is listening, it says "Microphone unplugged. Switching to another mic…" and uses the computer's default mic. When the saved mic is plugged back in, it says "Saved microphone is back. Switching to it…". If you press Stop first, it switches quietly.

### Start/stop hotkey

The hotkey starts and stops listening from anywhere, even while the dental software is in front. The default is F9.

To change it, press **capture key / pedal**, then press the key or step on the pedal. Escape cancels. You can also type it in the **start/stop hotkey** box. Then press **save**. Allowed keys:

- `F1` to `F24`
- `Pause`, `ScrollLock`, `Insert`
- Media keys: `MediaPlayPause`, `MediaStop`, `MediaTrackNext`, `MediaTrackPrevious`
- Any of the above, or a letter, digit, or Space, held with `Ctrl`, `Alt`, or `Shift`, such as `Ctrl+Shift+P`

A bare letter, digit, or Space is not allowed. Those are typed into the chart all day, so they would start and stop PerioKey by mistake.

### Hotkey mode: toggle or hold

| Mode | How it works | Best for |
|---|---|---|
| `toggle` | Press once to start listening, press again to stop. | A keyboard key |
| `hold` | PerioKey listens only while the key or pedal is held down. | A foot pedal (push-to-talk) |

### USB foot pedal

Most USB foot pedals act like a keyboard (a "HID" device, the kind Windows and macOS treat as a keyboard). Each comes with a small tool from its maker to choose which key it sends. Set the pedal to a key nobody types, such as `F13` to `F24`, `Pause`, or `ScrollLock`. Then use **capture key / pedal** and step on it. Choose `hold` mode if you want to talk only while your foot is down. Press **save** when done.

## 5. Windows: admin rights and how typing is kept safe

### Admin rights (UIPI)

Windows has a safety rule called UIPI (User Interface Privilege Isolation): a normal program cannot type into a program that runs as administrator.

- If the dental software runs normally, run PerioKey normally. This is best.
- If the dental software runs as administrator, PerioKey must too, or no keys will appear. The office setup tester (section 7) checks this and warns "Windows blocks PerioKey from typing into this program" when they do not match.

### Run on the normal Windows desktop

Start PerioKey from the Start menu or the `start-periokey.bat` file, signed in at the computer the normal way. Windows can run a program on a separate, hidden desktop (for example, inside a sandboxed terminal used by an AI tool or some remote tools). Keys from there never reach the dental software. The Node server checks this when Live mode starts and warns if its desktop is not `Default`.

### How PerioKey keeps keys in the right place

Windows sends keys to whichever window is in front. PerioKey uses the standard Windows typing call (`SendInput`), because dental software such as Eaglesoft ignores other ways of sending keys. To keep keys in the right chart, PerioKey checks all of these **right before every single key**:

1. The window in front is still the same one.
2. The exact perio exam window inside it (matched by title) is still the same one, so a second patient's exam that opens never gets the rest of a phrase.
3. The program file name still matches (for example `Eaglesoft.exe`).
4. No Ctrl, Alt, Shift, or Windows key is being held down by a person.
5. Stop has not been pressed.

If any check fails, PerioKey stops typing at once and says how many keys it sent, so you can fix that spot in the chart.

**The one limit Windows leaves open:** there is a tiny gap, a few thousandths of a second, between PerioKey's last check and Windows delivering the key. If another window jumps to the front in exactly that gap, one key could land there. No Windows program that types keys can close this gap fully. To stay safe:

- Do not click other windows while PerioKey is typing a phrase.
- Turn off pop-ups and reminders on that computer where you can.
- Open only one patient's perio exam at a time.
- After any warning that typing stopped, look at the chart before going on.

## 6. macOS: Accessibility and Microphone permissions

macOS asks before any app can type keys or use the mic.

**Accessibility (needed to check windows and type):**

1. Open **System Settings > Privacy & Security > Accessibility**.
2. Turn on **PerioKey**. If it is not listed, press **+** and add it from Applications.
3. Restart PerioKey.

Until this is on, **detect active window** says "macOS has not let PerioKey check windows or type", and **send test** refuses with "Accessibility permission is off". Live mode does not type: it pauses with "Paused: no active window detected..." or "Paused: typing failed. Check the chart."

**Microphone:** macOS asks the first time PerioKey listens. Click **Allow**. If you clicked Don't Allow, open **System Settings > Privacy & Security > Microphone** and turn PerioKey on.

**How typing works on a Mac:** PerioKey sends each key straight to the checked dental program by its process number (macOS `CGEventPostToPid`), not to whatever is in front. Before every key it also checks that the same program is still in front, that the same focused window is still in front and its title still matches, that no Ctrl, Alt, Shift, or Command key is held, and that Stop was not pressed. Still keep only one patient's chart open in the dental program: keys go to the program as a whole, and browser tabs share one window.

The Node server cannot type on a Mac. Use the desktop app for Live mode.

## 7. Office setup and the 60-second key tester

This step tells PerioKey which window to type into and checks each key in your real dental software. It takes about a minute. It lives in Settings under **Office setup & 60-second key tester**.

**Open the dental software on a practice patient's perio chart first. Never a real patient.** Tests type only into the dental software.

### Step A: find the dental software window

1. Pick your **dental software** in Settings.
2. Press **detect active window (3s)**, then click the dental software's perio chart before the countdown ends.
3. PerioKey reports the program's file name (for example `Eaglesoft.exe`) and whether the window title and program name match. It never reads or saves patient names from the title.
4. If the program name is right, press **use detected program**, then **save**.
5. Detect again. When everything passes, press **mark window & program verified**.

Live mode needs both the window title and the program file name marked verified.

**Window title rule:** the **window title contains** box must hold only the part every exam window shares, such as `Perio Exam`. Never a patient's name or chart number. PerioKey refuses a title that looks like it names a patient.

### Step B: test each key

The tester has one row per key: depths `3 2 3` (with the key after each depth), a 12 mm depth, bleeding, undo, skip, and previous tooth. For each row:

1. Press **send test (3s)** and click the chart before the countdown ends.
2. Look at the chart. Did it do exactly the right thing in the right site?
3. If yes, press **mark verified**. If no, change that key in **Dental software keys**, save, and test again. **unmark** takes a check back.

A test sends at most 8 keys. If the dental window leaves the front during a test, it stops and says how many keys it sent.

### Keep unverified keys unverified

Only press **mark verified** after you saw the key work in a practice patient's chart in your own office. Never mark a key because it "should" work. In Live mode, PerioKey refuses a whole phrase if it needs any key that is not verified, and buzzes instead of typing. Practice mode uses every key, checked or not.

What is checked in each shipped profile today:

- **Patterson Eaglesoft:** only `window_match` (`Perio Exam`) and plain digits 1 to 9 were checked on-site. Everything else (`program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, `prev_tooth`) is still unverified, and 10 to 15 mm is not set yet, so it is refused.
- **The other 9 dental software profiles and `generic`:** all 8 flags are unverified.

A custom 10 to 15 list has six separate keys, so one 12 mm test cannot check them all. It shows "custom (not testable here)" and stays unverified in the tester.

## 8. Dental software profiles and custom profiles

A profile is the list of keys one dental software needs. PerioKey ships 11:

| Profile | Software |
|---|---|
| `eaglesoft` | Patterson Eaglesoft (the default) |
| `open_dental` | Open Dental |
| `dentrix` | Dentrix |
| `dentrix_ascend` | Dentrix Ascend (runs in a browser) |
| `curve_hero` | Curve Hero (browser) |
| `denticon` | Denticon (browser) |
| `softdent` | CS SoftDent |
| `practiceworks` | Carestream PracticeWorks |
| `patterson_fuse` | Patterson Fuse (browser) |
| `tab32` | tab32 (browser) |
| `generic` | Any notepad or grid, for practice |

For dental software that runs in a web browser, the program file name is the browser, such as `chrome.exe` or `msedge.exe`. List several with commas.

### Custom profiles

Under **Dental software keys** you can:

- **new:** start a profile from a name you type.
- **duplicate:** copy the profile on screen.
- **delete:** remove a custom profile (press twice). Shipped profiles cannot be deleted.
- **import json** and **export json:** share a profile file with another office.

Safety rules built in:

- A new, copied, imported, or exported profile starts with every key **unverified**. Each office must run the tester in its own software.
- Export keeps only profile settings. It never includes API keys or other secrets, and no checks.
- Import copies only known profile fields. If the file is not a PerioKey profile, nothing is imported.
- Export and save refuse a window title that looks like it holds a patient's name or chart number.

## 9. Full-mouth practice drill

Before Live use, each hygienist should run the full-mouth drill once in Practice mode.

1. In Settings, set Mode to **practice**.
2. In **Practice chart**, press **full-mouth drill (32 teeth)**.
3. Start listening and say the depths for all 32 teeth, the way you would in a real exam. Try "bleeding", "back", and "skip" too.
4. Watch the practice chart fill in. **copy stats** copies your pace and refusals (no audio or words) if you want to share them.

Practice mode never types into other programs.

## 10. Turn on Live mode

Live mode starts only when all of these are true:

- The speech key is saved (section 2).
- The BAA box is checked for that service (section 3).
- The window title and program file name are marked verified (section 7).

Then:

1. Open the patient's perio chart and click into the first site.
2. In Settings, set Mode to **live**.
3. Press the hotkey or pedal. Wait for the soft ready tone before your first number.
4. Speak. A soft tick means a phrase was typed. A low buzz and "Repeat" means nothing was typed; say it again.

If another window comes to the front, PerioKey stops listening and drops any half-heard phrase.

## 11. Troubleshooting

| Problem | What to do |
|---|---|
| No keys appear in the dental software | If the dental software runs as administrator, PerioKey must too (section 5). On a Mac, turn on Accessibility (section 6). |
| Live mode will not start | Check the key is saved, the BAA box is checked for the chosen service, and the window and program are marked verified. PerioKey shows a note that names the missing step. |
| "an older API key is still saved in plain text" | PerioKey could not move an old key into the password store. Fix folder and password store permissions, then press save or restart (section 2). |
| A phrase buzzes in Live but works in Practice | It needs a key that is not verified yet, or 10 to 15 mm is not set. Run the tester for that key (section 7). |
| "lost focus after N of M keys" (Live mode) or "Stopped after N of M keys" (key tester or Stop) | Another window came to the front, or Stop was pressed. Check that spot in the chart and fix it by hand. |
| Hotkey or pedal does nothing | Use **capture key / pedal** again. Make sure the pedal sends a key from the allowed list (section 4). |
| "Microphone unplugged" | Plug the USB mic back in, or pick another mic in Settings. |
| Window title refused as a patient name | Use only the shared part of the title, such as `Perio Exam`. |
| Speech connection closed | A network drop or long silence. Press the hotkey to reconnect. If PerioKey says "Speech connection dropped and did not come back. Check the internet connection and the API key, then press Start.", it gave up after 3 tries or the key was refused: check both the internet and the API key. |
| Windows says "Windows protected your PC" | Click **More info**, then **Run anyway** (section 1). |
| macOS will not open PerioKey | System Settings > Privacy & Security > **Open Anyway** (section 1). |
| Node server on Windows: keys never reach the chart | Start it from `start-periokey.bat` on the normal desktop, not from a sandboxed or remote terminal (section 5). |
