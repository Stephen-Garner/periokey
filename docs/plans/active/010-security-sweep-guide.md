---
id: 10
status: in_progress
depends_on: [2, 3, 4, 5, 6, 7, 8, 9]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/parser.test.ts, src/ai-filter.test.ts, src/keymap.test.ts, src/config.test.ts, src/injector.test.ts, src/engine.test.ts, src/stt.test.ts]
code: [src/parser.ts, src/ai-filter.ts, src/keymap.ts, src/config.ts, src/injector.ts, src/engine.ts, src/stt.ts, src/server.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs, src-tauri/src/secrets.rs]
log: docs/plans/logs/010-security-sweep-guide.md
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7]
risk: high
undo: revert the Slice 010 code and documentation merge commits
owns: [README.md, docs/office-setup.md, docs/invariants.md, src/desktop/, src-tauri/src/, src/engine.ts, src/injector.ts, src/stt.ts, src/server.ts, src/config.ts]
proof: Dual blind sweep (Codex Astra + Gemini 4 Neon High) across all 5 Hard Rules and INV-1 through INV-7 with all confirmed findings fixed and dual-reviewed, cargo test --locked and cargo fmt --check in src-tauri/, pnpm test, pnpm run check:version, pnpm run build:desktop, pnpm audit, node scripts/merge-pr.mjs --check, and accurate README.md + docs/office-setup.md
---

# 010: Full security and spec-compliance dual sweep, complete invariants coverage, and turnkey Office Deployment Guide

## Goal

Audit the entire PerioKey codebase against all 5 Hard Rules and all product invariants using parallel blind Codex Astra and Gemini 4 Neon High sweeps, remediate every confirmed security, spec, or invariant-test gap, and ship an accurate, turnkey Office Deployment Guide (`README.md` and `docs/office-setup.md`).

## Done when

- [ ] Parallel blind security and spec-compliance sweeps by both Codex Astra and Gemini 4 Neon High cover all 5 Hard Rules (`docs/spec.md` section 5) and `INV-1` through `INV-7` across both the core Node/web runtime (`src/`, `profiles/`, `public/`) and the Tauri desktop/Windows+macOS injection/secrets/CI stack (`src-tauri/src/`, `src/desktop/`, `desktop/`, `src/injector.ts`, `src/win-helper.ps1`, `.github/workflows/`), with findings logged in `docs/plans/logs/010-security-sweep-guide.md`.
- [ ] Every confirmed Important security, spec-compliance, or invariant-test coverage finding from the dual sweep is fixed on `build/010-security-sweep-fixes` by a fresh Claude Opus 5.5 (`fastMode: true`) builder, backed by regression tests that fail without the fix (CORE-9), and approved by parallel blind review (Codex Astra official receipt + Gemini 4 Neon High).
- [ ] `docs/invariants.md` accurately maps every product invariant (`INV-1` through `INV-7`, plus any new invariant added from the sweep) to existing enforcing test files with state `protected`, and `pnpm test`, `cargo fmt --check`, `cargo test --locked`, `pnpm run check:version`, `pnpm run build:desktop`, `pnpm audit`, and `node scripts/merge-pr.mjs --check` all pass cleanly.
- [ ] `README.md` is updated to match shipped behavior (Tauri v2 desktop app on Windows and macOS, optional chart-locked AI correction filter, 1 to 48 depths, bounded reconnects, 11 shipped profiles with unverified flags intact per `CL-1`, macOS desktop Live mode vs disabled standalone Node Live mode).
- [ ] `docs/office-setup.md` provides a turnkey, plain-English Office Deployment Guide (Windows `.exe` and macOS `.dmg` installation + Node fallback, HIPAA BAA and OpenAI ZDR checklist, OS credential store API key setup, 60-second Eaglesoft and multi-PMS onboarding including Windows UIPI elevation and macOS Accessibility, Foreground Detector and Key Tester, Custom Profiles, mic and foot-pedal setup, 32-tooth Practice drill, Live charting workflow, and troubleshooting), reviewed by Codex Astra (`Task: 010-2`).

## Not in this slice

- On-site verification of Eaglesoft keys in a live dental office practice patient (Slice 011, blocked on Stephen).
- First live patient chart after signing a HIPAA BAA (Slice 012, blocked on Stephen).
- Paid Windows Authenticode or Apple Developer ID signing certificates (open ask for Stephen).

## Tasks

1. **Dual blind security and spec-compliance sweep (Codex Astra + Gemini 4 Neon High) and code/test remediation (`build/010-security-sweep-fixes`)**:
   - Run 4 parallel blind read-only sweep reviewers (Codex Astra + Gemini 4 Neon High on Area A: `src/`, `profiles/`, `public/`; Codex Astra + Gemini 4 Neon High on Area B: `src-tauri/src/`, `src/desktop/`, `desktop/`, `src/injector.ts`, `src/win-helper.ps1`, `.github/workflows/`) checking all 5 Hard Rules, `INV-1` through `INV-7`, zero PHI leakage, OS credential isolation, injection/focus safety, and invariant test strength (tests that cannot fail / blind guards per REV-8).
   - Consolidate and verify all sweep findings in `docs/plans/logs/010-security-sweep-guide.md`.
   - Delegate all confirmed code, security, spec, and invariant-test fixes to a fresh Claude Opus 5.5 (`fastMode: true`) builder on `build/010-security-sweep-fixes`, verify with `cargo fmt --check`, `cargo test --locked`, `pnpm test`, `pnpm run build:desktop`, `pnpm run check:version`, and `merge-pr.mjs --check --fast`, and run parallel blind review (`Task: 010-1`, Codex Astra official receipt + Gemini 4 Neon High).

2. **Complete `docs/invariants.md` coverage, updated `README.md`, and turnkey `docs/office-setup.md` Office Deployment Guide (`lead/010-office-guide`, lead-only paths)**:
   - Update `docs/invariants.md` (and `REVIEW.md` / `docs/mistakes.md` if warranted by sweep lessons) so every invariant stays `protected` with exact enforcing test references.
   - Update `README.md` to eliminate stale claims and accurately describe the shipped Tauri v2 desktop app and local Node mode without marking any unverified dental software key as verified (`CL-1`).
   - Author `docs/office-setup.md` as a plain-English, step-by-step turnkey Office Deployment Guide for Stephen and dental offices.
   - Run `node scripts/merge-pr.mjs --check --fast` and get a blind Codex Astra accuracy review (`Task: 010-2`; Gemini 4 Neon skipped on lead-authored docs per CORE-5) before merging.

## Decision log

- Split the dual sweep into two focused areas per model (4 parallel read-only sweep reviewers: Astra + Neon High on Core Engine/Parser/Keymap/Speech/Profiles/Web, and Astra + Neon High on Tauri Rust/Desktop UI/Windows+macOS Injection/Secrets/CI) so each reviewer audits security-critical code deeply within a clean context window.
- Land `README.md`, `docs/office-setup.md`, and `docs/invariants.md` on `lead/010-office-guide` (`README.md` and `docs/invariants.md` are `leadOnlyPaths` per CORE-3), and delegate every code/test fix uncovered by the sweep to a fresh Claude Opus 5.5 `fastMode: true` builder on `build/010-security-sweep-fixes` with dual blind review.

## Review

(pending)
