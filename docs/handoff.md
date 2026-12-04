# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 005 is `done` and merged on `main` (PR #45 at `6991bc0`, PR #50 at `66d0f61`)** with parallel blind 0/0 approvals from Codex Astra (`docs/receipts/005-1-bdb8e300.json`, `docs/receipts/005-2-c1eb765e.json`) and Gemini 4 Neon High (`LEVEL: deep`, `SECURITY: clear`), plus green `CI/checks` and `CI/windows-desktop` (including Windows `win-helper.ps1 -SelfTest`, 267 Node tests, 35 Rust tests, and NSIS build).
- Keymap engine (`src/keymap.ts`), OS backends (`src/injector.ts`, `src/win-helper.ps1`, `src-tauri/src/keys.rs`), engine (`src/engine.ts`), and desktop Settings (`src/desktop/`, `desktop/settings.html`) now support modifier combos (`alt+g`, `ctrl+...`, `shift+...`), `f1` to `f12`, expanded `ten_to_fifteen` styles (`plus_then_digit`, `shift_digit`, `alt_digit`, `custom`), comma-separated multi-executable `program_match` on both hosts, per-key `verified` flags enforced all-or-nothing in Live mode, strict Settings hidden-field recovery, and software-agnostic messages.
- Unplanned roadmap rows are now 006 through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed) and `origin/build/001-core-engine-2` (PR #17 closed): historical parked reference branches, superseded by merged Slices 001 to 005.
- `lead/005-thread` (PR #43): Slice 005 head thread record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 006**: Eaglesoft and office onboarding wizard: PHI-free foreground window/program and Windows admin-elevation (UIPI) detector, 60-second interactive key tester inside Settings (test digits, 10 to 15 styles, bleeding, undo, skip, `prev_tooth` and mark verified locally), and HIPAA BAA acknowledgement gate before Live mode (`INV-7`).
- Update `docs/invariants.md` row `INV-7` from `not yet` to `protected` once its automated test lands.

## Watch out for
- Keep Slice 006 small and cleanly split (2 tasks: e.g. Task 1 PHI-free Rust foreground program + UIPI admin-elevation detector + HIPAA BAA gate in `config.ts`/`engine.ts` for `INV-7`; Task 2 interactive 60-second key tester + onboarding wizard UI in Settings) so reviews converge within `maxTaskReviewRounds` (4).
- Never return or log raw window titles (PHI, INV-3) from the foreground window/program detector: return only executable file name, elevation status, and boolean title-match status.
- Remember `src/desktop/save-form.ts` preserves non-form fields and checks via `sameChecked` in `src/desktop/host.ts`; ensure the interactive key tester's local `verified` updates integrate cleanly with `saveForm` and `profilesWith`.
- Always pass unique single-token `Task: 006-1` / `006-2`, `Branch: origin/<branch>`, and verify weakening reasons are <= 300 chars before launching reviews.
- Stop the loop cleanly once Slice 010 is `done` (Slices 011 and 012 are blocked on Stephen).
