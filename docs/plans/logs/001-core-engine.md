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
