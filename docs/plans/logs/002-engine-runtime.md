# 002: Runtime-agnostic core engine and injector hardening log

## 2026-12-04 builder: task 1, port engine and injector, test dead-helper watchHotkey

Done:
- Ported `src/engine.ts`, `src/engine.test.ts`, `src/server.ts`, `src/injector.ts`, `src/injector.test.ts` from `origin/build/001-core-engine-2` (312dca0). No `docs/` files copied. Only these 5 files differed from `origin/main`.
- `src/injector.ts`: new exported `windowsInjectorFromProcess` and `HelperProcess` type; `windowsInjector` now only spawns PowerShell and calls it. `fail()` also clears `hotkeyActive`.
- `src/injector.test.ts`: 4 new tests with a fake helper (EventEmitter plus PassThrough streams): a live helper watches F9 and writes `H\t120`; `watchHotkey` after `exit` and after `error` returns false, writes nothing, and ignores a late `H` line; a hotkey active before `exit` ignores a late `H` line.
- CORE-9: removing `!dead` from both `watchHotkey` lines failed the 2 dead-helper tests; removing `hotkeyActive = false` from `fail()` failed the active-then-exit test; restoring each passed.
- `docs/weakenings/build-002-engine-runtime.md`: reason lines for `src/engine.test.ts` (fixed waits, same as reviewed in Slice 001) and `src/injector.test.ts` (import lines only).

What the runs showed:
- `node --test src/injector.test.ts`: 18 pass, 0 fail. `node --test src/engine.test.ts`: 38 pass, 0 fail.
- `node scripts/merge-pr.mjs --check --fast`: every check pass, weakenings pass (reviewer rules on both), risk high noted.
- `docs/verify.md` practice recipe on port 4331, driven over the page's WebSocket with the page's Origin header: "three two bleeding" sent 3 2 B, "twelve" sent 1 2, "back" sent ⌫; server log showed no error. Server stopped with `kill <PID>`.

Not done: the full `node scripts/merge-pr.mjs --check` (non-fast, slot-bound test run) was not run by me; the head agent or merge runs it.

Handoff:
- Files: the 5 ported `src/` files, the weakenings file, this plan's Decision log, this note.
- Traps: the WebSocket at `/ws` rejects any client without an allowed Origin header (401), so scripted practice checks must send `origin: http://localhost:<PORT>`.
- Left: dual blind review (`Task: 002-1`).

## 2026-12-04 review: task 1 round 1 (R1.1, R1.2, R1.3)

Round 1 dual blind review of `67363f2` (`Task: 002-1`):
- Codex Astra: `changes needed` (2 important, 0 nit, 0 pre-existing, LEVEL deep, SECURITY open; receipt `docs/receipts/002-1-d43437aa.json`; both `src/engine.test.ts` and `src/injector.test.ts` weakenings allowed).
- Gemini 4 Neon High: `approve` (0 important, 1 nit, 0 pre-existing, LEVEL deep, SECURITY clear; both weakenings allowed).

Fix all findings below on a fresh builder branch (`build/002-engine-runtime-fix1`, starting from this commit), write answer lines for R1.1, R1.2, and R1.3 in `docs/findings/build-002-engine-runtime.md` (`- R1.N <Label>: <outcome>: <note>`, 10 to 300 chars each; check `node scripts/findings.mjs`), update `docs/weakenings/build-002-engine-runtime.md` if `node scripts/test-changes.mjs` flags any new import/helper edit (keep each line under 300 chars), prove each Important fix per CORE-9 (commit it, remove the fix, watch the new test fail, put it back), run `node scripts/merge-pr.mjs --check --fast`, `node --test src/engine.test.ts src/injector.test.ts`, and `docs/verify.md` (stopping the practice server by PID only), and put `Verified: ran, tests, checks` at the very end of the final commit message (in the final trailer paragraph, with no blank line after it):

