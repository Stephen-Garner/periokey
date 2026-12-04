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
