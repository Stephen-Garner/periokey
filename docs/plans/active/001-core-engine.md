---
id: 1
status: parked
depends_on: []
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/config.test.ts, src/stt.test.ts, src/ai-filter.test.ts, src/keymap.test.ts, src/injector.test.ts, src/chart.test.ts, src/audio.test.ts]
code: [src/config.ts, src/stt.ts, src/ai-filter.ts, src/parser.ts, src/keymap.ts, src/load-profiles.ts, src/focus.ts, src/injector.ts, src/chart.ts, src/audio.ts, src/server.ts, profiles/eaglesoft.json, profiles/generic.json, public/app.js]
log: docs/plans/logs/001-core-engine.md
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6]
risk: high
undo: revert the slice 001 merge commits on main
owns: [src/engine.ts, src/config.ts, src/stt.ts, src/ai-filter.ts, src/keymap.ts, src/focus.ts, src/chart.ts, src/audio.ts, src/server.ts, README.md]
proof: run node scripts/merge-pr.mjs --check and the practice mode recipe in docs/verify.md
---

# 001: Core engine extraction and strict speech-provider safety

## Goal

Extract PerioKey's runtime-agnostic core engine and shared chart, audio, focus, and profile modules from the Node server, enforce strict speech-provider selection with zero silent fallback, and document `prev_tooth` as unverified until checked in real Eaglesoft.

## Done when

- [x] `src/config.ts` enforces strict provider selection (`pickProvider`, `keyMissing`, `missingKeyNote`) so an explicitly chosen speech provider with a missing key never falls back to another provider, proven by `src/config.test.ts`.
- [x] `src/stt.ts` supports injectable WebSocket connection (`OpenAiConnect`, `headerConnect`, `browserConnect`), safe invalid-key handling (`openSafely`), and runtime-agnostic base64 encoding (`toBase64`), proven by `src/stt.test.ts`.
- [x] `src/parser.ts`, `src/ai-filter.ts`, `src/keymap.ts`, `src/load-profiles.ts`, `profiles/eaglesoft.json`, `profiles/generic.json`, and `public/app.js` support `prev_tooth`, optional `program_match`, runtime-agnostic `profilesFrom`, and Decision 002 clean-phrase routing, with `README.md` documenting `prev_tooth` as unverified and Practice-only (`CL-1`), proven by `src/ai-filter.test.ts` and `src/keymap.test.ts`.
- [x] Shared `src/focus.ts`, `src/chart.ts`, and `src/audio.ts` modules exist with passing unit tests in `src/chart.test.ts`, `src/audio.test.ts`, and `src/injector.test.ts`.
- [ ] `src/engine.ts` owns session state, strict provider/config-block checks, focus and mid-phrase Stop guards, Live vs Practice safety (including blocking unverified `prev_tooth` and tooth jumps in Live mode), and zero PHI emission in Live mode, wired cleanly into `src/server.ts` and proven by `src/engine.test.ts`.
- [ ] `node scripts/merge-pr.mjs --check` passes and Practice mode works per `docs/verify.md`.

## Not in this slice

- Tauri v2 desktop app shell, Rust backend (`src-tauri/`), desktop HTML/CSS/TS windows (`desktop/`, `src/desktop/`), app icons, `eslint.config.mjs` / `tsconfig.json` desktop build config, and `package.json` desktop scripts: all belong to Slice 002.
- Windows CI workflows and NSIS installer hardening: Slice 003.

## Tasks

Reference code for both tasks exists on `origin/build/000-tauri-desktop` and `docs/drafts/readme-prev-tooth.patch` (port cleanly without bringing in any Tauri/desktop files). Keep each task small and record any weakening reason required by `node scripts/test-changes.mjs`.

