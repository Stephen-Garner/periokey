---
id: 2
status: done
depends_on: []
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/injector.test.ts, src/engine.test.ts]
code: [src/server.ts, src/injector.ts, src/engine.ts]
log: docs/plans/logs/002-engine-runtime.md
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6]
risk: high
undo: revert the slice 002 merge commit on main
owns: [src/engine.ts, src/engine.test.ts, src/server.ts, src/injector.ts, src/injector.test.ts]
proof: run node scripts/merge-pr.mjs --check, node --test src/engine.test.ts src/injector.test.ts, and the practice mode recipe in docs/verify.md
matched_plan: no, also hardened live typing error sanitization and disabled untargeted macOS AppleScript Live typing until Slice 009 native PID-bound delivery lands
---

# 002: Runtime-agnostic core engine and injector hardening

## Goal

Extract PerioKey's runtime-agnostic core engine (`src/engine.ts`) from the Node server (`src/server.ts`) and harden Windows injector hotkey clearing, helper stdout line routing, and dead-helper `watchHotkey` behavior with full unit test coverage on macOS.

## Done when

- [x] `src/engine.ts` owns session state, strict `keyMissing` / `providerInvalid` / `configBlock` refusal, Live focus-loss and mid-phrase Stop guards (including stale `stoppedCount === 0` and late calls after `close()`), Live vs Practice safety (blocking unverified `prev_tooth`, tooth jumps, and `not_set` 10 to 15 in Live mode), zero PHI / live reading emission in Live mode, `noProgramNote`, and `reconfigure`, proven by `src/engine.test.ts`.
- [x] `src/server.ts` delegates charting session state and phrase processing to `createEngine` from `src/engine.ts` while preserving local WebSocket, mic audio, practice mode, and hotkey wiring.
- [x] `src/injector.ts` clears the previous Windows global hotkey when switching to an unsupported key (`hotkeyCommand`), never routes keyboard `"H"` lines to pending command waiters (`routeHelperLine`), and returns `false` without writing to `stdin` when `watchHotkey` is called on a dead helper, proven by unit tests in `src/injector.test.ts` that run on macOS (including a CORE-9 dead-helper `watchHotkey` test that fails if `!dead` is removed).
- [x] `node scripts/merge-pr.mjs --check` passes (with any `src/injector.test.ts` weakening reason recorded in `docs/weakenings/build-002-engine-runtime.md`) and Practice mode works per `docs/verify.md`.

## Not in this slice

- Tauri v2 desktop app shell, Rust backend (`src-tauri/`), desktop windows (`desktop/`, `src/desktop/`), icons, and desktop build config: Slice 003.
- Windows CI verification and NSIS installer hardening: Slice 004.

## Tasks

Reference code for this slice already exists on `origin/build/001-core-engine-2` (commit `312dca0`) and passed 3+ rounds of dual review except for one missing unit test for the dead-helper `watchHotkey` guard. Port only the product and test files (`src/engine.ts`, `src/engine.test.ts`, `src/server.ts`, `src/injector.ts`, `src/injector.test.ts`); do not copy any `docs/` files from Slice 001.

1. Port `src/engine.ts`, `src/engine.test.ts`, `src/server.ts`, `src/injector.ts`, and `src/injector.test.ts` from `origin/build/001-core-engine-2` (`build/002-engine-runtime`), refactor `windowsInjector` in `src/injector.ts` so its helper process is injectable/unit-testable on macOS (for example via an exported `windowsInjectorFromProcess` helper), add a unit test in `src/injector.test.ts` proving `watchHotkey` returns `false`, writes nothing to `stdin`, and ignores late `"H"` lines once the helper process has exited or errored (verified per CORE-9 by temporarily removing `!dead`), record any weakening reason required by `node scripts/test-changes.mjs` in `docs/weakenings/build-002-engine-runtime.md`, run `docs/verify.md` (stopping the server by PID only), and stamp the final commit `Verified: ran, tests, checks`.

## Decision log

