# 008: Speech, mic, and foot-pedal hardening log

## 2026-12-04 builder: Task 1, speech reconnect, USB mic hot-swap, and flexible hotkey/foot-pedal support

Done:

- Speech reconnect: done. `withReconnect` in `src/stt.ts` retries the same provider on a drop after ready with `[500, 1500, 3000]` ms delays, drops audio meanwhile, gives up with one fixed message, and `close()` cancels a waiting retry. Providers send post-ready drops to the new optional `onDisconnect`, keep `onError` for pre-ready, key, and OpenAI `type:"error"` failures, and dedupe `error`+`close`. Deepgram sends `KeepAlive` when `keepAliveMs` is set. Proof: `src/stt.test.ts` (30 pass).
- Engine wiring: done. `Connecting…` plus "Reconnecting (try N of 3)…", note cleared and `ready` earcon on recovery, stop after the last try, and retries cancelled on Stop, focus loss (INV-4), profile change, mode change, reconfigure, and close. Proof: `src/engine.test.ts` (86 pass), tests named "a speech drop after ready reconnects…", "…during a reconnect wait cancels the retry…", "INV-4 live: focus loss during a reconnect wait…".
- Hotkeys and foot pedals: done. New `src/hotkey.ts` (`normalizeHotkey`, `formatTauriShortcut`, `hotkeyToWinSpec`, `matchesBrowserHotkey`, `captureHotkeyFromEvent`, `parseHotkeyMode`); `hotkeyMode` from `PERIOKEY_HOTKEY_MODE` in `src/config.ts`; `pressHotkey`/`releaseHotkey` and `hotkeyPress`/`hotkeyRelease` messages in the engine; `H<TAB><vk><TAB><mods>` and `HR` in the injector and `win-helper.ps1`; Rust emits `hotkey-release` on release. Proof: `src/hotkey.test.ts` (9), `src/config.test.ts` (16), `src/injector.test.ts` (28), `cargo test` (46 pass, including `a_hotkey_press_and_release_reach_the_pill_as_separate_events`).
- USB mic hot-swap: done. `createMicSync` gains `onStatus`, `MicHandle.deviceId`, `handleTrackEnded`, `handleDeviceChange`; the pill wires track `ended`, `devicechange`, `hotkey-release`, and `pressHotkey`. Proof: `src/desktop/mic-sync.test.ts` (10 pass).

Run: `docs/verify.md` "PerioKey page in practice mode" on PORT 4321 by a scripted WebSocket client sending the recipe phrases to the generic profile: entries came back `3 2 B`, `1 2`, `⌫`; state showed `hotkey: F9`, `hotkeyMode: toggle`; no error in the server output. Server stopped by PID.

Checks: `pnpm test` (401 pass, 0 fail, through the test slot), `pnpm run build:desktop` (built), `cargo test --manifest-path src-tauri/Cargo.toml` (46 pass), `node scripts/merge-pr.mjs --check --fast` (all pass).

Not run: `win-helper.ps1 -SelfTest`. No PowerShell on this Mac, and `.github/workflows/` does not run `-SelfTest` today. New self-test cases cover `PkWin.HotkeyDown`. Proposal for the head agent: add a `powershell -File src/win-helper.ps1 -SelfTest` step to the `windows-latest` CI job.

Handoff:

- Product commit: `cdc0048`.
- Files: `src/hotkey.ts` + test (new hotkey parser); `src/config.ts` (hotkey spelling, `hotkeyMode`); `src/stt.ts` (drop vs error, KeepAlive, `withReconnect`); `src/engine.ts` (reconnect wiring, press/release, `hotkeyMode` in state); `src/focus.ts` (`watchHotkey` gets optional release and click); `src/injector.ts` (mods bitmask, `HR`, pill click); `src/win-helper.ps1` (mods, release edge, self-test cases); `src-tauri/src/lib.rs` (`hotkey-release`); `src/desktop/mic-sync.ts` (hot-swap); `src/desktop/pill.ts` (wiring, Tauri shortcut spelling).
- Left for Task 2: `public/app.js` still matches `event.key === state.hotkey`; switch it to `matchesBrowserHotkey` and add keyup for hold mode. Settings has no hotkey mode select or capture button yet.
- Traps: the pill calls `set_hotkey` with the Tauri spelling (`Control+Shift+F9`), not the config spelling. A hotkey that `formatTauriShortcut` rejects shows a pill note and registers nothing.
- Architecture proposal: add `src/hotkey.ts` to the Settings or Injector row, and "retries a dropped connection" to the Speech row.

