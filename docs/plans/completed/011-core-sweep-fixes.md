---
id: 11
status: done
depends_on: [2, 3, 4, 5, 6, 7, 8, 9]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/parser.test.ts, src/ai-filter.test.ts, src/chart.test.ts, src/keymap.test.ts, src/injector.test.ts, src/engine.test.ts, src/stt.test.ts, src/desktop/host.test.ts, src/desktop/mic-sync.test.ts, src/page-modules.test.ts, src/server.test.ts]
code: [src/parser.ts, src/ai-filter.ts, src/chart.ts, src/keymap.ts, src/engine.ts, src/focus.ts, src/stt.ts, src/server.ts, src/desktop/mic-sync.ts, public/app.js, profiles/generic.json]
log: docs/plans/logs/011-core-sweep-fixes.md
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7]
risk: high
undo: revert the Slice 011 merge commit
owns: [src/parser.ts, src/ai-filter.ts, src/keymap.ts, src/engine.ts, src/focus.ts, src/stt.ts, src/server.ts, src/desktop/, public/app.js, profiles/generic.json]
proof: Run docs/verify.md in practice mode, pnpm test (including new src/server.test.ts and R4.1-R4.3 regression tests), pnpm run check:version, pnpm run build:desktop, and node scripts/merge-pr.mjs --check with dual blind approval (Codex Astra 011-1 + Gemini 4 Neon High).
matched_plan: yes
---

# 011: Core runtime security and spec-compliance sweep fixes

## Goal

Land all 10 Area A core runtime security and spec-compliance sweep fixes carried forward from `origin/build/010-core-sweep-fixes` plus the final 3 surgical findings (`R4.1`-`R4.3`) so all core runtime invariants (`INV-1` through `INV-7`) are strictly enforced and regression-tested.

## Done when

- [x] All 10 Area A core runtime sweep fixes from `origin/build/010-core-sweep-fixes` (`7265e95`) are carried forward cleanly onto `build/011-core-sweep-fixes` (with zero edits to Slice 010 plan/log/findings/weakenings files or lead-only paths) and every weakening reason is recorded in `docs/weakenings/build-011-core-sweep-fixes.md`.
- [x] `R4.1` (`src/parser.ts`): spoken signed (`"minus"`, `"negative"`) and decimal (`"<num> point <num>"`) tooth numbers (e.g. `"tooth three point five buccal three two three"`, `"tooth minus two buccal three two three"`) emit `out_of_range` and reject whole with 0 AI calls and 0 keys (with both AI off and AI on), proved by parser and Live engine tests.
- [x] `R4.2` (`src/ai-filter.ts`): `needsAiFilter` requires a strong number on the tooth-word rule so ordinary speech with weak homophones (`"My teeth are not too sensitive"`) makes 0 AI calls and types 0 keys, while real tooth edits (`"tooth 16 buccal three two three"`, `"tooth three buccal four three four"`) still route to AI.
- [x] `R4.3` (`src/desktop/mic-sync.ts`, `public/app.js`): `createPageCapture` cancels pending automatic opens and pending `switchMic` operations when Stop arrives (`listening: false`) and closes any track opened late after Stop or capture loss, proved by `src/desktop/mic-sync.test.ts` tests for both Stop timings.
- [x] `docs/verify.md` practice check, `pnpm test`, `pnpm run check:version`, `pnpm run build:desktop`, and `node scripts/merge-pr.mjs --check` pass, and the code PR (`build/011-core-sweep-fixes`) receives parallel blind approval from Codex Astra (`011-1`) and Gemini 4 Neon High.

## Not in this slice

- Area B desktop Rust backend, Windows/macOS injection, `win-helper.ps1`/`injector.ts`, and desktop UI sweep fixes (Slice 012).
- Complete `docs/invariants.md` coverage, updated `README.md`, `docs/office-setup.md`, and `.github/workflows/release.yml` SHA pinning (Slice 013).
- On-site Eaglesoft verification and first live patient chart after HIPAA BAA (Slices 014 and 015, blocked on Stephen).

## Tasks

1. **Carry forward core runtime sweep fixes and close R4.1-R4.3 (`build/011-core-sweep-fixes`)**: Branch `build/011-core-sweep-fixes` from `origin/build/010-core-sweep-fixes`, merge `origin/main`, restore Slice 010 files to `origin/main`, copy/update weakening reasons into `docs/weakenings/build-011-core-sweep-fixes.md`, fix `R4.1`, `R4.2`, and `R4.3` per `docs/plans/logs/011-core-sweep-fixes/head-t1-brief.md` with CORE-9 regression tests, verify `docs/verify.md` + `pnpm test` + `pnpm run build:desktop` + `node scripts/merge-pr.mjs --check --fast`, and stamp the product commit `Verified: ran, tests, checks`.

## Decision log

- Split from parked Slice 010 Task 1 (`origin/build/010-core-sweep-fixes` at `7265e95`) per REV-6 so the 10 already-converged Area A sweep fixes and the final 3 surgical fixes (`R4.1`-`R4.3`) land cleanly on a fresh review budget (`011-1`).
- 2026-12-04 (builder): The carried-forward Slice 010 history is squashed into one commit (`e4e2827`) on `origin/main`, because its 14 commits say `Slice: 010` and fail the incoming-commits check on a Slice 011 branch. The final files match the merge of `origin/build/010-core-sweep-fixes` exactly.
- 2026-12-04 (builder): R4.1 reads `minus`/`negative` + number and `<number> point <number>` after `tooth`/`teeth` as one `out_of_range` token; `minus` or `point` with no number after stays an ordinary word.
- 2026-12-04 (builder): R4.3 reuses the `starts` gate for mic switches, so any listening change cancels a pending switch. A mic switch while stopped opens no mic and closes the kept one, so the next Start opens the newly chosen mic instead of the old one. `public/app.js` needed no change.
- 2026-12-04 (builder, R1): R1.1 lets a sound-alike stand for the number after minus/negative and on either side of point after tooth/teeth ("tooth for point five" rejects too). R1.2 adds `recover` and `deviceChange` to `createPageCapture`; recovery after Stop or capture loss closes the dead mic so the next Start opens a fresh one, while a switch back after Stop does nothing. R1.3 counts "tooth number N" and fillers before N as naming the tooth.
- 2026-12-04 (builder, R2): R2.2 marks the tooth number on the parser token (`tooth: true`) instead of exporting a second check, so the AI filter reads exactly what the parser decided; at most one "number" word may sit between tooth/teeth and the number. R2.1 passes `live` only to `recover`: `switchBack` already opens at most one mic with no fallback or note, and `replace` closes it after Stop, so it was left alone.

## Review

Task 1 (`011-1`, PR #141):
Round 1 (2026-12-04): reviewed a1f2775, changes needed, 3 important (Astra receipt 011-1-586de61e.json, all 11 weakenings allowed, CL-1 ok) and 0 important, 0 nit (Neon High approve, SECURITY: clear).
Round 2 (2026-12-04): reviewed 30c7a2a, changes needed, 2 important (Astra receipt 011-1-6121aa06.json, all 11 weakenings allowed, CL-1 ok) and 0 important, 1 nit (Neon High approve, SECURITY: clear).
Round 3 (2026-12-04): reviewed 6be6cb9, approve, 0 important, 0 nit (Astra receipt 011-1-7a48345e.json, LEVEL: deep, SECURITY: clear, all 11 weakenings allowed, CL-1 ok) and 0 important, 1 nit (Neon High approve, LEVEL: deep, SECURITY: clear).
Review: approved by codex/gpt-6.2-astra on 2026-12-04
