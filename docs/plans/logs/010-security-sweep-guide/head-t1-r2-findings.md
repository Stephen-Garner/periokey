# Task 1 (`010-1`) Round 2 Findings (reviewed `288df9f`)

Fix all 3 findings below on `build/010-core-sweep-fixes`, add a test that fails without each fix (CORE-9), append answer lines `R2.1`, `R2.2`, and `R2.3` to `docs/findings/build-010-core-sweep-fixes.md`, update `docs/weakenings/build-010-core-sweep-fixes.md` if `node scripts/test-changes.mjs` reports any owed weakening line, and push to `origin/build/010-core-sweep-fixes`.

## Findings

- **R2.1 Important (`src/ai-filter.ts:94`)**: Rejected measurements `"buccal three two three oh"` and `"tooth -2 buccal three two three"` still called the AI filter and typed keys from its reply (R1.2 remained open for those two cases).
  - Fix: treat `"oh"` as zero (`0`) when it occupies a depth position (after depths/numbers, as in `"buccal three two three oh"`), while keeping `"oh"` at the start of a correction (like `"oh undo that and put four"`) eligible for AI; AND restrict the tooth-number exception strictly to whole integers `1` through `32` (`Number.isInteger(n) && n >= 1 && n <= 32`, never negative numbers like `-2`, decimals, `0`, or `> 32`).
  - Test: add Live-mode tests in `src/engine.test.ts` (and `src/ai-filter.test.ts`) verifying both `"buccal three two three oh"` and `"tooth -2 buccal three two three"` make zero AI filter calls and type zero keys (while `"tooth 16 buccal three two three"` and `"oh undo that and put four"` still work).

- **R2.2 Important (`src/parser.ts:164`, `src/ai-filter.ts:116`)**: Ordinary chairside speech with homophones around `"no"`/`"not"` (such as `"I have to leave, not stay for lunch"`, `"try to not open too wide"`, `"remember to not rinse for an hour"`) triggered the AI filter because `negatedDepths(tokens)` matched weak homophones (`"to"`, `"too"`, `"for"`).
  - Fix: require clear *strong* number (`strong: true`) or explicit chart/tooth context on BOTH sides of `"no"`/`"not"` for AI routing (so `"I have to leave, not stay for lunch"` and `"try to not open too wide"` make zero AI calls and type zero keys, while `"Three two three, no, four"` and `"three, no, four"` still reject in fixed rules and route to AI when AI is enabled).
  - Test: add tests in `src/ai-filter.test.ts` and `src/engine.test.ts` proving `"I have to leave, not stay for lunch"` and `"try to not open too wide"` make zero AI calls and type zero keys, keeping `"Three two three, no, four"` covered.

- **R2.3 Important (`public/app.js:184-189`)**: A pending Start (`startMic()`) in a browser tab can outlive microphone ownership. Two races:
  1. While `ctx.resume()` or `mics.open(...)` is still awaiting, if another tab takes capture ownership (`state.captureOwner === false`), the pending Start can finish opening the mic AND still send `toggle` / `hotkeyPress`, which stops the tab that now owns the session!
  2. Even when ownership changes after `mics.open(...)` resolves, closing the mic alone still left the stale `toggle` going out.
  - Fix: track a pending-start cancellation / generation token (extract a small pure helper module or extend `src/desktop/mic-sync.ts` so it is directly unit-tested by Node!), cancel the pending Start whenever `captureOwner === false` or `listening` changes, check cancellation AFTER EVERY `await` (`ctx.resume()` AND `mics.open(...)`) and BEFORE sending `toggle` or `hotkeyPress`, and close any mic opened after cancellation.
  - Test: add tests covering BOTH timings (ownership lost during `ctx.resume()` before `mics.open`, and ownership lost while `mics.open` is awaiting before `toggle` is sent) verifying the mic is closed/never kept and zero stale `toggle`/`hotkeyPress` messages are sent!