## 2026-12-04 builder: Task 1 Round 1 fixes (R1.1 to R1.7)

- R1.1 done: `src/win-helper.ps1` `HotkeyDown` needs exact modifiers. Four new `-SelfTest` cases. Not run here: this Mac has no PowerShell; the Windows CI job runs `-SelfTest` through `src/injector.test.ts`.
- R1.2 done: `src/hotkey.ts` lookups use an `own()` helper built on `Object.hasOwn`. New test in `src/hotkey.test.ts`; with the fix removed it fails (`hotkeyToWinSpec("constructor+A")` gave `{ vk: 65, mods: 0 }`).
- R1.3 done: `src/stt.ts` `onError(message, fatal)`; the loss reporter's `fail` sets it; `withReconnect` does not retry a fatal error. Two new tests in `src/stt.test.ts`; with the fix removed, 2 fail, 30 pass.
- R1.4, R1.5, R1.7 done: `src/desktop/mic-sync.ts`. Three new tests in `src/desktop/mic-sync.test.ts`; removing each fix alone makes its test fail (R1.5 also fails the existing blocked-note test, since `blocked()` now relies on `stop()`).
- R1.6 done: `src/desktop/pill.ts` numbers `onDeviceChange` calls. No unit test: the pill has no test harness (it is a Nit).
- Verify recipe: no section covers the desktop pill, mic swap, or Windows helper, so it was not run; commits are stamped `Verified: tests, checks`.

Handoff: files changed are the six above plus `docs/findings/build-008-speech-mic-pedal.md` and the plan's Decision log. Left: a reviewer pass, and Windows CI for the PowerShell self-test. Trap: an `stt.test.ts` server test that fails before `session.close()` hangs the run, so the new one closes in `finally`. Setup: `pnpm install` in a fresh worktree before running tests.

Decision details: the `fatal` flag on `onError` is set only when the service itself refuses (OpenAI `type:"error"`). A Deepgram key refused at the WebSocket handshake still looks like a network failure (the browser WebSocket gives no status code), so on a reconnect it uses the retries and ends with the fixed reconnect message. The virtual mic ids are `"default"` and `"communications"`; the open still asks for them, so that saved choice still picks the system mic.

## 2026-12-04 builder: Task 1 Round 2 fixes (R2.1, R2.2)

- R2.1 done (`408ae29`): `src/stt.ts` adds `deepgramHeaderConnect` (Node `ws`, the default) and `deepgramBrowserConnect` (global `WebSocket`); `deepgramProvider(apiKey, url, { keepAliveMs, connect })` stays compatible with old callers. A `ws` handshake refused with HTTP 401 or 403 (Deepgram, or OpenAI `headerConnect`) reports `onError(DEEPGRAM_KEY_REFUSED | OPENAI_KEY_REFUSED, true)`, a fixed note that quotes no key and no response body, so `withReconnect` stops at once. `src/engine.ts` gets `deepgramConnect` in `EngineDeps` and `providerFor`; `src/desktop/pill.ts` passes `deepgramBrowserConnect`. Proof: five new `src/stt.test.ts` tests (server accepts the first connection, drops it, refuses the reconnect with 401 or 403, for Deepgram and OpenAI header; plus a direct fatal-flag test). With the 401/403 check removed: 5 fail, 32 pass. With it: 37 pass. `src/engine.test.ts`: 86 pass.
- R2.1 bundle: `pnpm run build:desktop` builds. `desktop/js/pill.js` holds only `ws`'s browser stub (the throwing "ws does not work in the browser" function, picked by `ws`'s `browser` field); no `WebSocketServer`, `http`, or other Node code. `stt.ts` already imported `ws` before this fix. The pill passes browser connectors for both providers, so the stub is never called.
- R2.2 done (`5c3006a`): `createLatestRunner(read, use)` in `src/desktop/mic-sync.ts`; the pill's `devicechange` handler uses it. New `src/desktop/mic-sync.test.ts` test finishes two reads in reverse order; only the newer list is used. With the sequence check removed: 1 fails, 13 pass. With it: 14 pass.
- Plan file: it was 12420 bytes at the branch head, over `planMaxBytes` (12288), and the commit hook blocked every commit. I shortened five of my own Task 1 Decision log lines (same facts, fewer words) to get under the limit.
- Verify recipe: the practice-mode section does not reach the speech connectors. I started the server (`PORT=4322 pnpm start`), the page answered HTTP 200 and printed `speech none (practice by typing)`, then stopped it by PID. The full phrase recipe was not run.

