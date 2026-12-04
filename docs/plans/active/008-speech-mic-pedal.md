---
id: 8
status: in_progress
depends_on: [7]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/stt.test.ts, src/engine.test.ts, src/config.test.ts, src/injector.test.ts, src/chart.test.ts, src/desktop/mic-sync.test.ts, src/desktop/save-form.test.ts]
code: [src/stt.ts, src/engine.ts, src/config.ts, src/injector.ts, src/win-helper.ps1, src/chart.ts, src/desktop/mic-sync.ts, src/desktop/pill.ts, src/desktop/save-form.ts, src/desktop/settings.ts, src-tauri/src/lib.rs, desktop/settings.html, desktop/style.css, public/app.js, public/index.html, public/style.css]
log: docs/plans/logs/008-speech-mic-pedal.md
invariants: [INV-1, INV-3, INV-4, INV-5, INV-7]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src/stt.ts, src/engine.ts, src/config.ts, src/injector.ts, src/win-helper.ps1, src/chart.ts, src/desktop/, src-tauri/src/lib.rs, desktop/settings.html, desktop/style.css]
proof: node --test src/stt.test.ts src/engine.test.ts src/config.test.ts src/hotkey.test.ts src/injector.test.ts src/chart.test.ts src/desktop/mic-sync.test.ts src/desktop/save-form.test.ts src/desktop/baa-guidance.test.ts, pnpm test, pnpm run build:desktop, cargo test --manifest-path src-tauri/Cargo.toml, and node scripts/merge-pr.mjs --check
---

# 008: Speech, mic, and foot-pedal hardening

## Goal

Keep voice charting running across transient OpenAI or Deepgram drops, USB mic hot-swaps, and flexible keyboard or foot-pedal hotkeys (toggle or hold), while adding HIPAA BAA provider guidance in Settings and a full-mouth 32-tooth Practice drill.

## Done when

- [ ] `src/stt.ts` and `src/engine.ts` reconnect Deepgram (with optional `KeepAlive`) and OpenAI after unexpected post-ready drops using bounded exponential backoff, dropping audio while reconnecting (`INV-1`, `INV-3`), never falling back to another provider (`INV-5`), never quoting keys, audio, or transcripts (`INV-3`, `INV-5`), failing immediately on pre-ready/auth/protocol/malformed-key errors, and cancelling retries on Stop, focus loss (`INV-4`), profile/mode change, reconfigure, or close.
- [ ] `src/hotkey.ts`, `src/config.ts`, `src/engine.ts`, `src/injector.ts`, `src/win-helper.ps1`, `src-tauri/src/lib.rs`, and `src/desktop/pill.ts` support flexible hotkeys and USB HID foot pedals (`F1`-`F24`, `Pause`, `ScrollLock`, `Insert`, media keys, and `Ctrl`/`Alt`/`Shift` combos; rejecting bare letters, digits, and Space) plus `PERIOKEY_HOTKEY_MODE` (`toggle` or `hold` push-to-talk with press/release handling in Tauri Rust and Windows helper), verified by Node and Rust unit tests.
- [ ] `src/desktop/mic-sync.ts` and `src/desktop/pill.ts` detect USB mic unplugs (`track` `ended`) and `devicechange` hot-swaps with token-guarded recovery: reopening an available mic on unplug, switching back to the saved USB mic on re-plug, ignoring unrelated USB events while the preferred mic is healthy, and pausing cleanly via `onBlocked` if no mic remains.
- [ ] `src/desktop/baa-guidance.ts`, `src/desktop/save-form.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, and `desktop/style.css` show provider-specific HIPAA BAA guidance for Deepgram and OpenAI (explicitly non-legal setup guidance preserving `INV-7`), Settings hotkey capture and toggle/hold foot-pedal controls, and `"Saved microphone (unplugged)"` preservation so Save never wipes an unplugged USB mic preference.
- [ ] `src/chart.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, `desktop/style.css`, `public/app.js`, `public/index.html`, and `public/style.css` provide a 32-tooth (192-site) Practice chart and deterministic full-mouth guided drill (`1-16 B -> 16-1 L -> 32-17 L -> 17-32 B`, 3-site spoken prompts, site/tooth progress, accuracy/mismatch highlights, undo/back/`prev_tooth`, injectable-clock timing, and completion summary), keeping `emptyChart()` 16-tooth default intact and passing all Node tests, `pnpm run build:desktop`, `cargo test`, and `node scripts/merge-pr.mjs --check`.

## Not in this slice

- macOS native `CGEvent` injection and `.dmg` CI (Slice 009).
- Full security/spec sweep and Office Deployment Guide (Slice 010).
- On-site Eaglesoft verification and live patient charting with signed BAA (Slices 011 and 012, blocked on Stephen).