- **R1.1 [Important, Astra]** `src/engine.ts:133`, a typing error can expose live chart readings: On macOS (or any failing injector), a failed typing command's `error.message` can include the AppleScript or typed keystrokes (live chart readings), and `src/engine.ts` sends `error.message` to every connected page in `state.note`. Fix both:
  1. In `src/engine.ts`, never echo arbitrary `error.message` to the page on typing failure. Preserve only the exact known, safe count-only messages from `typeReplyProblem` (`/^Paused: (?:stopped|the dental software lost focus) after \d+ of \d+ keys\. Check the chart\.$/`, or a small exported safe-message helper); for any other error, send a fixed message (`"Paused: typing failed. Check the chart."`).
  2. In `src/injector.ts`, sanitize `osascript` failures so rejected errors never include the AppleScript command or keystrokes.
  3. Add unit tests in `src/engine.test.ts` (and `src/injector.test.ts` for `macInjector`) putting a synthetic reading in a thrown typing error (including both a raw command error and a message starting with `"Paused:"` that embeds a reading) and asserting that EVERY outgoing message emitted by the engine contains none of the synthetic reading while still preserving safe count-only Stop and focus-loss messages.
- **R1.2 [Important, Astra]** `src/engine.ts:187` and `src/injector.ts:230`, Stop and focus loss cannot cancel a live phrase mid-phrase on macOS: `engine.ts` calls optional `injector.stop?.()`, while `macInjector` has no `stop()` method, sends the entire phrase as one AppleScript at `src/injector.ts:230`, and performs no focus check between keys. Fix:
  1. Refactor `macInjector` in `src/injector.ts` into a testable `macInjectorFromRunner` helper (used by `macInjector()` with real `osascript` and `setTimeout`) that types ONE key per script call, runs a focus check (`focusCheck(windowMatch)`) before EVERY key whenever `windowMatch` is non-empty, checks a monotonic stop sequence (`stopSeq`) before and after each focus check / keystroke / inter-key wait, implements `stop()` (incrementing `stopSeq` and waking any pending inter-key delay immediately) and `close()` (calling `stop()`), and throws `new Error(typeReplyProblem(\`STOPPED ${sent}\`, keys.length)!)` on Stop or `new Error(typeReplyProblem(\`LOST_FOCUS ${sent}\`, keys.length)!)` on focus loss (or focus-check failure) so `stoppedCount(error)` and engine handling match Windows cleanly.
  2. Add unit tests in `src/injector.test.ts` (and an engine test if helpful) proving that a second key cannot be sent after `stop()` (both during a keystroke/focus check and during the inter-key delay) or after focus loss (`mismatch`, `empty`, or rejected focus check) between keys, and that the thrown error reports the exact count of keys already sent.
- **R1.3 [Nit, Neon High]** Commit trailer formatting (`67363f2`): `Verified: ran, tests, checks` sat above a blank line before `Co-Authored-By:`, causing the commit-msg hook to append `Verified: none` in the final trailer paragraph so `parseVerified` saw `none: true`. Ensure the final product commit places `Verified: ran, tests, checks` in the final trailer paragraph (with no blank line after it) and confirm `node -e 'import("./scripts/commit-msg.mjs").then(m => console.log(m.parseVerified(process.argv[1])))' "$(git log -1 --format=%B)"` reports `none: false`.

## 2026-12-04 builder: task 1 fix round 1 (R1.1, R1.2, R1.3)

Done:
- R1.1: `src/engine.ts` adds `typingPauseNote` and `TYPING_FAILED_NOTE`; the typing queue passes only exact count-only Stop and focus-loss notes, else the fixed note. `src/injector.ts` adds `runOsascript`, which rejects with "The macOS typing command failed." and never the script. Tests: 5 new engine cases (raw command error, "Paused:" message with a reading, Stop message with a reading after it, safe Stop, safe focus loss) check every emitted message holds no synthetic reading; 2 new injector tests (failed mac key, osascript failure).
- R1.2: `src/injector.ts` adds `macInjectorFromRunner` (used by `macInjector()` with real osascript and `setTimeout`): one key per script, focus check before every key when `windowMatch` is set, `stopSeq` checked before and after each focus check, key, and delay; `stop()` wakes a pending delay; `close()` calls `stop()`. Stop and focus loss throw the same `typeReplyProblem` text as Windows. Tests: in-order typing, Stop during the delay, during a key, during a focus check, close during the delay, focus loss by mismatch, empty, and rejected check, and an earlier Stop not stopping the next phrase.
- R1.3: product commit `838c0d9` ends with `Verified: ran, tests, checks` in the last trailer paragraph (the hook adds `Slice: 002` after it); `parseVerified` reports `none: false`.
- CORE-9, each removed then restored: old engine note (3 engine tests fail); raw osascript error (1 fails); script in key failure (1 fails); `wakeDelay?.()` in stop (2 fail); `checkStop()` after the focus check (1 fails); the LOST_FOCUS throw (3 fail); `checkStop()` after a key (1 fails); `stop()` in close (1 fails).
- Weakenings: `src/injector.test.ts` reason updated for the new imports and the read-only `THREE` list.

