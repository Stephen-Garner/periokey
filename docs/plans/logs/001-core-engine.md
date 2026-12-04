# 001: Core engine extraction and strict speech-provider safety log

## 2026-12-04 builder: task 1, port shared core modules, strict provider safety, prev_tooth

Status of each item in task 1:

- Done: strict provider choice in `src/config.ts` (`pickProvider`, `keyMissing`, `missingKeyNote`). Proof: `node --test src/config.test.ts`, 10 pass. Run: `STT_PROVIDER=openai DEEPGRAM_API_KEY=fake pnpm start` printed the missing OpenAI key note and "speech none"; it did not fall back to Deepgram.
- Done: `src/stt.ts` injectable connect (`OpenAiConnect`, `headerConnect`, `browserConnect`), `openSafely`, `toBase64`. Proof: `node --test src/stt.test.ts`, 16 pass.
- Done: `prev_tooth` in `src/parser.ts` (type), `src/keymap.ts` (optional key, `program_match`, `profilesFrom`), `src/load-profiles.ts`, both profiles, `public/app.js` practice chart, `src/ai-filter.ts` (Decision 002 routing, redo prompt). Proof: `src/keymap.test.ts` 12 pass, `src/ai-filter.test.ts` 10 pass.
- Done: `src/focus.ts`, `src/chart.ts`, `src/audio.ts`. Proof: `src/chart.test.ts` 4 pass, `src/audio.test.ts` 3 pass, `src/injector.test.ts` 12 pass (new test for the `STOPPED` reply and `stoppedCount`).
- Done: `src/server.ts` imports `loadProfiles` from `src/load-profiles.ts`, builds no provider when the chosen key is missing, labels `prev_tooth`, and refuses `prev_tooth` in Live mode.
- Not done (blocked): `README.md` `prev_tooth` note. The rule checker says builders may not change `README.md` (head agent only). Head agent: please apply `docs/drafts/readme-prev-tooth.patch` (`git apply` works cleanly on this branch).

Practice recipe (`docs/verify.md`): ran `PORT=4318 pnpm start`, then drove the page's own WebSocket (`/ws`, `simulate` and `profile` messages) from a small Node client instead of clicking in a browser. Generic profile, "three two bleeding", "twelve", "back" gave keys `3 2 B`, `1 2`, `⌫`. The terminal showed no error. Server stopped after.

Checks: `node scripts/merge-pr.mjs --check --fast` passes (5 test-change reasons in `docs/weakenings/build-001-core-engine.md` for the reviewer to rule on). `tsc` clean. Parser and serial tests still pass.

Handoff:

- Files: `src/config.ts`/`.test.ts` (strict provider), `src/stt.ts`/`.test.ts` (connect injection, base64), `src/ai-filter.ts`/`.test.ts` (routing, redo prompt), `src/keymap.ts`/`.test.ts` and `src/load-profiles.ts` (prev_tooth, file reading split out), `src/parser.ts` (action type), `src/injector.ts` (focus types moved out), `src/focus.ts`, `src/chart.ts`/`.test.ts`, `src/audio.ts`/`.test.ts` (new shared modules), `src/injector.test.ts` (Stop test), `src/server.ts` (import, missing-key guard, Live prev_tooth refusal), `profiles/*.json`, `public/app.js`.
- Left for task 2: `src/engine.ts` and wiring `src/server.ts` to it. `src/chart.ts`, `src/audio.ts`, and the `Injector.stop`/`programMatch` fields are not used by the server yet; the engine uses them.
- Trap: the fixed parser never makes `prev_tooth`; only the AI filter reply does, so it only appears when the OpenAI filter is on.

## 2026-12-04: review round 1 of task 1 (Codex Astra + Gemini 4 Neon High)

