# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-05: **Slice 012 is `done` and merged on `main` (PR #150 at `b4a5fdb` and PR #156 at `f6a3d5e`, 567+ Node tests, 82 macOS Rust tests, 77 Windows Rust tests + `-SelfTest` all green).** All Area B Desktop Rust backend, Windows/macOS injection, `win-helper.ps1`/`injector.ts`, and Desktop UI sweep fixes (`INV-1`, `INV-3` through `INV-7`) plus Slice 011 R3's `openChosenMic` nit received blind Gemini 4 Neon High approval and passed all 3 GitHub CI jobs.
- PR #153 (`lead/neon-only-review`) and PR #154 (`lead/neon-only-docs`) are merged on `main`: code reviews use ONLY fresh blind Gemini 4 Neon High subagents (never Codex Astra).
- Slices 002 through 009, 011, and 012 are `done` on `main`; Slices 000, 001, and 010 are `parked` per REV-6. All 7 invariants (`INV-1` through `INV-7`) are `protected`. Automated loop is ON.

## Open branches
- `origin/build/000-tauri-desktop`, `origin/build/001-core-engine-2`, and `origin/build/010-core-sweep-fixes`: historical parked reference branches superseded by Slices 002 through 012.
- `lead/012-thread` (PR #148): Slice 012 head thread record, merged last.

## Next step
- Open, build, blind-review with a fresh Gemini 4 Neon High subagent (never Codex Astra), merge, and close **Slice 013** (the final automated-loop slice):
  1. Complete `docs/invariants.md` coverage (mapping every invariant cleanly to the full set of protecting test files) and update `REVIEW.md` if needed.
  2. Update `README.md` to match shipped code (`CL-1`: keep every unverified profile key marked unverified, and reflect Windows + macOS desktop support and current controls).
  3. Author the turnkey Office Deployment Guide (`docs/office-setup.md`), including the Windows `SendInput` boundary note from Slice 010's Decision log, UIPI/admin elevation, macOS Accessibility permission, HIPAA BAA setup, and 60-second key verification.
  4. Pin third-party GitHub Actions in `.github/workflows/release.yml` (and check `.github/workflows/ci.yml`) to immutable commit SHAs.
- **Then STOP the automated loop cleanly** under stop condition #2 (`docs/agents/loop.md`): Slices 014 (on-site Eaglesoft check) and 015 (first live patient chart after signed HIPAA BAA) both wait on Stephen. Write the stop summary at the top of `docs/awaiting-decisions.md`, start NO new thread, and merge `lead/013-thread` last.

## Watch out for
- Never use Codex Astra (`gpt-6.2-astra`) for reviews; use ONLY fresh blind Gemini 4 Neon High subagents (`AGENTS.md`, `docs/project-rules.md`). Remember that `.github/`, `README.md`, and `docs/invariants.md` are `leadOnlyPaths` (CORE-3), so author them on `lead/` branches (and check `docs/project-rules.md` for Neon-only review flow).
- Keep `owns` <= 10 non-broad paths and plan <= 12,288 bytes, zero em dashes in Markdown (CORE-17).
