# 010: Plan Log

## 2026-12-04: Dual Blind Security and Spec-Compliance Sweep Results (at `e280bd8`)

Ran 4 parallel read-only sweep reviewers across all 5 Hard Rules (`docs/spec.md` section 5) and all 7 invariants (`docs/invariants.md`, `INV-1` through `INV-7`):

- **Area A (Core runtime, profiles, web page) - Codex Astra**: 13 Important, 0 Nit.
  1. Partial phrases reach Live typing in `src/parser.ts:237` (`extractRuns` drops invalid depth/correction next to 3+ run).
  2. Invalid numbers (`3.5`, `-2`) become valid keys and `constructor` matches `Object.prototype.constructor` (`src/parser.ts:150, 164`).
  3. Ordinary speech ("see you in six months", "twenty") goes to optional AI filter (`src/ai-filter.ts:58`).
  4. Helper errors can put arbitrary text in console (`src/focus.ts:46`, `src/injector.test.ts:223`).
  5. Raw `window_match` reaches every connected page in status/focus messages (`src/engine.ts:249`, `src/focus.ts:36`).
  6. Unverified `window_match`/`program_match` and `profiles/generic.json` pre-checked flags can unlock Live typing prematurely (`src/engine.ts:275`, `src/keymap.ts:393`, `profiles/generic.json`).
  7. Focus loss right after a phrase passing pre-type focus check leaves Live listening until a second poll (`src/engine.ts:470, 542`).
  8. Multiple local browser tabs share one mic session without capture owner or disconnect pause (`src/server.ts:84`, `public/app.js:416`).
  9. Failed OpenAI transcription silently advances to next pending phrase (`src/stt.ts:331`).
  10. AI filter leaves combined input size and navigation/bleeding action counts unchecked (`src/ai-filter.ts:122, 157`).
  11. Practice `tooth_edit` accepts up to 6 depths for a 3-site side, overflowing buccal into lingual (`src/ai-filter.ts:32`, `src/chart.ts:92`).
  12. Browser WebSocket reconnect hides HTTP 401/403 status and reports only internet problem (`src/stt.ts:145`).
  13. No test protects `src/server.ts` localhost binding, `/ws` Origin allowlist, or `.env`/path-traversal blocking (`src/server.ts:74`).

- **Area A (Core runtime, profiles, web page) - Gemini 4 Neon High**: 6 Important, 3 Nit.
  1. Prototype-property lookup (`constructor`) in `src/parser.ts:150-156` + `encodeDepth`/`encodeActions` integer/fail-closed guard in `src/keymap.ts:293-322`.
  2. Partial-phrase emission in `extractRuns` (`src/parser.ts:199-241`).
  3. Whitespace-only `window_match` bypasses INV-4 (`src/engine.ts:206-210`, `src/keymap.ts:224-225`).
  4. Unbounded AI action counts (`skip`, `prev_tooth`, `bleeding`, total) and consecutive `bleeding` (`src/ai-filter.ts:111-131`).
  5. Missing `src/server.ts` security-boundary tests and missing `WebSocket.OPEN` / `client.on("error")` guards (`src/server.ts:35-106`).
  6. Blind/incomplete invariant tests in `src/engine.test.ts` (stale Deepgram `globalThis.WebSocket` mock, missing Deepgram INV-7 test, missing `console.*` PHI spy, missing rejected/AI phrase in Live zero-PHI test).
  7. Nit: stale `Repeat` status masking `Paused` note after `stopListening` (`src/engine.ts:255-266`).
  8. Nit: missing `if (closing) return;` in `deepgramProvider` and `openAiProvider` open/message handlers (`src/stt.ts`).
  9. Nit: duplicate `renderLog()` call on clear (`public/app.js:481-487`).