What the runs showed:
- `node --test src/engine.test.ts src/injector.test.ts`: 72 pass, 0 fail.
- `node scripts/merge-pr.mjs --check --fast`: all 11 checks pass, test skipped (runs at merge), weakenings pass, risk high.
- `docs/verify.md` practice recipe on port 4331 over the page WebSocket: "three two bleeding" sent 3 2 B, "twelve" 1 2, "back" ⌫; server log had no error; stopped with `kill <PID>`.

Not done: the full non-fast `merge-pr.mjs --check` (slot-bound test run); real macOS typing into a live app was not tried (no dental software for agents).

Handoff:
- Files: `src/engine.ts`, `src/engine.test.ts`, `src/injector.ts`, `src/injector.test.ts`, `docs/weakenings/build-002-engine-runtime.md`, `docs/findings/build-002-engine-runtime-fix1.md`, the plan's Decision log, this note.
- Traps: Windows typing errors no longer show the helper's `ERR` text on the page (console only). The macOS typer now runs one osascript per key plus one per focus check, so it is slower per key than the old single script.
- Left: round 2 dual blind review (`Task: 002-1`).

## 2026-12-04 review: task 1 round 2 (R2.1)

Round 2 dual blind review of `3687a1d` (`Task: 002-1`):
- Codex Astra: `changes needed` (1 important, 0 nit, 0 pre-existing, LEVEL deep, SECURITY open; receipt `docs/receipts/002-1-80d62d67.json`; R1.1 and R1.3 accepted; both weakenings allowed).
- Gemini 4 Neon High: `approve` (0 important, 0 nit, 0 pre-existing, LEVEL deep, SECURITY clear; R1.1, R1.2, R1.3 accepted; both weakenings allowed).

Fix R2.1 below on a fresh builder branch (`build/002-engine-runtime-fix2`, starting from this commit), append `- R2.1 Important: fixed: <note>` directly to `docs/findings/build-002-engine-runtime.md` (keeping R1.1 to R1.3 intact; do NOT create a separate `-fix2` findings file), update `docs/weakenings/build-002-engine-runtime.md` if `node scripts/test-changes.mjs` spots any new import or top-level line (under 300 chars), prove R2.1 per CORE-9 (commit, remove the fix, watch the new test fail, restore), run `node scripts/merge-pr.mjs --check --fast`, `node --test src/engine.test.ts src/injector.test.ts`, and `docs/verify.md` (stopping the server by PID only), and put `Verified: ran, tests, checks` in the final trailer paragraph of the product commit (confirming `parseVerified` returns `none: false`):