Handoff: files changed are `src/stt.ts`, `src/stt.test.ts`, `src/engine.ts`, `src/desktop/pill.ts`, `src/desktop/mic-sync.ts`, `src/desktop/mic-sync.test.ts`, the plan Decision log, `docs/findings/build-008-speech-mic-pedal.md` (R2.1, R2.2), and the `stt.test.ts` reason in `docs/weakenings/build-008-speech-mic-pedal.md`. Left: a reviewer pass. Trap: 401/403 detection reads the `ws` error text `Unexpected server response: 401`; a browser socket has no status, so the desktop app still treats a refused Deepgram key on reconnect as a drop (the browser cannot see it).

## 2026-12-04 builder: Task 2, HIPAA BAA guidance, Settings hotkey and mic UI, and full-mouth Practice drill

Done:

- BAA guidance: done. New `src/desktop/baa-guidance.ts` (`baaGuidanceFor`, `NOT_LEGAL_ADVICE`, `LIVE_LOCK`); Settings shows it under the BAA checkbox and redraws it when the speech service changes. Deepgram text: ask for a BAA (paid plans, Growth or Enterprise; confirm with sales), `mip_opt_out=true` already sent. OpenAI text: ask for an API organization BAA (baa@openai.com), Zero Data Retention, and the AI correction filter needs the same BAA. Proof: `src/desktop/baa-guidance.test.ts` (3 pass). The plan facts about vendor plans were not checked against vendor pages today; the text tells the office to confirm with the vendor.
- Hotkey Settings: done. Hotkey mode select (`PERIOKEY_HOTKEY_MODE`), capture button (`captureHotkeyFromEvent`, Escape cancels, waits past a lone modifier), foot-pedal hint; `saveForm` normalizes the hotkey and refuses a bad one with `BAD_HOTKEY` before writing any key or setting. Proof: `src/desktop/save-form.test.ts` tests "Save refuses a hotkey…", "Save writes a hotkey in its one spelling…", "a form without a mode control keeps the saved hotkey mode".
- Unplugged mic: done. `micOptions` keeps "Saved microphone (unplugged)"; Settings shows a hint, refreshed on `devicechange` (and after a reload). Proof: "an unplugged saved mic stays a choice and Save keeps it", "a plugged-in saved mic is listed once…".
- Full-mouth chart and drill: done. `src/chart.ts`: `FULL_MOUTH_TEETH`, `FULL_MOUTH_SITES`, `emptyChart(teeth = 16)`, `teethIn`, `Chart.path`, `FULL_MOUTH_ORDER`, `buildDrill` (seeded, 64 prompts), `createDrill(now)`, `drillLine`. Wired into Desktop Settings Practice and `public/` (button "full-mouth drill (32 teeth)", prompt line, `.miss` highlights). Proof: `src/chart.test.ts` (12 pass; the 4 old tests untouched).
- Page: done. `public/app.js` drops its own chart copy and imports `./chart.js` and `./hotkey.js`, which `src/page-modules.ts` serves from `src/` with types stripped. Hotkeys use `matchesBrowserHotkey` with keyup release for hold mode (repeat ignored, release on window blur); mic `ended` falls back to the default mic, `devicechange` switches back to the chosen one, opens are token-guarded. Proof: `src/page-modules.test.ts` (2 pass). The page's mic and hotkey wiring has no unit test (no DOM harness).

