# Handoff

Rewritten by the head agent at the end of each thread. Keep it to 30 lines or fewer (the checker enforces this).

## Current state
- 2026-12-05: **Slice 013 is `done` and merged on `main` (PR #161 at `276fa64` for `docs/office-setup.md`, PR #165 at `b1a0b5a` for `docs/invariants.md`, `REVIEW.md`, `docs/architecture.md`, `README.md`, and SHA-pinned `.github/workflows/{release,ci}.yml`).** All 3 GitHub Actions CI jobs (`ubuntu-latest`, `windows-latest`, `macos-latest`), `pnpm test`, and 82 macOS Rust tests passed green.
- **Automated loop STOPPED cleanly** under stop condition #2 (`docs/agents/loop.md`): Slices 002 through 009 and 011 through 013 are `done` on `main` (Slices 000, 001, and 010 are `parked` per REV-6); all 7 invariants (`INV-1` through `INV-7`) are `protected`; scheduled monitor is disabled (`enabled: false`); no new thread was started.

## Open branches
- `origin/build/000-tauri-desktop`, `origin/build/001-core-engine-2`, and `origin/build/010-core-sweep-fixes`: historical parked reference branches superseded by Slices 002 through 013.
- `lead/013-thread` (PR #159): Slice 013 head thread record, merged last.

## Next step
- Waits on Stephen (see open asks on the dashboard and `docs/office-setup.md`):
  1. **Slice 014 (on-site Eaglesoft check):** on an office Windows PC in a **practice patient**, run PerioKey's **Office setup & 60-second key tester** (`docs/office-setup.md`) to confirm Eaglesoft's `program_match` (`.exe`), `ten_to_fifteen`, `after_each_depth`, `bleeding`, `undo`, `skip`, `prev_tooth`, and admin elevation, then update `profiles/eaglesoft.json` and `README.md`.
  2. **Slice 015 (first live patient chart):** sign a HIPAA BAA with Deepgram or OpenAI (with ZDR for OpenAI), check the BAA box in Settings (`INV-7`), and chart the first live patient.
  3. Optional open asks: Windows code signing certificate (`0e3dc874`) and logo choice (`ab1c9042`).

## Watch out for
- Build with `codex/gpt-6.3-astra` (`reasoningEffort: "high"`, `serviceTier: "priority"`). Review blind in a fresh `antigravity/gemini-4-neon` thread (`thought_level: "high"` or `"xhigh"`). Neon coordinates at high effort. Astra is the backup. The head agent never edits code on builder branches. Send every fix to a fresh Astra builder.
- Keep every unverified profile key marked `false` until confirmed on-site (`CL-1`). On the next `README.md` update, fold in the two Slice 013 R1 nits (`"redo that tooth"` / `prev_tooth` needs the optional OpenAI AI filter; the AI filter runs only when OpenAI is the chosen speech service and `AI_FILTER` is not `off`/`false`).
