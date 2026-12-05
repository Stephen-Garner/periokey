# Task 1 Sweep Findings: Core Runtime Remediation (`build/010-core-sweep-fixes`)

Fix every item below on `build/010-core-sweep-fixes`, adding regression tests that fail without each fix (CORE-9). Whenever an existing test expectation is intentionally tightened/revised (such as `src/ai-filter.test.ts`, `src/stt.test.ts`, `src/injector.test.ts`, `src/keymap.test.ts`), record one plain-English reason line per modified test file in `docs/weakenings/build-010-core-sweep-fixes.md` (`node scripts/test-changes.mjs` lists owed lines).

## 1. Prototype-property lookup, signed/decimal numbers, and keymap integer/fail-closed guards (INV-1, INV-6)
- `src/parser.ts`:
  - Guard all dictionary lookups (`NUMBER_WORDS`, `HOMOPHONES`, `COMMANDS`, `TENS`) with `Object.hasOwn` (or `Map`) so prototype property names like `"constructor"`, `"toString"`, `"valueOf"`, `"__proto__"` are treated as unknown words, never numbers or commands.
  - Detect signed integers (`-2`) and decimals (`3.5`) BEFORE stripping punctuation, turning them into `out_of_range` tokens so `"-2"` never parses as `2` and `"3.5"` never parses as `3 5`.
- `src/keymap.ts`:
  - In `encodeDepth`, return `null` unless `Number.isInteger(value) && value >= 1 && value <= 15`.
  - In `encodeActions`, fail closed (`return null`) on any unrecognized action type.
- Tests (`src/parser.test.ts`, `src/keymap.test.ts`): verify `"constructor"`, `"three two constructor"`, `"-2"`, `"3.5"`, `"three 3.5 two"` are rejected/ignored with zero keys, and verify `encodeDepth` / `encodeActions` reject non-integers and unknown action types.

## 2. Eliminate partial-phrase emission in `extractRuns` (INV-1)
- `src/parser.ts`:
  - When a phrase contains unknown words and a candidate run of 3+ depths is found, reject the ENTIRE phrase (`{ status: "reject", ... }`) if the phrase also contains any `out_of_range` token (`sixteen`, `302`, `3.5`, `-2`), `0` (`zero`), `back`/`skip`/`pause`, duplicate `bleeding` (`bleeding bleeding`), or an unresolved correction cue (e.g. `"actually"`, `"make that"`, `"change that"`, `"wait no"`, `"sorry"`, `"meant"`).
  - Keep ordinary chatter with NO depth run (e.g. `"how was your weekend"`, `"see you in twenty minutes"`) ignored, and keep clean chatter + clean 3+ depth run (e.g. `"open wider three two three"`, `"buccal three two three"`) accepted.
- Tests (`src/parser.test.ts`): verify `"open wider, three two three sixteen"`, `"buccal three two three 302 four three two"`, `"buccal three two three zero"`, `"buccal three two three back"`, `"buccal three two three pause"`, `"buccal three two three bleeding bleeding"`, and `"three two three, actually make that four"` all reject whole (zero actions) while clean `"open wider three two three"` still accepts `[3, 2, 3]`.

## 3. Whitespace-only `window_match` and control-char validation (INV-4)
- `src/keymap.ts`: in `validateProfile`, reject control characters (`[\x00-\x1f\x7f]`) in `window_match` and reject non-empty whitespace-only `window_match` (e.g. `" "` or `"\t"`).
- `src/engine.ts`: in `targetWindow()`, trim both candidates: `(config.targetWindow.trim() || profiles.get(state.profile)?.window_match.trim() || "")`.
- Tests (`src/keymap.test.ts`, `src/engine.test.ts`): verify whitespace-only `window_match` is rejected by `validateProfile` and refused by Live mode.