Run: `docs/verify.md` page recipe on PORT 4324 by a scripted WebSocket client: `3 2 B`, `1 2`, `⌫`, plus `3 B 3 4`; `/chart.js` 200, `/config.js` 404. Then in Chrome (agent-browser) on PORT 4325: drill on, typed the first prompt, page showed 32 tooth rows, 0 misses, `Tooth 2 buccal: say "five bleeding two four" · site 4 of 192 …100% right`. Servers stopped by PID. Desktop Settings was built (`pnpm run build:desktop`) but not opened (no Tauri run here).

Checks: `node scripts/merge-pr.mjs --check --fast` (all 12 pass, test skipped by --fast); single files `src/chart.test.ts src/page-modules.test.ts src/desktop/*.test.ts src/engine.test.ts src/config.test.ts src/hotkey.test.ts src/injector.test.ts src/stt.test.ts src/parser.test.ts` all pass, 0 fail. Not run: full `pnpm test` (builder rule: single files only; merge runs it), `cargo test` (no Rust changed).

Handoff:

- Product commit: `495cb57`.
- Files: `src/desktop/baa-guidance.ts` + test (new); `src/desktop/save-form.ts` + test (hotkey check, mode, `micOptions`); `src/desktop/settings.ts`, `desktop/settings.html`, `desktop/style.css` (guide, mode, capture, mic hint, drill); `src/chart.ts` + test (path, 32 teeth, drill); `src/page-modules.ts` + test (new) and `src/server.ts` (serves them); `public/app.js`, `public/index.html`, `public/style.css`.
- Trap: `src/chart.ts` and `src/hotkey.ts` now run in the browser page, so they may import types only, never code (`page-modules.test.ts` fails if they do).
- Trap: `stripTypeScriptTypes` prints one Node `ExperimentalWarning` line on the first page load. Harmless, but the office will see it in the terminal.
- Proposals for the head agent: add `src/page-modules.ts` and `src/desktop/baa-guidance.ts` to the plan `code:` list and `docs/architecture.md` (Page row: "runs the shared chart and hotkey code"); add a verify step "turn on the full-mouth drill and say the first prompt".
- Within-tooth site order on the lingual and lower walks stays the stored order (3 sites per group, low index first); not checked against Eaglesoft's own order.

## 2026-12-04 builder: Task 2 Round 1 fixes (R1.1 to R1.6)

- R1.1 done (`41e8676`): `src/chart.ts` adds `DrillStatus.say`, the words for only the sites still empty in the current 3-site group; `drillLine` shows it. New `src/chart.test.ts` test follows the shown prompt (say all, back, say the rest, then a partial phrase) to the end at 100%. One assertion in the existing mismatch test now expects `"two four"` after one site of the second group (the fixed behavior). With the fix removed: 2 fail, 11 pass.
- R1.2 done: `createMicSwitch` in `src/desktop/mic-sync.ts`, served to the page as `/mic-sync.js` (`src/page-modules.ts`). It closes the old mic only after the new one opens, so a failed switch keeps the working mic; it skips `default`/`communications`; `open` returns false when a newer open replaced it, so `recover` shows the fallback note only when it still holds the mic; with no mic left it sends `micBlocked` (and the page clears `micStarted`, so the next Start opens again). `public/app.js` uses it, and `listMics` runs through `createLatestRunner`; only a real `devicechange` tries the switch back. Six new `src/desktop/mic-sync.test.ts` tests. Removing each guard fails its test: close-before-open (2 fail), virtual ids (1), replaced-open check (1).
- R1.3 done: `createMicList` in `src/desktop/save-form.ts` shows `micView(null, saved)` at once (System default plus "Saved microphone"). Test: Save while the read is pending keeps `usb-headset`; fails without the seed or without the saved option.
- R1.4 done: Save's `refill` calls `listMics()`; `createMicList` numbers reads and reads `settings.mic` when the reply arrives. Two tests (newest list wins; hint gone after saving another mic) each fail without their part. Not unit tested: the `refill` call itself in `settings.ts` (no DOM harness).
- R1.5 done: `LIVE_LOCK` says "the box above".
- R1.6 done: capture ends on window `blur` or a `pointerdown` outside `#captureHotkey`. No unit test (Nit, no DOM harness).
- Verify recipe: page on PORT 4326 in Chrome (agent-browser): generic profile, keys `3  2  B`, `1  2`, `⌫`; drill on, said the first prompt, `back` showed `say "four"`, saying it moved to `Tooth 2 buccal ... 100% right (3 of 3 sites)`; no page errors; `/mic-sync.js` 200. Server stopped by PID. Desktop Settings built, not opened.
- Checks: `node scripts/merge-pr.mjs --check --fast` all 12 pass; 11 single test files 274 pass, 0 fail; `pnpm run build:desktop` builds.

