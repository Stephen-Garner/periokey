# Slice 011 Task 1 Round 1 Findings (`build/011-core-sweep-fixes` at `a1f2775`)

Codex Astra (`docs/receipts/011-1-586de61e.json`, `LEVEL: deep`, all 11 weakenings allowed, `CL-1: ok`) found 3 important items. Gemini 4 Neon High approved `a1f2775` (`0/0`, `SECURITY: clear`, all 11 weakenings allowed, `CL-1: ok`).

First merge `origin/main` into `build/011-core-sweep-fixes` so the branch has `docs/receipts/011-1-586de61e.json` and this findings file. Fix all 3 findings below, prove every new test fails before its fix and passes after (CORE-9), answer every finding in `docs/findings/build-011-core-sweep-fixes.md` (`- R1.<n> Important: fixed: <10-300 char note>`, verified with `node scripts/findings.mjs`), update `docs/weakenings/build-011-core-sweep-fixes.md` if `node scripts/test-changes.mjs` reports any new weakening lines (every line <= 300 chars), run `pnpm test`, `pnpm run build:desktop`, `pnpm run check:version`, `node scripts/merge-pr.mjs --check --fast`, and `docs/verify.md` practice check, stamp the product commit `Verified: ran, tests, checks`, and push to `origin/build/011-core-sweep-fixes` (PR #141).

## Findings

1. **R1.1 Important (`src/parser.ts:247`)**: Invalid tooth numbers with spoken homophones still produce chart entries and reach the AI filter.
   - `"tooth minus too buccal three two three"` and `"tooth three point too buccal three two three"` accepted depths `3 2 3` at the current chart position (with AI off) and returned `true` from `needsAiFilter` (with AI on), because `spokenSignedOrDecimalAt` called `wholeNumberAt` which ignores `HOMOPHONES` (`"too"`, `"to"`, `"for"`, `"won"`, `"ate"`, `"oh"`).
   - Fix: Recognize `HOMOPHONES` too when parsing the numeric words inside `spokenSignedOrDecimalAt` (both after a spoken sign like `"minus"`/`"negative"` and on either side of `"point"`), emitting `{ kind: "out_of_range", word: ... }` so both `"tooth minus too ..."` and `"tooth three point too ..."` reject whole with 0 AI calls and 0 keys.
   - Tests (CORE-9): Add parser tests in `src/parser.test.ts` and Live engine tests in `src/engine.test.ts` (with AI both OFF and ON) for `"tooth minus too buccal three two three"` and `"tooth three point too buccal three two three"` asserting 0 AI calls and 0 keys.

2. **R1.2 Important (`public/app.js:230`, `src/desktop/mic-sync.ts`)**: Automatic USB microphone switching (`deviceChange`) and unplug recovery (`recoverMic`) bypass Stop cancellation.
   - Starting a switch back to the saved USB mic (or an unplug recovery), sending the stopped state (`listening: false`), and letting the new mic finish opening left `listening: false` with an open USB track.
   - Fix: Route BOTH `deviceChange` (USB plug-back switch) and `recoverMic` (unplug fallback) through `createPageCapture` (sharing the same Stop and capture-loss cancellation gate as `switchMic`), so neither starts when `!listening` or `!owns`, and any replacement track that finishes opening after Stop or capture loss is immediately closed. Update `public/app.js` to call the `capture` helper instead of calling `mics.recover(...)` and `mics.deviceChange(...)` directly.
   - Tests (CORE-9): Add tests in `src/desktop/mic-sync.test.ts` proving Stop arriving while `deviceChange` is opening AND Stop arriving while `recover` is opening both leave 0 open tracks (plus capture loss during each), and verify existing tests still pass.

3. **R1.3 Important (`src/ai-filter.ts:120`)**: Ordinary patient speech containing `"teeth"` and a number elsewhere still reaches the AI filter.
   - `"My teeth hurt for three days"` returned `ignore` from `parsePhrase` but returned `true` from `needsAiFilter` because `if (hasTooth && hasStrongNumber) return true;` treated `"three"` anywhere in the sentence as a chart cue whenever `"teeth"` appeared.
   - Fix: Distinguish surface words (`buccal`, `lingual`, `facial`, `palatal`, `mesial`, `distal`) from bare `"tooth"`/`"teeth"`:
     - A surface word with a strong number still routes to AI.
     - Bare `"tooth"`/`"teeth"` without a surface word or edit/correction cue routes to AI ONLY when a strong number identifies the tooth (e.g. immediately after `"tooth"`/`"teeth"`, or `"tooth number <N>"`), not when an unrelated number appears later in ordinary patient speech like `"My teeth hurt for three days"`.
   - Tests (CORE-9): Add tests in `src/ai-filter.test.ts` and `src/engine.test.ts` proving `"My teeth hurt for three days"` makes 0 AI calls and types 0 keys, while valid tooth edits (`"tooth 16 buccal three two three"`, `"tooth three buccal four three four"`, `"tooth 14 three two three"`) still route to AI.