Reviewed commit `5a7efaf` on `build/001-core-engine`. Official receipt: `docs/receipts/1-ec6b033b.json` (Codex Astra: `changes needed`, 2 important, 0 nit, 0 pre-existing; all 5 weakenings ruled allowed). Parallel blind review (Gemini 4 Neon High): `changes needed`, 2 important, 2 nit, 0 pre-existing; all 5 weakenings ruled allowed. `origin/main` (including PR #14 with the `README.md` `prev_tooth` unverified note) has been merged into `build/001-core-engine`.

Fix all 6 findings below on a fresh builder branch (`build/001-core-engine-fix1`, starting from this commit), answer R1.1 through R1.6 in `docs/findings/build-001-core-engine.md` (one line each: `- R1.<n> <Label>: fixed: <10-300 char note>`), update `docs/weakenings/build-001-core-engine.md` if `node scripts/test-changes.mjs` flags any newly edited test file, and prove every Important fix with a test that fails without it (CORE-9):

- **R1.1 [Important, Astra]** `src/config.ts:33`: Invalid or misspelled `STT_PROVIDER` (for example `STT_PROVIDER=opneai` with a Deepgram key set) silently falls back to Deepgram and reports `keyMissing: false`. Allow automatic provider selection ONLY when `STT_PROVIDER` is blank/unset. For any non-blank unrecognized `STT_PROVIDER` value, keep `provider: null` (or mark an invalid provider error), disable `aiFilter`, keep the microphone off in `src/server.ts` (never silently selecting Deepgram or OpenAI), surface a clear setting-error message in `keyStatus` and `missingKeyNote` / startup note (without printing any API key), and add unit tests in `src/config.test.ts` proving unknown `STT_PROVIDER` values never fall back.
- **R1.2 [Important, Astra]** `profiles/eaglesoft.json:10`, `src/chart.ts`, `public/app.js`: `README.md` now holds the `prev_tooth` unverified note via PR #14 (merged into this branch). Update the comments in `src/chart.ts` and `public/app.js` that currently state `prev_tooth` Left matches confirmed Eaglesoft behavior so they clearly say it is unverified/simulated until checked in real Eaglesoft.
- **R1.3 [Important, Neon High]** `src/stt.test.ts:255`: Add unit tests exercising malformed API keys (e.g., whitespace `"bad key secret123"` for `deepgramProvider` and `openAiProvider(..., browserConnect)`, and CRLF `"bad\r\nkey secret123"` for `openAiProvider(..., headerConnect)`) to prove `start()` does not throw synchronously, `onError` fires with the fixed safe message and never contains the key substring, and returned `sendAudio()`/`close()` are safe no-ops.
- **R1.4 [Important, Neon High]** `src/keymap.test.ts:154`: Add unit tests in `src/keymap.test.ts` proving a valid string `program_match` passes `validateProfile` and a non-string `program_match` (for example `123`) throws `/program_match must be text/`.
- **R1.5 [Nit, Neon High]** `src/audio.test.ts:5`: Test `resample` with non-zero sample values (such as a ramp or constant) rather than all zeros, and add a direct unit test for `merge`.
- **R1.6 [Nit, Neon High]** `src/stt.ts:57`: When `openSafely` catches a socket constructor error, return a dead session whose `close()` calls `clearTimeout` on the deferred `onError` timer so calling `close()` before the tick suppresses `onError` (consistent with live sessions), and cover this in `src/stt.test.ts`.

## 2026-12-04 builder: task 1 fix round 1 (R1.1 to R1.6)

Branch `build/001-core-engine-fix1`, from `eef5c36`. Fix commit `4c02653`.

- R1.1 done. `src/config.ts`: a non-blank unknown `STT_PROVIDER` gives `provider: null`, `providerInvalid: true`, `aiFilter: false`, and `INVALID_PROVIDER_NOTE` in `keyStatus` and `missingKeyNote`. `src/server.ts` logs that note at startup and shows it on the page; no provider is built, so the mic stays off. Test: `src/config.test.ts` "a misspelled STT_PROVIDER picks no service..." (fails when the `if (choice) return null` guard is removed). Run: `STT_PROVIDER=opneai DEEPGRAM_API_KEY=<fake>` started with speech "none", the note in the log and page, and the fake key absent from the log.
- R1.2 done. `src/chart.ts` and `public/app.js` comments now say the `prev_tooth` Left jump is simulated and unverified until checked in real Eaglesoft.
- R1.3 done. `src/stt.test.ts` "a malformed key never throws..." covers Deepgram and OpenAI browser (`"bad key secret123"`) and OpenAI header (`"bad\r\nkey secret123"`). Fails when `openSafely` rethrows.
- R1.4 done. `src/keymap.test.ts` "program_match is optional text...". Fails when the `program_match` check is removed.
- R1.5 done. `src/audio.test.ts`: ramp and steady-level resample at 48 kHz, interpolation at 32 kHz, and a direct `merge` test. Fail when `merge` stops advancing its offset or resample stops interpolating.
- R1.6 done. `src/stt.ts` `openSafely` returns a dead session whose `close()` clears the error timer. Test: `src/stt.test.ts` "closing a malformed-key session before the next tick silences its error" (fails when `close()` is a no-op).
- Practice recipe (`docs/verify.md`) run on port 4318 through the page's WebSocket: generic profile, "three two bleeding" sent 3 2 B, "twelve" sent 1 2, "back" sent ⌫; no error in the terminal. Server stopped.

Handoff:

- Files: `src/config.ts` (R1.1), `src/server.ts` (R1.1 note and log), `src/stt.ts` (R1.6), `src/chart.ts` and `public/app.js` (R1.2 comments), `src/config.test.ts`, `src/stt.test.ts`, `src/keymap.test.ts`, `src/audio.test.ts` (tests), `docs/findings/build-001-core-engine.md` (answers), `docs/weakenings/build-001-core-engine.md` (the `src/stt.test.ts` reason now also covers the new 5 ms waits, which `test-changes.mjs` flags as `wait-added`).
- Left: Task 2 (engine extraction). The engine should keep `providerInvalid` as a refusal reason next to `keyMissing`.
- Traps: this worktree had no `node_modules`; run `pnpm install --frozen-lockfile` first, or `src/stt.test.ts` fails to import `ws`. A `fix` commit needs its `Fixes:` line as the very last line, after any `Co-Authored-By` line.

## 2026-12-04 builder: task 2 (engine extraction)

Branch `build/001-core-engine-2`, from `a1ff622`.

- Engine done. `src/engine.ts` holds all session state; `src/server.ts` is now only the web server, WebSocket, and `createEngine` wiring.
- Strict provider refusal done. `keyMissing` and `providerInvalid` both block Start and connect nothing. Tests: "Deepgram/OpenAI chosen with only the other key...", "a misspelled STT_PROVIDER blocks Start...". The second fails when `providerInvalid` is removed from Start.
- `configBlock` done. Test "a config block stops listening, refuses Start and typed phrases, and lifts cleanly" (fails when the Start guard is removed).
- Focus loss done. Tests: "losing focus after it was seen pauses listening", "focus never seen yet does not pause" (fails when `targetSeen` is dropped), "a failed focus check right before typing pauses and types nothing" (fails when the pre-type check is removed).
- Mid-phrase Stop races done. Tests: "Stop pressed during the focus check...", "Stop while keys are being typed tells the typer to stop", and the late `stopped after 0` / `stopped after 2` pair.
- Live vs Practice done. "live: no message to the page ever holds the spoken words" (fails when the practice-only `heard` guard is removed), "practice: the page hears the words...", `prev_tooth` live refusal and practice Left key, tooth jumps (`goto_tooth`, `set_tooth`) refused live, `not_set` 10 to 15 refused live (fails when that guard is removed) and labeled in practice.
- `noProgramNote`, `reconfigure`, `close` done. `close` test fails (focus checks continue) when `clearInterval` is removed; `reconfigure` test fails when the vanished-profile fallback is removed.
- One untested line: the `providerInvalid` check inside `providerFor` is a second guard; `readConfig` already gives `provider: null` then, so no test can tell it apart.
- Checks: `node scripts/merge-pr.mjs --check --fast` passed all 11. `node --test src/engine.test.ts` 26 pass; config, injector, serial, parser test files pass.
- Practice recipe (`docs/verify.md`) on port 4318 through the page's WebSocket: generic profile, "three two bleeding" sent 3 2 B, "twelve" sent 1 2, "back" sent ⌫; no error. Also `STT_PROVIDER=openai` with only a fake Deepgram key: the log shows the OpenAI missing-key note, "speech none", and never the key.

Handoff:

- Files: `src/engine.ts` (new, the engine), `src/engine.test.ts` (new, 26 tests), `src/server.ts` (now wires `createEngine`), plan Decision log, this note.
- Left: the plan's last box (`merge-pr.mjs --check` full run at merge). Head agent: `docs/architecture.md` should list the engine as its own part.
- Traps: I stopped the recipe server with `pkill -f "node src/server.ts"`, which matches any PerioKey server on this Mac; if another thread's server stopped at about this time, that was it. Use the process ID instead. The `close` test waits 600 ms, and focus tests wait for the 500 ms focus timer.

## 2026-12-04: review round 1 of task 2 (Codex Astra + Gemini 4 Neon High)

Reviewed commit `29ecaf3` on `build/001-core-engine-2`. Codex Astra (`changes needed`, 3 important, 0 nit, 0 pre-existing; weakening on `src/engine.test.ts` ruled allowed; session `rollout-2026-12-04T03-43-46-01a240a7-2953-71c1-8fdc-32f118296ef0.jsonl` used a comma in its `TASK:` line so `receipt.mjs make` declined it). Parallel blind review by Gemini 4 Neon High (`changes needed`, 2 important, 1 nit, 0 pre-existing; weakening on `src/engine.test.ts` ruled allowed).

Fix all 5 findings below on a fresh builder branch (`build/001-core-engine-2-fix1`, starting from this commit), answer R1.1 through R1.5 in `docs/findings/build-001-core-engine-2.md` (one line each: `- R1.<n> <Label>: fixed: <10-300 char note>`), update `docs/weakenings/build-001-core-engine-2.md` if `node scripts/test-changes.mjs` flags any newly added wait/guard change, prove every Important fix with a test that fails without it (CORE-9), and stamp your final commit with `Verified: ran, tests, checks`:

- **R1.1 [Important, Astra + Neon High]** `src/engine.ts:461-464`, teardown race / post-close side effects: `close()` clears timers and closes `session`/`injector` without stopping listening, advancing `sessionId`, calling `injector?.stop?.()`, clearing `recentPhrases`, or setting a `closed` guard. Reproduced in three ways: (a) holding a Live phrase at the pre-typing `focusCheck()` and calling `close()` then releasing `focusCheck()` still types into the window; (b) calling `close()` with an in-flight AI `filter()` still runs `decide()` -> `injector.type(...)` (or `flashRepeat()`, scheduling a new 1500 ms `repeatTimer` after `close()`); (c) calling `close()` with `targetSeen === true` and an in-flight interval `focusCheck()` (or rejected `injector.type()` on shutdown) still emits messages or calls `injector.showStatus("Paused")`. Fix: add a `closed = false` flag in `createEngine`; in `close()`, set `closed = true`, `state.listening = false`, `state.connecting = false`, `sessionId += 1`, `recentPhrases = []`, clear `focusTimer` and `repeatTimer`, call `injector?.stop?.()`, close and null `session` and `injector`; guard `broadcastState()`, `stopListening()`, `flashRepeat()`, `typing`'s error handler, and all post-await callbacks with `closed` and `id !== sessionId`. Add regression tests in `src/engine.test.ts` proving an in-flight pre-typing `focusCheck()`, an in-flight `filter()`, and an in-flight interval `focusCheck()` resolving or rejecting after `close()` type zero keys, emit zero messages, and schedule no timers.
- **R1.2 [Important, Astra]** `src/engine.ts:271`, sending speech to AI filter after settings are blocked or session stopped: Queuing a correction phrase and immediately calling `setConfigBlock()` (or stopping the session) still invokes `filter(...)` because the `id !== sessionId` check at line 277 runs only after `await filter(...)`. Fix: check `if (closed || id !== sessionId || configBlock) return;` inside the queued typing callback before calling `filter(...)` (while keeping the check after `await filter(...)`). Add a regression test in `src/engine.test.ts` proving a queued correction makes zero `filter()` calls once `setConfigBlock(...)` is called.
- **R1.3 [Important, Astra]** `src/engine.ts:360-371`, Live chart readings reach the page (PHI emission in Live mode): In Live mode, accepted phrases append clinical depth/action labels to `state.recent` and emit `{ type: "entry", actions, keys }`, sending patient chart readings to the page and later `state` messages. This violates the plan's zero-PHI-emission requirement in Live mode. Fix: update `state.recent` and emit `{ type: "entry", ... }` only in Practice mode (`mode === "practice"`); in Live mode, emit only `{ type: "earcon", kind: "tick" }` and `broadcastState()` (and clear `state.recent = []` when entering Live mode in `setMode("live")` so no practice entries linger). Extend the Live privacy test in `src/engine.test.ts` to assert that neither spoken words nor numeric chart readings/actions/keys appear in any emitted message (`heard`, `entry`, or `state.recent`) in Live mode, while Practice mode continues to emit `entry` and update `state.recent`.
- **R1.4 [Important, Neon High]** `src/engine.ts:388-394`, stale async response race in `focusTimer`: `focusTimer` calls `focusOnTarget()` without capturing `sessionId`, and its `.then((focus) => ...)` does not check `id === sessionId && state.mode === "live" && state.listening && !closed` before mutating `targetSeen` or calling `pauseForFocus(focus)`. A delayed `focusCheck()` from Session 1 resolving after Stop + Start into Session 2 corrupts `targetSeen` or falsely pauses Session 2. Fix: capture `const id = sessionId;` before calling `focusOnTarget()` and guard the `.then(...)` callback with `if (closed || id !== sessionId || state.mode !== "live" || !state.listening) return;`. Add a regression test in `src/engine.test.ts` with a delayed `focusCheck()` across Stop + Start proving stale focus replies from Session 1 neither set `targetSeen` nor pause Session 2.
- **R1.5 [Nit, Neon High]** `src/engine.ts:442-449`, stale hotkey registration on `reconfigure`: When `injector` is already created in Live mode and `reconfigure(next, nextProfiles)` changes `config.hotkey`, `injector.watchHotkey(config.hotkey, toggle)` is not called again, leaving the helper watching the old hotkey. Fix: in `reconfigure`, if `injector` is non-null and `next.hotkey !== prevHotkey`, update `globalHotkey = injector.watchHotkey(config.hotkey, toggle)` and add a unit test in `src/engine.test.ts`.

## 2026-12-04 builder: task 2 fix round 1 (R1.1 to R1.5)

Branch `build/001-core-engine-2-fix1`, started from `4ca91f2`.

- R1.1 done. `close()` now sets `closed`, stops listening, bumps `sessionId`, clears phrases, calls `injector.stop()`, and nulls `session` and `injector`. `broadcastState`, `stopListening`, `flashRepeat`, the typing error handler, and the post-await steps bail when closed. Tests: "close during the focus check before typing...", "close while keys are typing...", "close during the AI filter (accept/reject)..." (waits 1600 ms, past the 1500 ms repeat timer), "close during the focus watch: a late mismatch/throws reply...".
- R1.2 done. The queued filter job returns before `filter()` when closed, the session changed, or a settings block is set. Test: "a settings block while a correction waits in the queue sends no speech to the AI filter".
- R1.3 done. Live mode emits only the `tick` earcon and state, never `entry` or `state.recent`; `setMode("live")` clears `state.recent`. The Live privacy test now also checks no `entry`, empty `recent`, no depth values. New test: "practice still shows chart readings, and switching to live clears them from the page".
- R1.4 done. The focus watch captures `sessionId` and ignores a reply after close, a session change, a mode change, or Stop. Test: "live: a slow focus reply from before Stop and Start does not judge the new session".
- R1.5 done. `reconfigure` calls `watchHotkey` again when the hotkey changed and an injector exists. Test: "live: reconfigure with a new hotkey makes the helper watch the new key".

CORE-9 proof: with each fix removed in turn from the committed `src/engine.ts`, its tests failed (R1.1: all 6 close-race tests; R1.2, R1.3 x2, R1.4, R1.5: their named test), then the file was restored. `node --test src/engine.test.ts`: 36 pass, 0 fail.

Verify run (`docs/verify.md`, practice page): started `PORT=4318 pnpm start`, page returned 200, drove the page's WebSocket with the generic profile: "three two bleeding" gave `3 2 B`, "twelve" gave `1 2`, "back" gave `⌫`; the terminal showed no error.

Handoff:
- `src/engine.ts`: the five fixes above.
- `src/engine.test.ts`: 9 new tests, Live privacy test extended.
- `docs/findings/build-001-core-engine-2.md`: answers R1.1 to R1.5.
- `docs/weakenings/build-001-core-engine-2.md`: reason now also covers the 600 ms and 1600 ms waits.
- Left: fresh dual review. Trap: Live mode no longer shows "Keys sent" on the page; that is the R1.3 fix, not a bug.