- Split cleanly from parked Slice 001 Task 2 (`origin/build/001-core-engine-2`) into a 1-task slice with `depends_on: []` (Slice 001 Task 1 is already merged on `main`) so the engine and injector changes land with full macOS unit-test coverage of the dead-helper `watchHotkey` guard and a clean per-task review budget (`Task: 002-1`).
- 2026-12-04 builder: `windowsInjector` now only spawns PowerShell and hands the process to a new exported `windowsInjectorFromProcess(helper, onDesktop)`, typed by a narrow `HelperProcess` (stdin, stdout, on, kill), so tests drive it with an EventEmitter plus PassThrough fake on macOS.
- 2026-12-04 builder: the helper's `fail()` also sets `hotkeyActive = false`, so a hotkey that was active before the helper died ignores late `"H"` lines too (the plan asks that late `"H"` lines be ignored once the helper exits; the `!dead` guard alone covers only a `watchHotkey` call made after death). Pinned by its own test.
- 2026-12-04 builder: the `src/engine.test.ts` weakening reason is copied word for word from the reviewed Slice 001 reason, since the file is ported unchanged.
- 2026-12-04 builder (fix 1): the page now shows a typing error only when it is an exact count-only Stop or focus-loss note (`typingPauseNote` in `src/engine.ts`); every other error, including Windows `ERR` text, shows the fixed "Paused: typing failed. Check the chart." The Windows console line (`typeReplyLog`) still carries the helper's error text for debugging.
- 2026-12-04 builder (fix 1): `macInjectorFromRunner(run, schedule)` takes the osascript runner and a cancellable timer (`schedule(wake, ms)` returns a cancel function) so tests control every focus check, key, and delay with no real waits. A failed key throws "The macOS typing command failed after N of M keys." (no script); the engine shows its fixed note for it. A focus check that rejects counts as focus loss.
- 2026-12-04 builder (fix 1): `src/focus.ts` was left unchanged (not in this plan's `owns`); the safe-message helper lives in `src/engine.ts`.
- 2026-12-04 builder (fix 1): `scripts/findings.mjs` reads the findings file named after the branch, so answers live in `docs/findings/build-002-engine-runtime-fix1.md`, not `build-002-engine-runtime.md` as the review note said.
- 2026-12-04 builder (fix 2): after each key script, an "OK" reply counts the key before the Stop check, so a Stop that lands while a key is sent reports that key in its count (the review note listed `checkStop()` first; that order would undercount a key that did reach the dental software).
- 2026-12-04 builder (fix 2): the macOS `focusCheck()` still uses its own front-app script; only `type()` moved to the one-script check. A blank window name now refuses to type on macOS, so Live mode with the generic profile (empty `window_match`) and no target window set pauses with "lost focus after 0" instead of typing into any app in front.
- 2026-12-04 builder (fix 2): the "Stop during the focus check before a key" test was removed, since `type()` no longer runs a separate focus check; "Stop while a key is being sent" covers a Stop during the key script. The "focus check fails" focus-loss case was removed for the same reason; a rejected key script is covered by "a failed macOS key reports a count only".
- 2026-12-04 builder (fix 3): per the round 3 review note, macOS Live typing is refused: `createOsInjector("darwin")` returns `null`, and the AppleScript typer (`macInjector`, `macInjectorFromRunner`, `macKeyScript`, `runOsascript` and their types) is removed. `toAppleScript` stays for Slice 009. The engine's refusal note now says to use Practice mode on macOS.
- 2026-12-04 builder (fix 3): the branch-added macOS typer tests and the `THREE`, `fakeMac`, `held`, `untilTrue`, `untilSettled` and `READING` helpers were removed with the code they tested; no pre-branch test changed.

## Review

Round 1 (2026-12-04): reviewed 67363f2, changes needed, 2 important (Astra receipt 002-1-d43437aa.json, LEVEL deep, SECURITY open) and 0 important, 1 nit (Neon High, LEVEL deep, SECURITY clear).
Round 2 (2026-12-04): reviewed 3687a1d, changes needed, 1 important (Astra receipt 002-1-80d62d67.json, LEVEL deep, SECURITY open); Neon High approve (0/0, SECURITY clear).
Round 3 (2026-12-04): reviewed dce875f, changes needed, 1 important (Astra receipt 002-1-341a6ccc.json, LEVEL deep, SECURITY open); Neon High approve (0/0, SECURITY clear).
Round 4 (2026-12-04): reviewed 43fb822 / f3a8e69, approve, 0 findings (Astra receipt 002-1-34ff3477.json + Neon High, LEVEL deep, SECURITY clear). Merged PR #21 at c76028d.
Review: approved by codex/gpt-6.2-astra on 2026-12-04
