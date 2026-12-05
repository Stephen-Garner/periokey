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
