---
id: 10
status: parked
depends_on: [2, 3, 4, 5, 6, 7, 8, 9]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/parser.test.ts, src/ai-filter.test.ts, src/keymap.test.ts, src/config.test.ts, src/injector.test.ts, src/engine.test.ts, src/stt.test.ts]
code: [src/parser.ts, src/ai-filter.ts, src/keymap.ts, src/config.ts, src/injector.ts, src/engine.ts, src/stt.ts, src/server.ts, src-tauri/src/keys.rs, src-tauri/src/lib.rs, src-tauri/src/secrets.rs]
log: docs/plans/logs/010-security-sweep-guide.md
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7]
risk: high
undo: revert the Slice 010 code and documentation merge commits
owns: [README.md, docs/office-setup.md, docs/invariants.md, src/desktop/, src-tauri/src/, src/parser.ts, src/engine.ts, src/injector.ts, src/win-helper.ps1, src/server.ts]
proof: Dual blind sweep (Codex Astra + Gemini 4 Neon High) across all 5 Hard Rules and INV-1 through INV-7 with all confirmed findings fixed and dual-reviewed, cargo test --locked and cargo fmt --check in src-tauri/, pnpm test, pnpm run check:version, pnpm run build:desktop, pnpm audit, node scripts/merge-pr.mjs --check, and accurate README.md + docs/office-setup.md
---

# 010: Full security and spec-compliance dual sweep, complete invariants coverage, and turnkey Office Deployment Guide

## Goal

Audit PerioKey against all 5 Hard Rules and all invariants using parallel blind Codex Astra and Gemini 4 Neon High sweeps, fix every confirmed gap, and ship a turnkey Office Deployment Guide (`README.md` and `docs/office-setup.md`).

## Done when

- [x] Parallel blind sweeps (Codex Astra + Gemini 4 Neon High) cover all 5 Hard Rules and `INV-1` through `INV-7` across core (`src/`, `profiles/`, `public/`) and desktop/injection/CI (`src-tauri/src/`, `src/desktop/`, `desktop/`, `src/injector.ts`, `src/win-helper.ps1`, `.github/workflows/`), logged in `docs/plans/logs/010-security-sweep-guide.md`.
- [ ] Task 1 (`build/010-core-sweep-fixes`): all Area A findings fixed by a fresh Claude Opus 5.5 (`fastMode: true`) builder with regression tests (CORE-9) and parallel blind approval (Codex Astra `010-1` + Gemini 4 Neon High).
- [ ] Task 2 (`build/010-desktop-injection-fixes`): all Area B findings fixed by a fresh Claude Opus 5.5 (`fastMode: true`) builder with Rust/Node tests (CORE-9) and parallel blind approval (Codex Astra `010-2` + Gemini 4 Neon High).
- [ ] `docs/invariants.md` maps every invariant to existing test files (`protected`), and `pnpm test`, `cargo fmt --check`, `cargo test --locked`, `pnpm run check:version`, `pnpm run build:desktop`, `pnpm audit`, and `merge-pr.mjs --check` pass.
- [ ] `README.md` matches shipped code (unverified flags intact per `CL-1`) and `docs/office-setup.md` provides a turnkey Office Deployment Guide reviewed by Codex Astra (`010-3`).

## Not in this slice

- On-site Eaglesoft check (Slice 011, blocked on Stephen).
- First live patient chart after HIPAA BAA (Slice 012, blocked on Stephen).
- Paid Windows/macOS signing certificates (open ask for Stephen).

## Tasks

1. **Core runtime sweep remediation (`build/010-core-sweep-fixes`)**: Fix Area A findings in `docs/plans/logs/010-security-sweep-guide/head-t1-sweep-findings.md` with tests, `docs/weakenings/build-010-core-sweep-fixes.md`, `pnpm test`, `build:desktop`, `check:version`, `merge-pr.mjs --check --fast`, and `Verified: tests, checks`.
2. **Desktop, Rust, and injection sweep remediation (`build/010-desktop-injection-fixes`)**: Fix Area B findings in `docs/plans/logs/010-security-sweep-guide/head-t2-sweep-findings.md` with Rust/Node tests, `cargo fmt --check`, `cargo test --locked`, `pnpm test`, `build:desktop`, `check:version`, `merge-pr.mjs --check --fast`, and `Verified: tests, checks`.
3. **Invariants, `README.md`, `docs/office-setup.md`, and release SHA pinning (`lead/010-office-guide`)**: Update `docs/invariants.md`, `REVIEW.md`, `README.md`, author `docs/office-setup.md`, pin actions in `.github/workflows/release.yml`, and get Codex Astra review (`010-3`).

## Decision log

- Split the dual sweep into two focused areas per model (4 parallel read-only sweep reviewers: Astra + Neon High on Core Engine/Parser/Keymap/Speech/Profiles/Web, and Astra + Neon High on Tauri Rust/Desktop UI/Windows+macOS Injection/Secrets/CI) so each reviewer audits security-critical code deeply within a clean context window.
- Split code remediation sequentially into Task 1 (`build/010-core-sweep-fixes`, Area A) and Task 2 (`build/010-desktop-injection-fixes`, Area B) so each PR stays small, avoids merge conflicts, and gets its own 4-round review budget (`010-1`, `010-2`) before Task 3 (`lead/010-office-guide`, `010-3`).
- Windows `SendInput` architectural note (Astra B-4): on Windows, `SendInput` is required to deliver modified and plain keystrokes reliably into Win32/MDI/.NET/browser dental software such as Patterson Eaglesoft (`PostMessage` does not update modifier keyboard state and is ignored by many controls). PerioKey mitigates the OS-level focus race by verifying the foreground window, exact matched exam/focused ancestor `HWND`, executable name, physical modifier state, and Stop signal immediately before each key, and transparently documents this OS boundary in `docs/architecture.md` and `docs/office-setup.md` rather than disabling Windows Live typing.
- Browser WebSocket opaque reconnect error note (Astra A-12): browser `WebSocket` hides HTTP 401/403 handshake status codes identically to offline drops; keep bounded 3-attempt (~5 s) post-ready reconnect with zero audio sent during retry so Wi-Fi blips still recover, update the exhaustion message to mention checking both internet connection and API key, and cover the browser opaque-error case in `src/stt.test.ts`.
- Shipped `profiles/generic.json` sets all 8 `verified` flags to `false` (Practice mode still runs all keys) and Live mode requires both `verified.window_match` and `verified.program_match` to be `true` plus `verified.after_each_depth` for depths on non-Eaglesoft profiles (preserving Eaglesoft's documented on-site single-digit 1 to 9 exception).

## Review

Task 1 (`010-1`, PR #130):
Round 1 (2026-12-04): reviewed 59adccf, changes needed, 7 important (Astra receipt 010-1-4bc24d8b.json) and 2 important, 1 nit (Neon High).
Round 2 (2026-12-04): reviewed 288df9f, changes needed, 3 important (Astra receipt 010-1-99d93eb4.json, all 10 weakenings allowed) and 0 important, 2 nit (Neon High approve).
Round 3 (2026-12-04): reviewed 248b02e, changes needed, 3 important (Astra receipt 010-1-9a5739aa.json, all 10 weakenings allowed) and 0 important, 0 nit (Neon High approve).
Round 4 (2026-12-04): reviewed 7265e95, changes needed, 3 important (Astra receipt 010-1-81fb901c.json, all 11 weakenings allowed) and 0 important, 0 nit (Neon High approve). Parked per REV-6 (4/4 task rounds reached); PR #130 closed preserving `origin/build/010-core-sweep-fixes` and remaining work split cleanly into Slices 011, 012, and 013.