- **R2.1 [Important, Astra]** `src/injector.ts:309`, a focus change between the separate focus-check script and the keystroke script can send a live chart reading to another app: In `macInjectorFromRunner.type()`, calling `frontStatus(windowMatch)` as one `osascript` process and then calling `run("tell application \"System Events\" to ...")` as a second `osascript` process leaves a gap where switching from Eaglesoft to Notes after the check delivers the key to Notes and reports success. Fix:
  1. Export `macKeyScript(key: Keystroke): string` in `src/injector.ts` that puts the frontmost-app check and keystroke delivery in ONE single `System Events` AppleScript using `on run argv`:
     - Reads `set needle to item 1 of argv`
     - Inside `tell application "System Events"`, reads `set frontApp to name of first application process whose frontmost is true`
     - `if frontApp is "" or frontApp does not contain needle then return "LOST_FOCUS"`
     - Runs `${toAppleScript(key)}` and returns `"OK"`.
  2. Update `runOsascript(script, args = [], exec = execFile)` (and `MacRunner = (script: string, args?: readonly string[]) => Promise<string>`) to pass `args` safely after `"--"` (`["-e", script, "--", ...args]` when `args.length > 0`, else `["-e", script]`) so `windowMatch` is never interpolated into AppleScript source and cannot be parsed as an `osascript` flag.
  3. In `macInjectorFromRunner.type(keys, delayMs, windowMatch = "")`:
     - Require a non-empty `windowMatch.trim()`; if blank, throw `halt("LOST_FOCUS")` immediately before calling `run`.
     - For each key, run ONE `run(macKeyScript(key), [windowMatch])` call (no separate `frontStatus` call before it!).
     - Check `checkStop()` after `run` (and before `run` and around `pause`).
     - If the reply is `"LOST_FOCUS"`, throw `halt("LOST_FOCUS")` without incrementing `sent`.
     - If the reply is anything other than `"OK"`, throw a safe count-only failure error (`The macOS typing command failed after ${sent} of ${keys.length} keys.`) without incrementing `sent`.
     - Only increment `sent += 1` when the reply is `"OK"`.
  4. Update the new macOS tests in `src/injector.test.ts` (never weaken or alter pre-branch tests) and add explicit tests proving:
     - Switching the simulated front app from Eaglesoft to Notes right after `focusCheck` returns `"match"` and before delivery of key 1 (and between key 1 and key 2) causes the single atomic key script to return `"LOST_FOCUS"`, delivers zero keys to Notes, and throws `Paused: the dental software lost focus after 0 of 3 keys. Check the chart.` (and `after 1 of 3 keys` when switching after key 1).
     - Calling `type()` with an empty or blank `windowMatch` throws `Paused: the dental software lost focus after 0 of 3 keys. Check the chart.` and calls `run` zero times.
     - An unexpected reply (neither `"OK"` nor `"LOST_FOCUS"`) throws a safe count-only error without incrementing `sent`.
     - `runOsascript` passes `args` after `"--"` and never echoes script or args on error.

## 2026-12-04 builder: task 1 fix round 2 (R2.1)

Done:
- R2.1: `src/injector.ts` adds `macKeyScript(key)`: one `on run argv` script that, inside one `tell application "System Events"` block, reads the front app, returns `LOST_FOCUS` if it is blank or does not contain the window name, else sends the key and returns `OK`. `runOsascript(script, args, exec)` passes `args` after `"--"`. `macInjectorFromRunner.type()` refuses a blank window name before any `run`, runs one key script per key with `[windowMatch]`, counts a key only on `OK`, then checks Stop, then throws the lost-focus note on `LOST_FOCUS` and a count-only failure on any other reply. No separate focus check runs inside `type()`.
- Tests (`src/injector.test.ts`): the fake runner now sends a key to whatever app is in front when the script runs, and holds it back only if that same script checks the front app. New: Notes in front after a passed `focusCheck` (0 of 3, no key to Notes); Notes in front after key 1 (1 of 3, only Eaglesoft got a key); blank and spaces-only window name (0 of 3, zero `run` calls); unexpected reply (count-only, key not counted); a window name holding AppleScript is never in the script, only in args; exact `macKeyScript` text; `runOsascript` args after `"--"`, none on an empty list, and no script or args in its error.
- CORE-9, each removed then restored: old two-script typing (7 tests fail, including both Notes tests); blank-name guard (2 fail); `"--"` (1 fails); the `OK` reply check (5 fail); the front-app line in the key script (6 fail).
- Real osascript on this Mac: `macKeyScript` compiles and returns `LOST_FOCUS` for a non-matching name, and a name of `-e` is read as argv, not a flag. No key was sent to a matching app.
- Weakenings: `src/injector.test.ts` reason lists `macKeyScript` (278 chars).
- Findings: R2.1 answered in `docs/findings/build-002-engine-runtime.md`.