## 4. Tighten `needsAiFilter`, bound AI inputs/actions, and enforce 3-site tooth side limit (INV-1, INV-2)
- `src/ai-filter.ts`:
  - Restrict `needsAiFilter` to phrases with recognizable spoken chart-correction or tooth-edit cues (for example correction words like `actually`, `wait`, `sorry`, `meant`, `change`, `make that`, `instead`, `redo`, `scratch`, `not`, `no` with charting context, or explicit tooth/surface references like `tooth`, `buccal`, `lingual`, `facial`, `palatal`, `mesial`, `distal` combined with depths/numbers). Ordinary conversation (`"see you in six months"`, `"see you in three months"`, `"the last appointment was on Monday"`), clean fixed-rule phrases (`"open wider three two three"`), and plain rejected numbers (`"twenty"`) MUST return `false` (zero AI calls).
  - Bound combined input text + context sent to OpenAI (e.g. refuse / return null without calling `fetch` if combined input exceeds 2000 chars).
  - In `readNanoReply`, bound all action types and total length (`back <= 12`, `depth <= 48`, `skip <= 12`, `prev_tooth <= 6`, `bleeding <= 48`, total `valid.length <= 64`), reject consecutive `bleeding` actions (matching `parsePhrase`), and reject `tooth_edit` unless `depths.length >= 1 && depths.length <= 3` (each side of a tooth has exactly 3 sites). Reject an over-limit reply as a unit (`null`).
- `src/chart.ts`:
  - In `applyActions` for `tooth_edit`, validate all depths upfront (`1..3` integer depths in `1..15`) before mutating the chart so a buccal edit can never spill into lingual and extra depths are never silently dropped.
- Tests (`src/ai-filter.test.ts`, `src/chart.test.ts`): update old expectations (document in `docs/weakenings/build-010-core-sweep-fixes.md`) and test zero AI calls for ordinary conversation / clean runs / plain rejects, input size cap, action count caps (`skip`, `prev_tooth`, `bleeding`, total), consecutive `bleeding` rejection, and 3-site `tooth_edit` limit.

## 5. Zero PHI in console errors and broadcast status messages + clear stale Repeat on Stop (INV-3)
- `src/focus.ts`:
  - In `typeReplyLog`, never pass raw unknown helper error text to the console or thrown errors: recognize only fixed prefixes (`LOST_FOCUS <n>`, `STOPPED <n>`, `MODIFIER_HELD <n>`) and map any other `ERR ...` or unexpected reply to a fixed safe string (e.g. `"Windows typing helper reported an error."`).
  - In `pauseNote` / focus messages, never echo raw `window_match` text; display only the software/profile label and match status so a pasted patient title can never be broadcast to connected pages.
- `src/engine.ts`:
  - In `broadcastState()`, do not broadcast raw `targetWindow` text in Live mode (or replace with a boolean / software label only; check `public/app.js` and `src/desktop/pill.ts` callers so UI still works cleanly without displaying raw `window_match` text in Live status messages!).
  - Clear `state.repeat = false`, `state.repeatNote = ""`, and `clearTimeout(repeatTimer)` in `stopListening` and `startListening` so stale `"Repeat"` never masks `"Paused"` or focus-loss warnings.
- Tests (`src/injector.test.ts:223`, `src/engine.test.ts`): update `injector.test.ts` (document in `docs/weakenings/build-010-core-sweep-fixes.md`) to assert a synthetic private-text marker in a helper error reaches neither `console.warn` nor thrown error messages; verify a synthetic patient title in `window_match` does not appear in Live status/focus messages.

## 6. Record `targetSeen = true` after successful pre-type focus check (INV-4)
- `src/engine.ts`:
  - In `handlePhrase` (around line 473), when `focus === "match"` succeeds, set `targetSeen = true` so focus loss right after a phrase is caught on the very next 500 ms background focus poll instead of leaving Live listening.
- Test (`src/engine.test.ts`): verify that after a phrase passes its focus check, the first subsequent focus poll mismatch pauses Live and discards pending speech.

