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