What the runs showed:
- `node --test src/engine.test.ts src/injector.test.ts`: 77 pass, 0 fail.
- `node scripts/merge-pr.mjs --check --fast`: all 11 checks pass, test skipped (runs at merge), weakenings pass, risk high.
- `docs/verify.md` practice recipe on port 4332 over the page WebSocket: "three two bleeding" sent 3 2 B, "twelve" 1 2, "back" ⌫; server log had no error; stopped with `kill <PID>`.

Not done: the full non-fast `merge-pr.mjs --check` (slot-bound test run); real macOS typing into a live matching app (no dental software for agents).

Handoff:
- Files: `src/injector.ts`, `src/injector.test.ts`, `docs/weakenings/build-002-engine-runtime.md`, `docs/findings/build-002-engine-runtime.md`, the plan's Decision log, this note.
- Traps: on macOS, Live mode with the generic profile (empty `window_match`) and no target window set now pauses with "lost focus after 0 of N keys" on every phrase, because the engine's `focusCheck("")` still says "match" but `type()` refuses a blank name. Safe, but the message is misleading; a later slice could block Live with no target window up front. Two old macOS tests were removed with their reason in the Decision log.
- Left: round 3 dual blind review (`Task: 002-1`).

## 2026-12-04 review: task 1 round 3 (R3.1, REV-6 rethink)

Round 3 dual blind review of `dce875f` (`Task: 002-1`):
- Codex Astra: `changes needed` (1 important, 0 nit, 0 pre-existing, LEVEL deep, SECURITY open; receipt `docs/receipts/002-1-341a6ccc.json`; R1.1, R1.2, R1.3 retained; both weakenings allowed).
- Gemini 4 Neon High: `approve` (0 important, 0 nit, 0 pre-existing, LEVEL deep, SECURITY clear; R2.1 accepted; both weakenings allowed).

REV-6 rethink: AppleScript `System Events` cannot atomically bind a keystroke to a checked process/window on macOS (it checks `frontmost`, then posts an untargeted keystroke). Native PID-bound macOS key delivery (`CGEvent` backend) is planned separately in Slice 009. Per Astra's explicit recommendation ("Use a delivery method that binds the key to the checked app, or refuse Live typing on macOS until one is available"), refuse Live typing on macOS until Slice 009 lands!

Fix R3.1 below on a fresh builder branch (`build/002-engine-runtime-fix3`, starting from this commit), append `- R3.1 Important: fixed: <note>` (10 to 290 chars!) directly to `docs/findings/build-002-engine-runtime.md` (keeping R1.1 to R2.1 intact; do NOT create a separate `-fix3` findings file), update `docs/weakenings/build-002-engine-runtime.md` to match `node scripts/test-changes.mjs` (under 300 chars), prove R3.1 per CORE-9, run `node scripts/merge-pr.mjs --check --fast`, `node --test src/engine.test.ts src/injector.test.ts`, and `docs/verify.md` (stopping the server by PID only), and end the product commit with `Verified: ran, tests, checks` in its final trailer paragraph (confirming `parseVerified` reports `none: false`):

- **R3.1 [Important, Astra]** `src/injector.ts:258`, AppleScript `System Events` cannot bind keystrokes to the checked app on macOS, so a focus change between the frontmost check and the untargeted keystroke can deliver a live chart reading to another app. Fix:
  1. In `src/injector.ts`: have `createOsInjector("darwin")` return `null` (refuse Live typing on macOS until native PID-bound delivery lands in Slice 009). Remove the untargeted `macInjector`, `macInjectorFromRunner`, `macKeyScript`, `runOsascript`, `MacRunner`, `MacSchedule`, `realSchedule`, `ExecFile`, and the unused `execFile` import. KEEP `export function toAppleScript` untouched so every pre-branch test in `src/injector.test.ts` remains completely intact.
  2. In `src/engine.ts:206`: update the `!injector` Live-mode refusal note from `"Live mode needs Windows or macOS."` to `"Live mode needs Windows (use Practice mode on macOS until native macOS key delivery lands)."` (keep all R1.1 `typingPauseNote` logic and tests intact).
  3. In `src/injector.test.ts`: remove only the branch-added `macInjectorFromRunner` / `macKeyScript` / `runOsascript` tests and the top-level `THREE` fixture (never touch any pre-branch test, including `toAppleScript`), and add unit tests proving `createOsInjector("darwin")` returns `null` and `createOsInjector("linux")` returns `null`.
  4. In `src/engine.test.ts`: add a unit test proving that with `makeInjector: () => createOsInjector("darwin")`, starting Live mode immediately pauses with the refusal note, stays `listening: false`, connects no speech session, and types nothing, while Practice mode works normally.
  5. CORE-9 proof: temporarily make `createOsInjector("darwin")` return a dummy injector and watch both the new `src/injector.test.ts` and `src/engine.test.ts` tests fail; restore `null` and watch all tests pass.

