# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 003 is `done` and merged on `main` (PR #26 at `a732c73`, PR #29 at `cb4233d`)** after dual blind approval (0/0) from Codex Astra (`docs/receipts/003-1-d3a268f9.json`, `docs/receipts/003-2-48deb173.json`) and Gemini 4 Neon High.
- The Tauri v2 desktop app shell (`src-tauri/`, `src/desktop/`, `desktop/`, `assets/periokey-logo.svg`, `pnpm run build:desktop`) is landed with 31 Rust unit tests and full Node/desktop tests passing, including R4.1 (missing vs blank/damaged `settings.json`), R4.2 (`reload.ts` `createReloadRunner`), macOS Live refusal (`desktopInjectorFor`), and serialized settings recovery/writes (`settings-state.ts`).
- Unplanned roadmap rows are now 004 (Windows CI + NSIS installer hardening) through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed) and `origin/build/001-core-engine-2` (PR #17 closed): historical parked reference branches, now superseded by merged Slices 001, 002, and 003.
- `lead/003-thread` (PR #24): Slice 003 head thread record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 004**: Windows CI verification and NSIS installer hardening (`.github/workflows/ci.yml` with `windows-latest` `cargo test` + Tauri NSIS build, `.github/workflows/release.yml`, version sync check across `package.json`/`Cargo.toml`/`tauri.conf.json`, and clean installer/updater metadata).
- Keep Slice 004 small (1 to 2 tasks) so reviews converge cleanly within `maxTaskReviewRounds` (4).

## Watch out for
- Always pass a unique single-token `Task: 004-1` (etc.), `Branch: origin/<branch>`, and remind reviewers to run `git fetch -q origin && node scripts/receipt.mjs fingerprints origin/<branch>` once cleanly with full untruncated output.
- Verify `docs/weakenings/<branch>.md` and `docs/findings/<branch>.md` (10 to 300 chars per note, matching PR branch filename) before launching reviews.
- Remember `.github/workflows/` changes count as weakenings (`check-settings-changed`) and need a plain reason line in `docs/weakenings/<branch>.md` plus reviewer ruling.
- Keep Slices 004 through 010 focused and small; stop the loop cleanly once Slice 010 is `done` (Slices 011 and 012 are blocked on Stephen).