## Tasks

1. **Speech reconnect resilience, USB mic hot-swap detection, and flexible hotkey/foot-pedal support (`build/008-speech-mic-pedal`)**:
   - `src/stt.ts` and `src/engine.ts`: keep `deepgramProvider` and `openAiProvider` backwards-compatible when `onDisconnect` is omitted (zero test weakenings). Add optional `keepAliveMs` periodic `{"type":"KeepAlive"}` in `deepgramProvider` (cleared on `close()`). Distinguish post-ready drops (`onDisconnect`, deduping paired `error`+`close`) from pre-ready/key/OpenAI protocol `type:"error"` failures (`onError`). Export `withReconnect(provider, opts)` with bounded delays (default `[500, 1500, 3000]` ms, injectable delays/timers for fast deterministic tests), `onReconnecting(attempt, maxAttempts)`, no-op `sendAudio` during reconnect, immediate `close()` cancellation, and safe fixed error when exhausted (`INV-3`, `INV-5`). Wire `withReconnect` into `src/engine.ts` (injectable `reconnectDelays` in `EngineDeps`): show `"Connecting…"` + safe reconnect note, clear note + emit `ready` earcon on recovery, stop listening after max attempts, and cancel retries on Stop, focus loss (`INV-4`), profile/mode switch, reconfigure, or close.
   - `src/hotkey.ts`, `src/config.ts`, `src/engine.ts`, `src/injector.ts`, `src/win-helper.ps1`, `src-tauri/src/lib.rs`, `src/desktop/pill.ts`: create `src/hotkey.ts` + `src/hotkey.test.ts` exporting `normalizeHotkey`, `formatTauriShortcut`, `hotkeyToWinSpec`, `matchesBrowserHotkey`, and `captureHotkeyFromEvent` (`F1`-`F24`, `Pause`, `ScrollLock`, `Insert`, `MediaPlayPause`, `MediaStop`, `MediaTrackNext`, `MediaTrackPrevious`, plus `Ctrl`/`Alt`/`Shift` combos with `A`-`Z`, `0`-`9`, `Space`, or named keys; reject bare printable keys and bare `Space`). Add `hotkeyMode: "toggle" | "hold"` (`PERIOKEY_HOTKEY_MODE`, default `"toggle"`) to `src/config.ts` and `pressHotkey()`/`releaseHotkey()` (plus `hotkeyPress`/`hotkeyRelease` messages) to `src/engine.ts` (idempotent start on press and stop on release in `hold` mode). Keep `hotkeyToVirtualKey("Space") === null` in `src/injector.ts`; extend `hotkeyCommand`/`win-helper.ps1`/`routeHelperLine` for modifier bitmask (`H\t<vk>\t<mods>`) and release edge (`HR`), keeping `-SelfTest` green. Emit `"hotkey"` on `Pressed` and `"hotkey-release"` on `Released` in `src-tauri/src/lib.rs` with Rust tests (`cargo test`).
   - `src/desktop/mic-sync.ts`, `src/desktop/mic-sync.test.ts`, `src/desktop/pill.ts`: extend `createMicSync` (backwards-compatible) with optional `onStatus`, `MicHandle.deviceId`, `handleTrackEnded()`, and `handleDeviceChange(availableIds, preferredId)` using `token` serialization: reopen on unplug, switch back to `preferredId` when re-plugged while on fallback, ignore unrelated USB changes when healthy on preferred mic, close late streams after Stop, and call `onBlocked` if no mic opens. Wire `track` `ended`, `devicechange`, `hotkey-release`, and `pressHotkey`/`releaseHotkey` in `src/desktop/pill.ts`.
   - Run targeted tests, `pnpm test`, `pnpm run build:desktop`, `cargo test --manifest-path src-tauri/Cargo.toml`, and `node scripts/merge-pr.mjs --check --fast`.

