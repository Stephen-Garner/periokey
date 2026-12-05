---
id: 13
status: done
depends_on: [2, 3, 4, 5, 6, 7, 8, 9, 11, 12]
builder: "claude/claude-opus-5-5"
reviewer: "antigravity/gemini-4-neon"
tests: [src/version-sync.test.ts]
code: [.github/workflows/release.yml, .github/workflows/ci.yml]
log: docs/plans/logs/013-office-guide-and-ci.md
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7]
risk: normal
undo: revert the Slice 013 Task 1 and Task 2 merge commits
owns: [docs/office-setup.md, docs/invariants.md, REVIEW.md, docs/architecture.md, README.md, .github/workflows/release.yml, .github/workflows/ci.yml]
proof: Blind Gemini 4 Neon High approval on Tasks 1 and 2, green node scripts/merge-pr.mjs --check, and green Ubuntu, Windows, and macOS GitHub Actions CI runs after SHA-pinning workflows.
matched_plan: yes
---

# 013: Complete invariants coverage, updated README, turnkey Office Deployment Guide, and release action SHA pinning

## Goal

Ship a turnkey Office Deployment Guide (`docs/office-setup.md`), accurate `README.md`, complete `docs/invariants.md` and `REVIEW.md` coverage, the Windows `SendInput` boundary note in `docs/architecture.md`, and immutable commit-SHA pinning for GitHub Actions workflows so PerioKey is ready for on-site verification and the automated loop can stop cleanly.

## Done when