## 2026-12-04 builder: task 1 fix round 3 (R3.1)

Done:
- R3.1: `createOsInjector("darwin")` returns `null`, so Live typing on macOS is refused until native PID-bound delivery (Slice 009). Removed `macInjector`, `macInjectorFromRunner`, `macKeyScript`, `runOsascript`, `MacRunner`, `MacSchedule`, `realSchedule`, `ExecFile`, and the `execFile` import from `src/injector.ts`. `toAppleScript` and its pre-branch test are unchanged.
- `src/engine.ts`: the no-injector Live note is now "Live mode needs Windows (use Practice mode on macOS until native macOS key delivery lands)." R1.1 `typingPauseNote` logic and tests unchanged.
- Tests: `src/injector.test.ts` drops only the branch-added macOS typer tests and their helpers (`fakeMac`, `THREE`, `held`, `untilTrue`, `untilSettled`, `READING`); new test: `createOsInjector("darwin")` and `("linux")` return `null`. `src/engine.test.ts` new test: with `makeInjector: () => createOsInjector("darwin")`, Start in Live stays `listening: false`, shows the refusal note, connects no speech, and shows no entry; after switching to Practice, Start connects once and "three two bleeding" shows 3 2 B.
- CORE-9: with `createOsInjector("darwin")` returning a dummy injector, both new tests fail (61 pass, 2 fail); with `null` restored, 63 pass, 0 fail.
- Weakenings: `src/injector.test.ts` reason updated (206 chars); `node scripts/test-changes.mjs` now marks it `test-edited` (import lines only).
- Findings: R3.1 appended to `docs/findings/build-002-engine-runtime.md` (234-char note).

What the runs showed:
- `node --test src/engine.test.ts src/injector.test.ts`: 63 pass, 0 fail.
- `node scripts/merge-pr.mjs --check --fast`: all 11 checks pass, test skipped (runs at merge), weakenings pass, risk high.
- `docs/verify.md` practice recipe on port 4333 over the page WebSocket (with an allowed Origin): "three two bleeding" sent 3 2 B, "twelve" 1 2, "back" ⌫; server log had no error; stopped with `kill <PID>`.
- Product commit `7d73c41`: `parseVerified` reports `{"kinds":["ran","tests","checks"],"none":false}`.

Not done: the full non-fast `merge-pr.mjs --check` (slot-bound test run).

Handoff:
- Files: `src/injector.ts`, `src/injector.test.ts`, `src/engine.ts`, `src/engine.test.ts`, `docs/weakenings/build-002-engine-runtime.md`, `docs/findings/build-002-engine-runtime.md`, the plan's Decision log, this note.
- Proposed (head agent only): `docs/architecture.md` line 13 still lists the Injector platform as "Windows (SendKeys through PowerShell) or macOS (osascript)"; it should read Windows only, with macOS Live refused until Slice 009.
- Traps: a first verify run started through `pnpm start` left the child `node src/server.ts` running after `kill` of the pnpm PID; it was found by port and stopped by its own PID. Start the verify server with `node src/server.ts` directly so `$!` is the server. The page WebSocket at `/ws` refuses clients without an allowed `Origin` header.
- Left: round 4 dual blind review (`Task: 002-1`).