1. Port shared core modules, strict provider safety, `prev_tooth` profile/chart support, and README unverified note (`build/001-core-engine`): update `src/config.ts`, `src/config.test.ts`, `src/stt.ts`, `src/stt.test.ts`, `src/parser.ts`, `src/ai-filter.ts`, `src/ai-filter.test.ts`, `src/keymap.ts`, `src/keymap.test.ts`, `src/injector.ts`, `profiles/eaglesoft.json`, `profiles/generic.json`, `public/app.js`, and `README.md`; add `src/load-profiles.ts`, `src/focus.ts`, `src/chart.ts`, `src/chart.test.ts`, `src/audio.ts`, and `src/audio.test.ts`; update `src/server.ts` import of `loadProfiles` so the server stays green.
2. Extract runtime-agnostic `src/engine.ts` with comprehensive tests (`src/engine.test.ts`) and wire `src/server.ts` to `createEngine` (`build/001-core-engine-2`), covering strict `keyMissing`, `providerInvalid`, and `configBlock` refusal, Live focus-loss and mid-phrase Stop races (including stale `stoppedCount === 0`), Live vs Practice PHI and unverified-action guards (`prev_tooth`, tooth jumps, `not_set` 10 to 15), `noProgramNote`, `reconfigure`, and `close`.

## Decision log

- Split the parked Slice 000 Tauri work into Slice 001 (runtime-agnostic core engine and shared modules) and Slice 002 (Tauri v2 shell and Rust backend) so each PR stays small and focused (REV-6).
- Separated leaf core modules (Task 1) from stateful engine extraction (Task 2) so reviewers inspect concurrency, Stop, focus-loss, and provider-safety state logic in a small 3-file PR.
- Task 1 (builder): ported the reference files from `origin/build/000-tauri-desktop` as they were (already reviewed in four rounds there), with no desktop files.
- Task 1 (builder): until Task 2's engine lands, `src/server.ts` builds no speech provider when `keyMissing` is true (it logs `missingKeyNote`, which holds no key), and refuses any `prev_tooth` phrase in Live mode, so the profile's new Left key can never be typed into Eaglesoft unchecked.
- Task 1 (builder): `README.md` is head-agent-only per the rule checker, so the `prev_tooth` note from `docs/drafts/readme-prev-tooth.patch` is not applied; the head agent applies it.
- Task 1 (builder): added one `src/injector.test.ts` test for the new `STOPPED` reply and `stoppedCount` in `src/focus.ts`, since the plan names that file as the focus proof.
- Task 1 fix round 1 (builder): an unknown, non-blank `STT_PROVIDER` sets a new `providerInvalid` flag on `Config` (provider stays `null`), rather than overloading `keyMissing`, so the note names the real problem; the note never echoes the setting's value, in case a key was pasted there by mistake.
- Task 1 fix round 1 (builder): when the mic is off, the page note now shows `missingKeyNote(config)` when there is one, so the setting error reaches the page, not only the log.
- Task 1 fix round 1 (builder): `openSafely` returns either the socket or a dead session with its own timer, replacing the shared `DEAD_SESSION`.

## Review

Task 1 Round 1 (2026-12-04): reviewed 5a7efaf, changes needed, 2 important (Astra receipt 1-ec6b033b.json) and 2 important, 2 nit (Neon High).
Task 1 Round 2 (2026-12-04): reviewed 39b27ac, approve, 0 findings (Astra receipt 1-25a575cc.json + Neon High). Merged PR #13.
Task 2 Round 1 (2026-12-04): reviewed 29ecaf3, changes needed, 3 important (Astra, session rollout-2026-12-04T03-43-46) and 2 important, 1 nit (Neon High).
Task 2 Round 2 (2026-12-04): reviewed 0653fda, changes needed, 2 important (Astra receipt 1-079dd24b.json); Neon High approve (0 important, 1 nit).
Task 2 Round 3 (2026-12-04): reviewed e1fff7b, changes needed, 1 important (Astra receipt 1-0399d2b7.json, LEVEL deep, SECURITY clear) and 1 important, 1 nit (Neon High, LEVEL deep, SECURITY clear).
Task 2 Round 4 (2026-12-04): reviewed 312dca0, grace round 5/4 on shared TASK 1: Neon High approve (0 important, 0 nit, SECURITY clear); Astra changes needed (1 important: missing unit test for R3.2 dead-helper guard, receipt 1-44f7f6a5.json).
Parked per REV-6 on 2026-12-04: Task 1 is merged on main via PR #13 and PR #14; Task 2 closed (PR #17, branch `origin/build/001-core-engine-2` kept on GitHub) and split cleanly into Slice 002 with the dead-helper `watchHotkey` test fixed from day 1 and unique per-task `Task: 002-1` IDs.