- [x] Task 1 (`013-1`, `build/013-office-setup`): `docs/office-setup.md` covers Windows NSIS and macOS `.dmg` desktop installation (plus local Node fallback), OS credential store key setup, per-provider HIPAA BAA requirements and `INV-7` lock (stating not legal advice), USB microphone and foot-pedal (`toggle`/`hold`) setup, Windows UIPI/admin elevation and the Windows `SendInput` OS-level focus-race boundary note (from Slice 010's Decision log), macOS Accessibility and Microphone permissions, the 60-second interactive key tester and per-key verification rules (`CL-1`, keeping all unverified keys honestly unverified), multi-software PMS profiles and secret-free/PHI-free custom profile import/export, and office troubleshooting, approved by blind Gemini 4 Neon High review (`013-1`).
- [x] Task 2 (`013-2`, `lead/013-docs-and-ci`): `docs/invariants.md` maps `INV-1` through `INV-7` cleanly (single valid file path per row in `Check` plus a bulleted full protecting-test map covering all Node and Rust test files, zero extra Markdown tables), `REVIEW.md` covers current desktop/Rust/macOS/IPC/profile failure patterns and traps, and `docs/architecture.md` documents the Windows `SendInput` OS-level focus-race boundary and per-key mitigations.
- [x] Task 2 (`013-2`, `lead/013-docs-and-ci`): `README.md` matches shipped code (Windows `.exe` + macOS `.dmg` desktop app and local Node mode, OS credential store, 11 shipped profiles + custom profiles, 60-second key tester, foot-pedal `toggle`/`hold`, 32-tooth Practice drill, per-provider HIPAA BAA gate, and `CL-1` keeping every unverified key marked unverified).
- [x] Task 2 (`013-2`, `lead/013-docs-and-ci`): Every third-party action in `.github/workflows/release.yml` and `.github/workflows/ci.yml` is pinned to its verified immutable commit SHA with a version comment, leaving kit-managed `.github/workflows/ci.yml.off` untouched (CORE-14), verified by green GitHub Actions CI across `ubuntu-latest`, `windows-latest`, and `macos-latest` and blind Gemini 4 Neon High review (`013-2`).
- [x] `node scripts/merge-pr.mjs --check`, `pnpm test`, `pnpm run check:version`, `pnpm run build:desktop`, and `cargo test --locked` (in `src-tauri/`) all pass cleanly.

## Not in this slice

- On-site Patterson Eaglesoft key verification in a practice patient (Slice 014, blocked on Stephen).
- First live patient chart after signing a HIPAA BAA (Slice 015, blocked on Stephen).
- Paid Windows Authenticode or Apple Developer ID signing certificates (open ask for Stephen).

## Tasks

1. **Turnkey Office Deployment Guide (`build/013-office-setup`)**: Author `docs/office-setup.md` as a plain-English, turnkey guide for dental office staff and IT (zero em dashes per CORE-17; accurate against shipped code in `desktop/settings.html`, `src/desktop/`, `src/config.ts`, `src-tauri/src/`, and `profiles/*.json`). Cover: (a) installing the Windows NSIS `.exe` or macOS `.dmg` desktop app (no Windows admin rights needed unless the dental software itself runs elevated) and optional local Node server fallback; (b) adding Deepgram or OpenAI API keys into Windows Credential Manager / macOS Keychain (or `.env`) and noting failed legacy key migration blocks Live until resolved; (c) HIPAA BAA requirements per speech provider (`Deepgram` vs `OpenAI`, including ZDR and the optional AI correction filter, clearly stating not legal advice) and unlocking Live mode only after checking the BAA box (`INV-7`); (d) USB microphone setup and hot-swap behavior plus hotkey and USB HID foot-pedal setup (`F1`-`F24`, `Pause`, `ScrollLock`, `Insert`, media keys, `Ctrl`/`Alt`/`Shift` combos, `toggle` vs `hold` push-to-talk, `capture key / pedal`); (e) Windows UIPI/admin elevation, normal Windows Desktop requirement, and the Windows `SendInput` OS-level focus-race boundary (mitigated by per-key foreground/exam-HWND/program/physical-modifier/Stop checks, per Slice 010's Decision log); (f) macOS Accessibility (`AXIsProcessTrusted`) and Microphone permissions and PID-bound `CGEventPostToPid` behavior (plus noting standalone Node Live mode stays disabled on macOS); (g) running the Office setup & 60-second interactive key tester on a practice patient only (never a real patient), keeping all unverified profile keys honestly marked unverified (`CL-1`, Eaglesoft only has `window_match` and plain digits 1 to 9 checked on-site; the other 9 PMS profiles and `generic` have all 8 flags `false`), and using custom profiles (create/duplicate/delete/import/export with secrets stripped and patient-title refusal); (h) full-mouth 32-tooth Practice drill before Live use; and (i) concise troubleshooting table. Run `node scripts/merge-pr.mjs --check --fast` and stamp commit `Verified: checks`.
2. **Complete `docs/invariants.md` coverage, `REVIEW.md`, `docs/architecture.md`, `README.md`, and SHA-pinned GitHub Actions workflows (`lead/013-docs-and-ci`, lead-only paths)**: Because `docs/invariants.md`, `REVIEW.md`, `docs/architecture.md`, `README.md`, and `.github/` are `leadOnlyPaths` (CORE-3), update them on `lead/013-docs-and-ci`, verify live GitHub Actions CI across Ubuntu, Windows, and macOS plus `node scripts/merge-pr.mjs --check`, and obtain blind Gemini 4 Neon High review (`013-2`).

## Decision log

- Split Slice 013 cleanly into Task 1 (`build/013-office-setup`, non-lead-only `docs/office-setup.md` built by a fresh Claude Opus 5.5 fast-mode builder and blind-reviewed by Gemini 4 Neon High) and Task 2 (`lead/013-docs-and-ci`, lead-only docs and `.github/workflows/` SHA pins verified live on all 3 GitHub Actions CI runners and blind-reviewed by Gemini 4 Neon High).
- Keep a single valid repository file path in each row's `Check` column of `docs/invariants.md` (matching `checkFileExists` in `scripts/check-plans.mjs`) and place the complete per-invariant Node + Rust protecting test file map in a bulleted section below the table (never a second Markdown table, because `checkInvariants` parses every pipe-table line).
- Pin third-party actions in both `.github/workflows/release.yml` and `.github/workflows/ci.yml` to immutable 40-character commit SHAs resolved directly from GitHub (`gh api`) with trailing version comments, so supply-chain pinning is verified live by CI on PR merge as well as protecting release tags.
- Task 1 builder: the guide tells offices to download from the GitHub releases page (the updater endpoint in `src-tauri/tauri.conf.json`), and covers SmartScreen and Gatekeeper first-run steps because builds are not yet code-signed.
- Task 1 builder: describe the Windows per-key checks and the remaining `SendInput` gap plainly, with office habits that shrink it (no clicking away mid-phrase, one patient's exam open), rather than claiming the race is closed.
- Task 1 builder: wrote only claims checked in shipped code; where the exact on-screen place of a message was unclear (update notice, Live block notes), the guide says "PerioKey shows a note" instead of naming a window.

## Review

Task 1 (`013-1`, PR #161):
Round 1 (2026-12-05): reviewed a9155ff, changes needed, 1 important, 3 nit (Neon High, LEVEL: standard, SECURITY: clear).
Round 2 (2026-12-05): reviewed df64c35, approve, 0 important, 0 nit (Neon High, LEVEL: standard, SECURITY: clear, R1.1-R1.4 fixed; merged PR #161 at 276fa64).

Task 2 (`013-2`, PR #165):
Round 1 (2026-12-05): reviewed b1a0b5a, approve, 0 important, 2 nit (Neon High, LEVEL: standard, SECURITY: clear, both .github/workflows/{ci,release}.yml weakenings allowed, all 3 GitHub CI jobs green; merged at b1a0b5a).
Review: approved by antigravity/gemini-4-neon on 2026-12-05
