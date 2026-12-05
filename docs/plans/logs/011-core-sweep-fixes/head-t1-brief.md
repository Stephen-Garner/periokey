# Slice 011 Task 1 Brief: Core Runtime Sweep Fixes + R4.1-R4.3

Carry forward all 10 Area A core runtime security/spec-compliance fixes from `origin/build/010-core-sweep-fixes` (`7265e95`) and close the 3 remaining Round 4 findings (`R4.1`-`R4.3`) cleanly on branch `build/011-core-sweep-fixes`.

## 1. Branch setup and cleanup (critical)

1. Fetch origin and create `build/011-core-sweep-fixes` from `origin/build/010-core-sweep-fixes`:
   ```sh
   git fetch -q origin
   git switch -c build/011-core-sweep-fixes origin/build/010-core-sweep-fixes
   git merge --no-edit origin/main
   ```
2. Remove all Slice 010 paperwork carried over from `origin/build/010-core-sweep-fixes` so this branch touches ONLY Slice 011 files and product/test code:
   ```sh
   git checkout origin/main -- docs/plans/active/010-security-sweep-guide.md docs/plans/logs/010-security-sweep-guide.md
   git rm -f docs/findings/build-010-core-sweep-fixes.md docs/weakenings/build-010-core-sweep-fixes.md
   ```
   (Verify with `git diff --stat origin/main...HEAD` that ZERO Slice 010 files and ZERO lead-only paths appear in the diff!)
3. Create `docs/weakenings/build-011-core-sweep-fixes.md` by starting from `git show origin/build/010-core-sweep-fixes:docs/weakenings/build-010-core-sweep-fixes.md`, and update any reason line whose test file you also edit for R4.1-R4.3 (every line MUST be <= 300 characters and `node scripts/test-changes.mjs` must report zero owed lines).
4. Record task lifecycle with `node scripts/slice.mjs task start 1` at start and `node scripts/slice.mjs task done 1 --commit <sha>` before finishing.

## 2. Three surgical fixes to implement (`R4.1`-`R4.3`)

Reference details also live in `docs/plans/logs/010-security-sweep-guide/head-t1-r4-findings.md` and `docs/plans/logs/010-security-sweep-guide/head-t1-sweep-findings.md`.

### R4.1: Invalid tooth numbers spoken as words (`src/parser.ts`)
- Problem: `"tooth 33"` and `"tooth thirty-three"` are rejected, but `"tooth three point five buccal three two three"` and `"tooth minus two buccal three two three"` still typed `3 2 3` with AI off and called the AI filter (typing its reply) with AI on.
- Fix: In `src/parser.ts` (around `wholeNumberAt` / `tokenize`, line 210), when reading a number immediately after `"tooth"` / `"teeth"`, also recognize spoken signs (`"minus"`, `"negative"` followed by a number word or digits, e.g. `"minus two"`, `"negative three"`, `"minus 2"`) and spoken decimals (`"<number> point <number>"`, e.g. `"three point five"`, `"zero point five"`, `"3 point 5"`), emitting `{ kind: "out_of_range", word: ... }` so BOTH fixed rules (AI off) AND `needsAiFilter` / `hasRejectedDepth` (AI on) reject the entire phrase with 0 AI calls and 0 keys.
- Watch out: Ordinary words like `"good point"` or `"minus"` with no following number must remain normal unknown words.
- Tests (CORE-9, prove they fail without the fix): Add parser unit tests in `src/parser.test.ts` AND Live engine tests (both AI OFF and AI ON) in `src/engine.test.ts` proving `"tooth three point five buccal three two three"` and `"tooth minus two buccal three two three"` produce 0 AI calls and 0 keys, while valid `"tooth 16 buccal three two three"` and `"tooth three buccal four three four"` still work as expected.

### R4.2: Ordinary speech about teeth with weak homophone numbers (`src/ai-filter.ts`)
- Problem: `"My teeth are not too sensitive"` still made 1 AI call because `if (hasTooth && hasNumber) return true;` at `src/ai-filter.ts:123` counted weak homophone `"too"` (`strong: false`) as the number `2`.
- Fix: In `needsAiFilter` (`src/ai-filter.ts`), require `hasStrongNumber` (strong number token, never weak homophones like `"to"`, `"too"`, `"for"`, `"won"`, `"ate"`) on the `hasTooth` rule as well (`if (hasTooth && hasStrongNumber) return true;`), and remove `hasNumber` if no longer referenced.
- Tests (CORE-9, prove they fail without the fix): Add tests in `src/ai-filter.test.ts` and `src/engine.test.ts` proving `"My teeth are not too sensitive"` makes 0 AI calls and types 0 keys, while real tooth edits (`"tooth 16 buccal three two three"`, `"tooth three buccal four three four"`) still route to AI.

### R4.3: Pending automatic mic open / device switch stays active after Stop (`src/desktop/mic-sync.ts`, `public/app.js`)
- Problem: Pressing Stop (`listening: false`) while an automatic state-driven open (`autoStart`) OR a mic device switch (`switchMic`) is still awaiting (`resume()` or `open()`) leaves an active microphone track open (and a pending `switchMic` was not cancelled by Stop at all, opening a second mic track even though `listening` is `false`).
- Fix: In `createPageCapture` (`src/desktop/mic-sync.ts`, around lines 310-377):
  - When `onState` transitions to `!state.listening` (Stop), cancel BOTH pending starts/autoStarts AND any pending `switchMic` operation.
  - Ensure `switchMic` checks both capture ownership AND that listening has not stopped (and does not open a mic when `!state.listening`).
  - Ensure the `close` callback passed to `startThenSend` closes any track opened late by a cancelled `autoStart`, cancelled `switchMic`, or cancelled `start` whenever `!owns() || !deps.state()?.listening` (note: during a user-initiated `start()` while `state.listening === false`, `live()` stays true unless cancelled by `starts.cancel()` or `!owns()`, so `close()` only runs when the in-flight operation was actually cancelled).
  - Verify `public/app.js` wiring needs no changes or update cleanly if needed.
- Tests (CORE-9, prove they fail without the fix): Add tests in `src/desktop/mic-sync.test.ts` covering:
  1. Stop arriving while an automatic open (`autoStart`) is awaiting `open()` (late-resolved mic track must be closed -> 0 open tracks).
  2. Stop arriving while `switchMic()` is awaiting `resume()` (must open no new mic and leave 0 new tracks).
  3. Stop arriving while `switchMic()` is awaiting `open(true)` (must close the late-resolved mic track so 0 tracks remain open).
  4. Verify all existing `createPageCapture` tests still pass untouched.

## 3. Verification and commit requirements

1. Prove each of R4.1, R4.2, R4.3 fails its new test before the fix and passes after (CORE-9).
2. Run:
   - `node scripts/test-changes.mjs` (0 owed weakening reasons; every line <= 300 chars)
   - `pnpm exec prettier --check .`
   - `pnpm run check:version`
   - `pnpm run build:desktop`
   - `pnpm test`
   - `node scripts/merge-pr.mjs --check --fast`
   - `docs/verify.md` practice-mode verification (start `PORT=4318 pnpm start`, verify phrases via HTTP/WS or page check, then `kill "$PID"`, never `pkill`).
3. Keep `docs/plans/active/011-core-sweep-fixes.md` unchanged except Decision log if needed; log your run summary and proof in `docs/plans/logs/011-core-sweep-fixes.md`.
4. Stamp the product-code commit message with `Verified: ran, tests, checks`.
5. Push `build/011-core-sweep-fixes` and open a PR against `main`.
