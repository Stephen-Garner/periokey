# 011 Core runtime security and spec-compliance sweep fixes: plan log

Progress notes, handoffs, and review records for Slice 011. Keep this file separate from the plan (`docs/plans/active/011-core-sweep-fixes.md`).

- 2026-12-04 (head agent): Opened Slice 011 to carry forward `origin/build/010-core-sweep-fixes` (`7265e95`, already approved 0/0 by Gemini 4 Neon High with all 11 weakenings allowed by Codex Astra) and close the remaining 3 surgical findings (`R4.1`-`R4.3`). Detailed Task 1 brief written to `docs/plans/logs/011-core-sweep-fixes/head-t1-brief.md`.

## 2026-12-04 builder: Task 1 carry forward core runtime sweep fixes and close R4.1-R4.3

- **Carry forward: done.** Branched from `origin/build/010-core-sweep-fixes` (`7265e95`), merged `origin/main`, restored the Slice 010 plan and log to `origin/main`, removed the Slice 010 findings and weakenings files. Then rebuilt the branch as two commits on `origin/main` (Decision log): `e4e2827` (the 10 Area A fixes) and `4447838` (R4.1-R4.3). `git diff --stat origin/main...HEAD` shows no Slice 010 file and no lead-only path.
- **Weakenings: done.** `docs/weakenings/build-011-core-sweep-fixes.md` starts from the 010 file; ai-filter and parser lines name the new R4 tests; the mic-sync line was trimmed from 301 to 298 characters. `node scripts/test-changes.mjs` exits 0 with none owed; every line is at most 300 characters.
- **R4.1: done.** `src/parser.ts` `spokenSignedOrDecimalAt`. Tests: `src/parser.test.ts` "a spoken signed or decimal tooth number rejects the phrase...", `src/ai-filter.test.ts` "...never calls the AI (R4.1)", `src/engine.test.ts` "live: a spoken signed or decimal tooth number... (R4.1, R4.2)" (AI off and on: 0 AI calls, 0 keys; `tooth three buccal four three four` still types 4 3 4 with AI off and goes to the AI with AI on, as does `tooth 16 ...`).
- **R4.2: done.** `src/ai-filter.ts` tooth-word rule needs `hasStrongNumber`; `hasNumber` removed. Tests: `src/ai-filter.test.ts` "talk about teeth with only sound-alike numbers... (R4.2)" and the same engine test.
- **R4.3: done.** `src/desktop/mic-sync.ts` `createPageCapture`: a cancelled open closes its mic when the tab lost capture or listening is off; `switchMic` uses the `starts` gate and checks listening; a switch while stopped closes the kept mic and opens none. Tests: four new `src/desktop/mic-sync.test.ts` tests marked (R4.3), covering Stop during an automatic open, Stop during a switch's resume, Stop during a switch's open, and a switch after Stop.
- **CORE-9:** with `src/parser.ts` and `src/ai-filter.ts` reverted, the parser, ai-filter (2) and engine R4 tests failed; with only `src/ai-filter.ts` reverted, the R4.2 ai-filter test and the engine test failed. All four R4.3 tests failed before the `mic-sync.ts` fix. All pass with the fixes.
- **Checks run:** each plan test file alone (all pass: parser 27, ai-filter 17, chart 14, keymap 33, injector 29, engine 106, stt 42, host 36, mic-sync 37, page-modules 2, server 8); `pnpm test` through the slot: 521 pass, 0 fail; `pnpm run check:version`: in sync; `pnpm run build:desktop`: done; `pnpm exec prettier --check .`: clean; `node scripts/merge-pr.mjs --check --fast`: every check pass (test skipped by `--fast`).
- **docs/verify.md practice: done.** `PORT=4318 pnpm start`, driven over the page socket with the generic profile: "three two bleeding" gave `3 2 B`, "twelve" `1 2`, "back" `⌫`; the two R4.1 phrases and "My teeth are not too sensitive" sent nothing; "tooth three buccal four three four" gave `4 3 4`. No server errors. Stopped by PID.

### Handoff

- Files: `src/parser.ts` (R4.1), `src/ai-filter.ts` (R4.2), `src/desktop/mic-sync.ts` (R4.3), their tests plus `src/engine.test.ts`, `docs/weakenings/build-011-core-sweep-fixes.md`, and the carried-forward Slice 010 Area A files.
- Trap: `node scripts/slice.mjs task done 1` was first recorded with `70d643e`, the pre-rebuild commit (same files as `4447838`); the second call said "already done" and wrote nothing. The head agent may want to note this.
- Behavior change to watch in review: changing the mic in the dropdown while stopped now closes the kept mic, so the next Start opens the chosen one.
- Left: dual blind review (Codex Astra `011-1` and Gemini 4 Neon High).

- 2026-12-04 (head agent): Round 1 dual blind review on PR #141 (`a1f2775`) completed. Gemini 4 Neon High approved (`0/0`, `SECURITY: clear`, all 11 weakenings allowed, `CL-1: ok`). Codex Astra (`docs/receipts/011-1-586de61e.json`, `LEVEL: deep`, all 11 weakenings allowed, `CL-1: ok`) returned 3 surgical important findings (`R1.1` homophones in spoken signed/decimal tooth numbers, `R1.2` Stop cancellation for `deviceChange`/`recoverMic`, `R1.3` ordinary patient talk `"My teeth hurt for three days"` reaching AI). Recorded findings in `docs/plans/logs/011-core-sweep-fixes/head-t1-r1-findings.md` and launching fresh Claude Opus 5.5 (`fastMode: true`) builder for Round 1 fixes.