Handoff: files `src/chart.ts` + test, `src/desktop/mic-sync.ts` + test, `src/desktop/save-form.ts` + test, `src/desktop/settings.ts`, `src/desktop/baa-guidance.ts`, `src/page-modules.ts` + test, `public/app.js`, weakenings and findings files, plan Decision log. Trap: `src/desktop/mic-sync.ts` now runs in the browser page too, so it may import types only. Proposal for the head agent: add `src/page-modules.ts` and `src/desktop/baa-guidance.ts` to the plan `code:` list. Setup: `pnpm install`.

## 2026-12-04 builder: Task 2 Round 2 fixes (R2.1, R2.2)

- R2.1 done (`010884f`): `recover()` in `src/desktop/mic-sync.ts` closes and clears the ended mic before it reopens, so `deviceChange` during recovery sees no mic and does not start a second open. New test "page: a failed recovery overlapped by a failed device change still stops listening" in `src/desktop/mic-sync.test.ts`: recovery's USB open and the system default both fail, and the page gets `blocked` with no mic left. With the fix removed: 1 fail, 20 pass; restored: 21 pass.
- R2.2 done (`010884f`): `reloaded()` in `src/desktop/settings.ts` calls `showMics(micView(null, settings.mic))` before `listMics()`. No `seed()` helper added, so no new save-form test; not unit tested (no DOM harness).
- Verify recipe: practice server on PORT 4327, `/` 200 and `/mic-sync.js` 200 with the new code; server stopped by PID. `pnpm run build:desktop` builds. Page and Settings not opened in a browser (logic covered by the unit test).
- Checks: `node scripts/merge-pr.mjs --check --fast` all 12 pass; single files: mic-sync 21/21, save-form 38/38, reload 5/5, settings-actions 8/8, page-modules 2/2. `test-changes.mjs` flagged no new weakening.

Handoff: files `src/desktop/mic-sync.ts` + test, `src/desktop/settings.ts`, findings file, plan Decision log. Branch merged `origin/main` (receipt `008-2-f6f6372c.json` present). Nothing left for R2. Setup: `pnpm install`.

## 2026-12-04 builder: Task 2 Round 3 fix (R3.1)

- R3.1 done (`0ca0f25`): `createMicList` in `src/desktop/save-form.ts` now returns the refresh function plus `reload()`, which shows `micView(null, savedMic())` at once and then refreshes. `reloaded()` in `src/desktop/settings.ts` calls `listMics.reload()` instead of its own `showMics(micView(...))` line. New test in `src/desktop/save-form.test.ts`: first load answers with saved mic `""`, settings recover `usb-1`, `reload()` runs while the read is pending, and Save keeps `usb-1`. With the seed call in `reload()` removed: 1 fail (actual `''`, expected `usb-1`), 38 pass; restored: 39 pass.
- Verify recipe: only desktop Settings code changed; `pnpm run build:desktop` builds. Settings not opened (no desktop run here); logic covered by the unit test. Commit stamped `Verified: tests, checks`.
- Checks: `node scripts/merge-pr.mjs --check --fast` all 12 pass (test skipped by --fast); single files: save-form 39/39, mic-sync 21/21, reload 5/5, settings-actions 8/8. `test-changes.mjs` flagged no new weakening (the new test is a whole new test).

Handoff: files `src/desktop/save-form.ts` + test, `src/desktop/settings.ts`, findings file, plan Decision log. Branch merged `origin/main` (receipt `008-2-aa3fc165.json` present). Nothing left for R3. Setup: `pnpm install`.
