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
