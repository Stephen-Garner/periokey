# Invariants

Rules that must always be true in this product, such as "a user only sees their own data". Only the head agent edits this file. Stephen adds rows as the product grows. How the file is used: `docs/agents/loop.md`.

Format: kit invariants table, version 1

- **Id:** INV-1, INV-2, and so on. Never reuse or renumber one. A slice plan lists the ids it touches.
- **Check:** the path of the test or script that fails when the rule breaks, or "none yet".
- **State:** `protected` (the check exists and the checker finds its file) or `not yet` (an open gap; the dashboard lists it).

| Id | Rule | Area | Check | State |
|---|---|---|---|---|
| INV-1 | All-or-nothing phrase safety: a rejected or partial phrase types zero keys | src/parser.ts, src/keymap.ts | src/parser.test.ts | protected |
| INV-2 | Fixed-rule parser for clean charting; optional AI output locked strictly to validated chart actions, never free text | src/parser.ts, src/ai-filter.ts | src/ai-filter.test.ts | protected |
| INV-3 | Zero PHI persisted or logged: no audio, transcripts, or patient window titles written to disk or console | src/injector.ts, src/stt.ts, src/server.ts | src/injector.test.ts | protected |
| INV-4 | Type only into the matched dental software window and program; stop immediately on focus loss or Stop | src/injector.ts, src/keymap.ts | src/injector.test.ts | protected |
| INV-5 | API keys never stored in plain-text settings or git; explicit speech service never falls back to an unchosen provider | src/config.ts | src/config.test.ts | protected |
| INV-6 | Unverified dental software keys stay marked unverified and cannot run silently in Live mode | profiles/, src/keymap.ts | src/keymap.test.ts | protected |
| INV-7 | Live mode requires explicit HIPAA BAA acknowledgement before sending real patient audio | src/desktop/, src/config.ts | src/engine.test.ts | protected |