## 7. Target verification gate in Live mode & `profiles/generic.json` (INV-6)
- `profiles/generic.json`: set all 8 `verified` keys (`window_match`, `program_match`, `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, `prev_tooth`) to `false` (Practice mode still runs all keys regardless of `verified`).
- `src/engine.ts`: in `startListening()` for Live mode, require `isKeyVerified(profile, "window_match") && isKeyVerified(profile, "program_match")` (unless overridden only in existing Practice mode; never in Live mode) with a clear note directing the user to verify the target window and program first.
- `src/keymap.ts`: in `unverifiedKeysForActions(actions, profile)`, for `action.type === "depth"`, require `"after_each_depth"` whenever `profile.after_each_depth !== "none" || profile.name !== "eaglesoft"` (keeping Eaglesoft's documented on-site single-digit 1 to 9 exception specific to Eaglesoft when `after_each_depth === "none"`).
- Update affected unit tests (`src/keymap.test.ts`, `src/engine.test.ts`, and any `src/desktop/*.test.ts` that rely on `generic.json` or Live mode test fixtures) and record reasons in `docs/weakenings/build-010-core-sweep-fixes.md`.

## 8. Speech failed-transcription handling, browser reconnect clarity, and `closing` guards (INV-1, INV-5)
- `src/stt.ts` & `src/engine.ts`:
  - When OpenAI emits `conversation.item.input_audio_transcription.failed`, do NOT silently drop it and advance to the next queued phrase! Emit a transcription-failure signal (e.g. `onError` or dedicated `onFailedPhrase` / pause + clear pending queue) so Live pauses with a clear Repeat/check-chart message and discards later pending phrases until the user resumes.
  - In `deepgramProvider` and `openAiProvider`, add `if (closing) return;` at the start of `"open"` and `"message"` handlers.
  - Update `RECONNECT_FAILED_MESSAGE` to mention checking both internet connection and API key (since browser `WebSocket` hides HTTP 401/403 status), and add a dedicated browser opaque-error test in `src/stt.test.ts` verifying bounded retries, zero audio sent during retry, and the updated message.
- Update `src/stt.test.ts` (document revised `OrderedQueue` failure expectation in `docs/weakenings/build-010-core-sweep-fixes.md`).

## 9. Local server capture ownership, socket error/readyState guards, and `src/server.test.ts` (INV-3, INV-4, INV-5)
- `src/server.ts`:
  - Extract a testable `createLocalServer(...)` factory so tests can spin up an ephemeral port (`0`) without auto-listening on import.
  - Check `client.readyState === WebSocket.OPEN` inside `emit` and attach `client.on("error", ...)` so broken sockets never crash the server.
  - Track a single capture-owner WebSocket client (`captureOwner`): only the tab that pressed Start owns mic capture (`isCaptureOwner` flag in state or server only accepts binary PCM audio from `captureOwner`); if `captureOwner` disconnects while listening or connecting, immediately stop/pause the engine so opening a new tab requires a fresh Start.
- `public/app.js`:
  - Respect capture ownership (only run/keep mic open when this tab is the capture owner) and remove duplicate `renderLog()` at line 484.
- Add `src/server.test.ts` testing:
  - `127.0.0.1` loopback binding.
  - `/ws` Origin allowlist (`http://localhost:<port>` and `http://127.0.0.1:<port>` allowed; missing Origin, foreign Origin, wrong port, and wrong WS path rejected).
  - Static file allowlist (404 for `/.env`, `/../.env`, `/package.json`, traversal paths).
  - Multi-tab capture ownership (only owner audio forwarded; owner disconnect pauses engine).
  - Zero PHI or API keys logged to console during Live operation.

## 10. Strengthen invariant test guards in `src/engine.test.ts` (INV-3, INV-5, INV-7)
- Fix stale Deepgram mock in `src/engine.test.ts` (pass spy `deepgramConnect` instead of only patching `globalThis.WebSocket`).
- Add Deepgram INV-7 BAA connection-count tests matching OpenAI (0 connections without BAA or with only OpenAI BAA; 1 connection with Deepgram BAA).
- Spy on `console.log`/`console.warn`/`console.error` during Live-mode runs to assert zero transcripts, keys, or patient window titles are logged.
- Include rejected phrases (`"sixteen"`, `"302"`) and AI-filtered phrases in the Live zero-PHI test.