- **Area B (Desktop, Rust, Injection, CI) - Codex Astra**: 15 Important, 1 Nit.
  1. Stop does not interrupt standalone Windows Node helper (`src/win-helper.ps1:230`, `src/injector.ts:228`).
  2. Background MDI exam child can authorize typing into foreground ledger; no held-modifier check (`src/win-helper.ps1:47, 137`).
  3. Mid-phrase chart switch between two matching windows in same process (macOS) or same outer window (Windows) (`src-tauri/src/keys.rs:318, 1205`).
  4. Windows `SendInput` OS-level TOCTOU (architectural note logged in Decision log; tighten per-key checks and document transparently).
  5. Windows helper lacks whole-phrase key validation (`src/injector.ts:45`, `src/win-helper.ps1:85`).
  6. Settings window can invoke unrestricted `send_keys` and `stop_typing` (`src-tauri/src/lib.rs:20, 328`).
  7. Test typing (`test_send_keys`) and Live typing (`send_keys`) can overlap; Cancel cannot interrupt native test typing (`src-tauri/src/keys.rs:295, 1253`, `src/desktop/onboarding.ts:595`).
  8. PowerShell helper returns raw `.NET` exception text to console (`src/win-helper.ps1:235`, `src/focus.ts:46`).
  9. Nested API key inside `profileEdits` survives settings load/save (`src-tauri/src/secrets.rs:35`, `src/desktop/host.ts:377`).
  10. Failed legacy key migration silently leaves plaintext key on disk without blocking Live (`src-tauri/src/lib.rs:115, 490`).
  11. Full patient window title can travel in exported custom profile (`desktop/settings.html:152`, `src/desktop/custom-profiles.ts:143`).
  12. Verification can carry over to a different dental program on Generic or edited custom profile (`src/desktop/host.ts:229`, `src/desktop/pill.ts:86`).
  13. Removing saved BAA acknowledgement does not immediately stop active speech while credential read is pending (`src/desktop/pill.ts:288, 307`).
  14. Ordinary conversation reaches optional AI filter (same as Area A #3).
  15. Failed macOS `CGEvent` allocation (`then_some(Self(ptr))`) calls `CFRelease(NULL)` and crashes mid-phrase (`src-tauri/src/keys.rs:1053`).
  16. Nit: `.github/workflows/release.yml` uses movable action tags (pin to commit SHAs in Task 3).

- **Area B (Desktop, Rust, Injection, CI) - Gemini 4 Neon High**: 6 Important, 5 Nit.
  1. Whitespace-only `window_match` bypasses INV-4 (`src/engine.ts:206-210`, `src/win-helper.ps1:47-53`).
  2. `toSendKeys` and `win-helper.ps1` INV-1 validation gap + stdin framing injection + missing tests for all 10 SendKeys special chars (`src/injector.ts:45-54, 106-119`, `src/win-helper.ps1:85-94`).
  3. `win-helper.ps1` MDI child window match (`src/win-helper.ps1:47-53`).
  4. Missing Tauri IPC `window.label()` scoping on `send_keys`, `stop_typing`, `focus_check`, `save_settings`, `set_hotkey`, `load_settings`, `api_key_status` (`src-tauri/src/lib.rs`).
  5. Standalone Windows injector missing mid-phrase Stop and held-modifier checks (`src/injector.ts:228-261`, `src/win-helper.ps1:218-237`).
  6. Windows `win::virtual_key` accepts ASCII control chars and `win::tests` has zero INV-1 key validation tests (`src-tauri/src/keys.rs:226-266, 400-440`).
  7. Nit: macOS per-key check compares PID only, not `AXFocusedWindow` (`src-tauri/src/keys.rs:1205, 1270`).
  8. Nit: Stop-vs-focus ordering race before `stopped()` check (`src-tauri/src/keys.rs:309, 1267`).
  9. Nit: `profileEdits` not recursively stripped/sanitized for keys (`src/desktop/host.ts:367`, `src-tauri/src/secrets.rs:35`).
  10. Nit: unclamped `delay_ms` in Rust + unnecessary sleep after final key (`src-tauri/src/keys.rs:275, 1233`).
  11. Nit: raw `.NET` exception text logged to console (`src/win-helper.ps1:235`, `src/injector.ts:237`).

Triage split into Task 1 (`head-t1-sweep-findings.md`), Task 2 (`head-t2-sweep-findings.md`), and Task 3 (`lead/010-office-guide`).

## 2026-12-04 builder: Task 1 core runtime sweep remediation

Branch `build/010-core-sweep-fixes`, code commit `fc34e43`. Every item from `head-t1-sweep-findings.md`:

1. Done. Prototype words (`constructor`, `toString`, `__proto__`) are unknown words; `-2`, `+2`, `3.5`, `.5` are rejected before punctuation is stripped; `encodeDepth` needs a whole number 1 to 15; `encodeActions` refuses unknown action types. Tests: `src/parser.test.ts` (2 new), `src/keymap.test.ts` ("encodeActions refuses non-integer...").
2. Done. A chatter depth run is rejected whole beside an out-of-range or signed/decimal number, any 0, back/skip/pause/stop, double bleeding, or a correction word. Clean chatter runs still type. Tests: `src/parser.test.ts` (2 new).
3. Done. `validateProfile` refuses whitespace-only and control-character `window_match`; `targetWindow()` trims both sources. Tests: `src/keymap.test.ts`, `src/engine.test.ts` ("INV-4 live: a whitespace-only window match...").
4. Done. `needsAiFilter` narrowed (zero AI calls for ordinary talk, clean runs, plain rejects); 2000-char input cap before `fetch`; per-type caps (back 12, depth 48, skip 12, prev_tooth 6, bleeding 48), total 64, no double bleeding; `set_tooth` 1 to 3 depths in the reply check and the Practice chart. Tests: `src/ai-filter.test.ts` (3 new), `src/chart.test.ts` (1 new).
5. Done. Helper errors pass only fixed known texts; focus notes name only the profile label; state sends `targetSet` instead of the window match (`public/app.js` shows the profile label); Repeat cleared on Stop and Start. Tests: `src/injector.test.ts` ("private text in a helper error..."), `src/engine.test.ts` ("INV-3 live: a patient title...", "Stop clears a stale Repeat...").
6. Done. `targetSeen = true` after the pre-type focus match. Test: `src/engine.test.ts` ("INV-4 live: once a phrase passes its focus check...").
7. Done. `profiles/generic.json` all 8 flags false; Live needs `window_match` and `program_match` verified; non-Eaglesoft depths need `after_each_depth` verified. Tests: `src/keymap.test.ts`, `src/engine.test.ts` ("INV-6 live: ..." x2), `src/desktop/host.test.ts` (fixture moved to a checked office copy).
8. Done. A failed OpenAI transcription stops the session with `TRANSCRIPTION_FAILED_MESSAGE` and later phrases never come out; `closing` guards on open and message in both providers; reconnect note names the internet connection and the API key. Tests: `src/stt.test.ts` (4 new, including the browser opaque-refusal test), `src/engine.test.ts` ("INV-1 live: a failed transcription...").
9. Done. `createLocalServer` factory; sends only to OPEN sockets; `error` handler; single capture-owner tab; owner close stops listening with `CAPTURE_LOST_NOTE`; page sends audio and starts the mic only as owner; duplicate `renderLog()` removed. Test: new `src/server.test.ts` (6 tests: loopback, Origin allowlist, static allowlist, multi-tab ownership, broken socket, zero PHI/keys logged in Live).
10. Done. Deepgram no-key test spies on `deepgramConnect`; Deepgram INV-7 connection counts (0, 0, 1); console spy Live test with rejected, AI-filtered, typed, and focus-lost phrases. Tests: `src/engine.test.ts`.

Proof:
- CORE-9: reverting each product file (or each single engine/speech/server fix) to its old form makes its tests fail; reverting `src/engine.ts` changes one at a time failed 5 of 5 targeted tests, `src/stt.ts` 3 of 3, `src/server.ts` capture check 1 of 1.
- `pnpm test` through the test slot: 487 tests, 487 pass, 0 fail.
- `pnpm exec tsc --noEmit`, Prettier, oxlint, eslint, switch-offs, ratchets: clean. `pnpm run build:desktop`: built. `pnpm run check:version`: in sync.
- `docs/verify.md` practice recipe on port 4318: Keys sent `3 2 B`, `1 2`, `⌫`; "buccal three two three sixteen" buzzed Repeat; `/.env` 404; state carried no `targetWindow`; terminal showed no error. Server stopped by PID.

Handoff:
- Files: `src/parser.ts`, `src/keymap.ts`, `profiles/generic.json`, `src/ai-filter.ts`, `src/chart.ts`, `src/focus.ts`, `src/engine.ts`, `src/stt.ts`, `src/server.ts`, `public/app.js`; tests `src/*.test.ts` listed above, new `src/server.test.ts`, `src/desktop/host.test.ts`; `docs/weakenings/build-010-core-sweep-fixes.md` (one reason line per changed test file).
- Traps: Generic now cannot run Live until an office marks it verified; Eaglesoft still cannot run Live until `program_match` is checked on-site (Slice 011), as the plan's Decision log requires. The desktop pill (Task 2 area) never read `targetWindow`, so nothing there changed.
- Proposed for the head agent: `docs/architecture.md` Server row could mention `createLocalServer` and capture ownership; `docs/invariants.md` can list `src/server.test.ts` under INV-3 and INV-4.
- Left: nothing in Task 1 scope. Not run: `cargo` checks (no Rust changed) and `pnpm audit` (no dependency changed).

## 2026-12-04 builder: Task 1 Round 1 review fixes

Branch `build/010-core-sweep-fixes` (merged `origin/main` for receipt `010-1-4bc24d8b.json`). Every R1 finding is done; answers in `docs/findings/build-010-core-sweep-fixes.md`. Each fix was undone once and its test failed (CORE-9).

- R1.1 done: Live refuses a `TARGET_WINDOW` that differs from the checked profile window name. Test: `src/engine.test.ts` "INV-6 live: a TARGET_WINDOW override that differs from the checked window name blocks Start".
- R1.2 done: a refused depth keeps the phrase from the AI. Tests: `src/ai-filter.test.ts` "a phrase holding a depth the fixed rules refused never calls the AI..."; `src/engine.test.ts` "live: a phrase with a refused depth never reaches the AI...".
- R1.3 done: "Three two three, no, four" is refused whole and goes to the AI when on. Tests: `src/parser.test.ts` reject list; `src/ai-filter.test.ts` routing list; `src/engine.test.ts` "live: a spoken 'no' correction after a depth run...".
- R1.4 done: server owner set before Start, non-owner `micBlocked` ignored, page closes its mic on `captureOwner: false`. Tests: `src/server.test.ts` "the very first listening state other tabs get..." and "a mic error from a tab that does not hold capture..."; `src/desktop/mic-sync.test.ts` "page: close shuts the open mic...". The `public/app.js` wiring itself has no browser test.
- R1.5 done: "I need to change my appointment" makes no AI call. Test: `src/ai-filter.test.ts` "ordinary conversation..." list.
- R1.6 done: failure reported at once, collector latched, provider closes its socket. Tests: `src/stt.test.ts` "OpenAI: a failed item is reported at once..." and "OpenAI: on a failed transcription the provider closes its own socket..."; `src/engine.test.ts` "INV-1 live: a failed transcription pauses Live at once...".
- R1.7 done: the test emits a real `error` on the server-side socket. Test: `src/server.test.ts` "a socket error or a closed tab never crashes the server".
- R1.8 done: leading `bleeding` in chatter rejects. Test: `src/parser.test.ts` bleeding test.

Run: `docs/verify.md` practice section on port 4321 (driven over the page's WebSocket): "three two bleeding" gave 3 2 B, "twelve" 1 2, "back" ⌫; "buccal bleeding three two three" and "Three two three, no, four" were refused; no errors.

Handoff: files changed: `src/engine.ts` (override check), `src/ai-filter.ts` (routing), `src/parser.ts` (no-correction, leading bleeding), `src/server.ts` (owner, micBlocked, `sockets`), `src/desktop/mic-sync.ts` (`close()`), `public/app.js` (mic close, micBlocked guard), `src/stt.ts` (failure latch, socket close), their tests, and the weakenings and findings files. Left: review. Traps: two engine tests and the server Live log test now set the profile window name to the patient-style title, since Live trusts only a matching override. `node scripts/findings.mjs` says no answer is owed because the R1 receipt came in through `main`, not this branch.

## 2026-12-04 builder: Task 1 Round 2 review fixes

Branch `build/010-core-sweep-fixes` (merged `origin/main` for the R2 receipt). Every R2 finding is done; answers in `docs/findings/build-010-core-sweep-fixes.md`. Each fix was undone once and its test failed (CORE-9): R2.1 "oh" check (ai-filter 1 fail, engine 1 fail), R2.1 tooth range (ai-filter 1, engine 1), R2.2 strong sides (ai-filter 2, engine 1), R2.3 check after resume (mic-sync 1), R2.3 check after open (mic-sync 1).

- R2.1 done: a weak "oh" right after a depth is a refused zero; the "tooth" exception needs a whole number 1 to 32. Tests: `src/ai-filter.test.ts` "a phrase holding a depth the fixed rules refused never calls the AI..."; `src/engine.test.ts` "live: a trailing 'oh', a bad tooth number, or talk around 'not' never reaches the AI...".
- R2.2 done: "no"/"not" routes only with a strong number or tooth word on both sides. Tests: `src/ai-filter.test.ts` "sound-alikes around no or not in ordinary talk never call the AI..."; the same engine test; "Three two three, no, four" engine test unchanged and passing.
- R2.3 done: `createStartGate` and `startThenSend` in `src/desktop/mic-sync.ts`, used by `toggle()` and `pressHotkey()` in `public/app.js`; the state handler cancels on `captureOwner === false` or a listening change. Tests: three `page:` tests in `src/desktop/mic-sync.test.ts` (lost capture during resume; lost capture while the mic opens; untouched Start). The `public/app.js` wiring itself has no browser test.

Run: `docs/verify.md` page on port 4321 (headless browser): page loaded with no errors, Start listening turned to Stop listening and back through the new Start path. No real microphone was opened (no speech key set), so the mic-open path was checked only by unit tests. Server stopped by PID.

Checks: single files `src/ai-filter.test.ts` 15 pass, `src/engine.test.ts` 103 pass, `src/parser.test.ts` 25 pass, `src/server.test.ts` 8 pass, `src/desktop/mic-sync.test.ts` 25 pass, `src/page-modules.test.ts` 2 pass; `node scripts/merge-pr.mjs --check --fast` result in the builder report.

Decisions:
- R2.1/R2.2: the stricter "strong number or tooth word on both sides" rule for "no"/"not" lives only in the AI router (`clearNegation` in `src/ai-filter.ts`); the parser's `negatedDepths` stays as broad as before, so fixed rules still refuse "three two three no for" instead of typing part of it. "tooth 33" stays tooth 3 plus depth 3, because the parser splits glued digits before the router sees them.
- R2.3: a pending Start cancelled because listening changed while this tab still holds capture keeps its mic, as after a plain Stop (the page never closes its mic on Stop); it is closed only when capture moved to another tab. A new Start does not cancel an older one, so a double click cannot close the mic the second click relies on.

Handoff: files changed: `src/ai-filter.ts` (routing), `src/desktop/mic-sync.ts` (start gate), `public/app.js` (Start wiring, cancel in state handler; `startMic` split into `resumeAudio` and `openChosenMic`), their tests, plus findings, weakenings, and Decision log. Left: review. Traps: `scripts/check-plans.mjs` blocks plan files on a branch not named `build/...` or `lead/...`, so a temporary branch name cannot commit after merging `main`.

## 2026-12-04 builder: Task 1 Round 3 review fixes

Branch `build/010-core-sweep-fixes` (merged `origin/main` for the R3 receipt; built on a local `build/010-core-sweep-fixes-r3` because the main branch name is checked out in another worktree). Every R3 finding is done; answers in `docs/findings/build-010-core-sweep-fixes.md`. Each fix was undone once and its tests failed (CORE-9): R3.1 whole tooth read (parser 1 fail, ai-filter 2, engine 1), R3.2 strong-number side (ai-filter 1, engine 1), R3.3 ownership gate on automatic start and mic change (mic-sync 3).

- R3.1 done: `tokenize` in `src/parser.ts` reads the whole number after "tooth"/"teeth" (digits, "thirty-three", "thirty three", "forty", teens) before glued-digit or tens splitting; a whole 1 to 32 is one strong number token, anything else is `out_of_range`. `src/ai-filter.ts` now uses that token directly (the old `toothNumber` lookup is gone). Tests: `src/parser.test.ts` "a tooth number is read whole..."; `src/ai-filter.test.ts` refused-depth and routing lists; `src/engine.test.ts` "live: a tooth number above 32 never reaches the AI and types nothing, with the AI on or off".
- R3.2 done: `clearNegation` needs a strong number on one side and a strong number, surface word (buccal, lingual, ...), or edit word on the other; bare "tooth"/"teeth" never counts. Tests: `src/ai-filter.test.ts` "sound-alikes around no or not..."; `src/engine.test.ts` "live: talk about teeth around 'not' never reaches the AI...".
- R3.3 done: `createPageCapture` in `src/desktop/mic-sync.ts` (`onState`, `start`, `switchMic`) wraps `createStartGate` and `startThenSend`; `public/app.js` calls `capture.onState` from the state handler, `capture.switchMic` from the mic selector, and `capture.start` from Start and the hotkey (old `startMic` removed). Tests: `src/desktop/mic-sync.test.ts` "page state:", "page mic change:", and "page Start:" tests; `src/page-modules.test.ts` checks the page module exports it. The `public/app.js` wiring itself still has no browser test.

Run: `docs/verify.md` practice section on port 4324 (driven over the page's WebSocket): "three two bleeding" gave 3 2 B, "back" gave ⌫, "twelve" showed the Eaglesoft 10-15 note (default profile, not Generic); "tooth 33 buccal three two three", "tooth thirty-three buccal three two three", and "My front teeth do not touch my back teeth" typed nothing. Server stopped by PID.

Decisions:
- R3.1: a valid tooth number above 15 ("tooth 16 buccal three two three") is now refused with the AI off, the same as "tooth sixteen" already was; before, "tooth 16" split into 1 and 6 and typed 3 2 3 at the current spot, which charts the wrong tooth. With the AI on it still goes to the AI. "tooth 5 buccal three two three" still types 3 2 3 as before.
- R3.1: away from "tooth"/"teeth", "33" and "thirty three" still split into depths, as before.
- R3.3: a listening change cancels only Starts; losing capture cancels Starts and mic changes, and closes the mic. A mic change while this tab still holds capture keeps going after a Stop, as before.

Handoff: files changed: `src/parser.ts` (whole tooth number, `MAX_TOOTH` export), `src/ai-filter.ts` (tooth exception, `clearNegation`), `src/desktop/mic-sync.ts` (`createPageCapture`), `public/app.js` (wiring), their tests, `src/page-modules.test.ts`, findings, and weakenings. Left: review. Traps: `scripts/commit-msg.mjs` needs `Fixes:` in the last paragraph, so put `Co-Authored-By` above it.
