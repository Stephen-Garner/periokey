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
