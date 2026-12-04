# 002: Runtime-agnostic core engine and injector hardening log

## 2026-12-04 builder: task 1, port engine and injector, test dead-helper watchHotkey

Done:
- Ported `src/engine.ts`, `src/engine.test.ts`, `src/server.ts`, `src/injector.ts`, `src/injector.test.ts` from `origin/build/001-core-engine-2` (312dca0). No `docs/` files copied. Only these 5 files differed from `origin/main`.
- `src/injector.ts`: new exported `windowsInjectorFromProcess` and `HelperProcess` type; `windowsInjector` now only spawns PowerShell and calls it. `fail()` also clears `hotkeyActive`.
- `src/injector.test.ts`: 4 new tests with a fake helper (EventEmitter plus PassThrough streams): a live helper watches F9 and writes `H\t120`; `watchHotkey` after `exit` and after `error` returns false, writes nothing, and ignores a late `H` line; a hotkey active before `exit` ignores a late `H` line.
- CORE-9: removing `!dead` from both `watchHotkey` lines failed the 2 dead-helper tests; removing `hotkeyActive = false` from `fail()` failed the active-then-exit test; restoring each passed.
- `docs/weakenings/build-002-engine-runtime.md`: reason lines for `src/engine.test.ts` (fixed waits, same as reviewed in Slice 001) and `src/injector.test.ts` (import lines only).

What the runs showed:
- `node --test src/injector.test.ts`: 18 pass, 0 fail. `node --test src/engine.test.ts`: 38 pass, 0 fail.
- `node scripts/merge-pr.mjs --check --fast`: every check pass, weakenings pass (reviewer rules on both), risk high noted.
- `docs/verify.md` practice recipe on port 4331, driven over the page's WebSocket with the page's Origin header: "three two bleeding" sent 3 2 B, "twelve" sent 1 2, "back" sent ⌫; server log showed no error. Server stopped with `kill <PID>`.

Not done: the full `node scripts/merge-pr.mjs --check` (non-fast, slot-bound test run) was not run by me; the head agent or merge runs it.

Handoff:
- Files: the 5 ported `src/` files, the weakenings file, this plan's Decision log, this note.
- Traps: the WebSocket at `/ws` rejects any client without an allowed Origin header (401), so scripted practice checks must send `origin: http://localhost:<PORT>`.
- Left: dual blind review (`Task: 002-1`).

## 2026-12-04 review: task 1 round 1 (R1.1, R1.2, R1.3)

Round 1 dual blind review of `67363f2` (`Task: 002-1`):
- Codex Astra: `changes needed` (2 important, 0 nit, 0 pre-existing, LEVEL deep, SECURITY open; receipt `docs/receipts/002-1-d43437aa.json`; both `src/engine.test.ts` and `src/injector.test.ts` weakenings allowed).
- Gemini 4 Neon High: `approve` (0 important, 1 nit, 0 pre-existing, LEVEL deep, SECURITY clear; both weakenings allowed).

Fix all findings below on a fresh builder branch (`build/002-engine-runtime-fix1`, starting from this commit), write answer lines for R1.1, R1.2, and R1.3 in `docs/findings/build-002-engine-runtime.md` (`- R1.N <Label>: <outcome>: <note>`, 10 to 300 chars each; check `node scripts/findings.mjs`), update `docs/weakenings/build-002-engine-runtime.md` if `node scripts/test-changes.mjs` flags any new import/helper edit (keep each line under 300 chars), prove each Important fix per CORE-9 (commit it, remove the fix, watch the new test fail, put it back), run `node scripts/merge-pr.mjs --check --fast`, `node --test src/engine.test.ts src/injector.test.ts`, and `docs/verify.md` (stopping the practice server by PID only), and put `Verified: ran, tests, checks` at the very end of the final commit message (in the final trailer paragraph, with no blank line after it):

- **R1.1 [Important, Astra]** `src/engine.ts:133`, a typing error can expose live chart readings: On macOS (or any failing injector), a failed typing command's `error.message` can include the AppleScript or typed keystrokes (live chart readings), and `src/engine.ts` sends `error.message` to every connected page in `state.note`. Fix both:
  1. In `src/engine.ts`, never echo arbitrary `error.message` to the page on typing failure. Preserve only the exact known, safe count-only messages from `typeReplyProblem` (`/^Paused: (?:stopped|the dental software lost focus) after \d+ of \d+ keys\. Check the chart\.$/`, or a small exported safe-message helper); for any other error, send a fixed message (`"Paused: typing failed. Check the chart."`).
  2. In `src/injector.ts`, sanitize `osascript` failures so rejected errors never include the AppleScript command or keystrokes.
  3. Add unit tests in `src/engine.test.ts` (and `src/injector.test.ts` for `macInjector`) putting a synthetic reading in a thrown typing error (including both a raw command error and a message starting with `"Paused:"` that embeds a reading) and asserting that EVERY outgoing message emitted by the engine contains none of the synthetic reading while still preserving safe count-only Stop and focus-loss messages.
- **R1.2 [Important, Astra]** `src/engine.ts:187` and `src/injector.ts:230`, Stop and focus loss cannot cancel a live phrase mid-phrase on macOS: `engine.ts` calls optional `injector.stop?.()`, while `macInjector` has no `stop()` method, sends the entire phrase as one AppleScript at `src/injector.ts:230`, and performs no focus check between keys. Fix:
  1. Refactor `macInjector` in `src/injector.ts` into a testable `macInjectorFromRunner` helper (used by `macInjector()` with real `osascript` and `setTimeout`) that types ONE key per script call, runs a focus check (`focusCheck(windowMatch)`) before EVERY key whenever `windowMatch` is non-empty, checks a monotonic stop sequence (`stopSeq`) before and after each focus check / keystroke / inter-key wait, implements `stop()` (incrementing `stopSeq` and waking any pending inter-key delay immediately) and `close()` (calling `stop()`), and throws `new Error(typeReplyProblem(\`STOPPED ${sent}\`, keys.length)!)` on Stop or `new Error(typeReplyProblem(\`LOST_FOCUS ${sent}\`, keys.length)!)` on focus loss (or focus-check failure) so `stoppedCount(error)` and engine handling match Windows cleanly.
  2. Add unit tests in `src/injector.test.ts` (and an engine test if helpful) proving that a second key cannot be sent after `stop()` (both during a keystroke/focus check and during the inter-key delay) or after focus loss (`mismatch`, `empty`, or rejected focus check) between keys, and that the thrown error reports the exact count of keys already sent.
- **R1.3 [Nit, Neon High]** Commit trailer formatting (`67363f2`): `Verified: ran, tests, checks` sat above a blank line before `Co-Authored-By:`, causing the commit-msg hook to append `Verified: none` in the final trailer paragraph so `parseVerified` saw `none: true`. Ensure the final product commit places `Verified: ran, tests, checks` in the final trailer paragraph (with no blank line after it) and confirm `node -e 'import("./scripts/commit-msg.mjs").then(m => console.log(m.parseVerified(process.argv[1])))' "$(git log -1 --format=%B)"` reports `none: false`.