2. **HIPAA BAA provider guidance in Settings, Settings hotkey/mic UI, and full-mouth 32-tooth Practice drill (`build/008-speech-mic-pedal-2`)**:
   - `src/desktop/baa-guidance.ts` + `src/desktop/baa-guidance.test.ts`: pure `baaGuidanceFor(provider)` returning plain-English HIPAA BAA setup guidance for Deepgram (Enterprise/Growth BAA request, built-in `mip_opt_out=true`) and OpenAI (API org BAA/Zero Data Retention request, note on optional AI correction filter), with non-legal-advice disclaimer and `INV-7` Live-mode lock note.
   - `src/desktop/save-form.ts`, `src/desktop/save-form.test.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, `desktop/style.css`: render dynamic HIPAA BAA guidance under the BAA checkbox; add hotkey mode select (`PERIOKEY_HOTKEY_MODE`), hotkey validation on Save via `normalizeHotkey`, "capture key / pedal" button (`captureHotkeyFromEvent`), and foot-pedal hint; add DOM-free mic option builder keeping `"Saved microphone (unplugged)"` when `settings.mic` is unplugged so Save never wipes it out, plus status hint refreshed on `devicechange`.
   - `src/chart.ts`, `src/chart.test.ts`, `src/desktop/settings.ts`, `desktop/settings.html`, `desktop/style.css`, `public/app.js`, `public/index.html`, `public/style.css`: export `FULL_MOUTH_TEETH = 32` and `FULL_MOUTH_SITES = 192`, allow `emptyChart(teeth = TEETH)` (keeping default `16` so existing tests pass untouched), and derive tooth count from `chart.values.length / SITES_PER_TOOTH`. Add deterministic 32-tooth guided drill (`1-16 B -> 16-1 L -> 32-17 L -> 17-32 B`, 64 three-site prompts with realistic 1-12 mm depths and bleeding, progress, accuracy/mismatch tracking, undo/back/`prev_tooth`, injectable-clock timing, completion summary, zero PHI) and wire it into Desktop Settings and `public/` (also adding USB mic `ended`/`devicechange` recovery and flexible hotkey matching in `public/app.js`).
   - Run targeted tests, `pnpm test`, `pnpm run build:desktop`, and `node scripts/merge-pr.mjs --check --fast`.

## Decision log

- Split Slice 008 into 2 focused tasks (Task 1: runtime speech reconnect, USB mic hot-swap, and flexible hotkey/foot-pedal backend; Task 2: Settings HIPAA BAA guidance, hotkey/mic UI, and full-mouth 32-tooth Practice drill) to converge cleanly within `maxTaskReviewRounds` (4).
- Keep `emptyChart()` defaulting to `TEETH = 16` and `hotkeyToVirtualKey("Space") === null` so all existing unit tests pass without weakenings, while adding `FULL_MOUTH_TEETH = 32` and `src/hotkey.ts`.
- Reject bare printable letters, digits, and bare `Space` as global hotkeys so charting keys typed into dental software can never be hijacked.
- `owns` stays within `maxOwnsPerSlice` (10) without claiming `productPaths` roots (`src/`, `public/`); new files `src/hotkey.ts` and `public/` updates are listed in `code:` at close.
- Task 1 (builder): `hotkeyCommand` keeps the old two-field `H<TAB><vk>` line when a hotkey has no modifiers and adds `<TAB><mods>` only when set, so the existing helper test stays untouched.
- Task 1 (builder): the Windows helper pill's own click (`HOTKEY`) always toggles, even in hold mode, through a new optional `onClick` argument to `watchHotkey`; a click has no release, so hold semantics would leave the mic on.
- Task 1 (builder): `withReconnect` fails at once on an error before the first ready and on any error after ready (such as OpenAI `type:"error"`); only a drop after ready starts retries, and during a retry a socket that fails before ready counts as one more failed try.
- Task 1 (builder): providers report only the first of a paired `error`+`close`, for every caller; the engine already acted only on the first, so old callers see no change.
- Task 1 (builder): the engine turns Deepgram `KeepAlive` on every 5 seconds, so a short mic gap (USB swap) does not trip Deepgram's roughly 10-second idle close.
- Task 1 (builder): `readConfig` gives a known hotkey one spelling (`Ctrl+Shift+F9`) and keeps an unknown one as typed, so the pill can say it cannot be used instead of silently picking F9.
- Task 1 (builder): `hotkeyToVirtualKey` now returns the key code for every valid hotkey (not only F-keys), still `null` for bare `Space`, F25, and bare letters.
- Task 1 (builder, R1 fix): a device change while a mic opens is rechecked once it opens.
- Task 1 (builder): toggle mode ignores the release event; Tauri registers with `MOD_NOREPEAT` and the helper is edge-triggered, so a held key never toggles twice.
- Task 1 (builder): the pill keeps the mic swap note in its own `micNote`, so clearing it never wipes a hotkey or update note.
- Task 1 (builder, R1 fix): `onError` has a `fatal` flag that `withReconnect` never retries (see plan log).
- Task 1 (builder, R1 fix): `stop()` clears the swap note; virtual mic ids never force a swap.

## Review

Task 1 (`008-1`, PR #99):
- R1: 9d3745b, changes needed, 4 imp (Astra `008-1-305028c6.json`); Neon High 3 imp, 2 nit.
- R2: f470fca, changes needed, 1 imp, 1 nit (Astra `008-1-e9003aeb.json`, SECURITY clear); Neon High approve (0/0, SECURITY clear).
