# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-04: **Slice 004 is `done` and merged on `main` (PR #35 at `235a286`, PR #41 at `cba71dc`)** with official Codex Astra approval (`docs/receipts/004-1-5d1066c0.json`, `docs/receipts/004-2-622c10de.json`), Gemini 4 Neon High 0/0 approval on Task 1, and green GitHub Actions run `47361135615` (`checks` in 33s on `ubuntu-latest` + `windows-desktop` in 9m49s on `windows-latest` with `cargo test --locked` and `periokey-windows-nsis` `.exe` built and uploaded).
- `src/version-sync.ts` (`pnpm run check:version`, 25 tests, fast check in `scripts/kit.config.json`) enforces SemVer sync across `package.json`, `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, and `--tag vX.Y.Z`, plus NSIS/updater metadata invariants (minisign key structure, HTTPS endpoint, `currentUser` install mode, relative icons).
- Unplanned roadmap rows are now 005 through 012. Automated overnight loop is ON with a 25-minute T3 Code scheduled monitor (`docs/decisions/003-loop-monitoring.md`).

## Open branches
- `origin/build/000-tauri-desktop` (PR #1 closed) and `origin/build/001-core-engine-2` (PR #17 closed): historical parked reference branches, superseded by merged Slices 001 to 004.
- `lead/004-thread` (PR #33): Slice 004 head thread record, merged last.

## Next step
- Plan, open, build, dual-review (Codex Astra + Gemini 4 Neon High), merge, and close **Slice 005**: Keymap engine upgrades for Eaglesoft and all dental software: modifier combos (`alt+g`, `ctrl+...`, `shift+...`), function keys (`f1` to `f12`), expanded `ten_to_fifteen` styles (`plus_then_digit`, `shift_digit`, `alt_digit`, custom 10 to 15 map), comma-separated multi-executable `program_match` for browser PMS (`chrome.exe, msedge.exe`), per-key `verified` flags in `profiles/*.json`, and software-agnostic focus messages.
- Keep Slice 005 small (1 to 2 tasks) so reviews converge within `maxTaskReviewRounds` (4).

## Watch out for
- `src/keymap.ts`, `src/injector.ts`, `src/win-helper.ps1`, and `profiles/` are in `highRiskPaths` (`risk: high`, deep security review level; also matches `CL-1` in `docs/change-checklist.md` for `profiles/`). Remember `REVIEW.md` and `docs/project-rules.md`: keep unverified keys honestly marked unverified and test against real `profiles/*.json`.
- Always pass unique single-token `Task: 005-1` (etc.), `Branch: origin/<branch>`, and remind reviewers to run `git fetch -q origin && node scripts/receipt.mjs fingerprints origin/<branch>` once cleanly with full untruncated output.
- Verify `docs/weakenings/<branch>.md` and `docs/findings/<branch>.md` (10 to 300 chars per note, matching PR branch filename) before launching reviews.
- Keep Slices 005 through 010 focused and small; stop the loop cleanly once Slice 010 is `done` (Slices 011 and 012 are blocked on Stephen).
