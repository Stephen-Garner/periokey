---
id: 4
status: done
depends_on: [3]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/version-sync.test.ts]
code: [src/version-sync.ts, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, package.json, .github/workflows/ci.yml, .github/workflows/release.yml]
log: docs/plans/logs/004-windows-ci.md
invariants: [INV-3, INV-5]
risk: normal
undo: revert the Task 1 and Task 2 merge commits
owns: [src/version-sync.ts, src/version-sync.test.ts, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, package.json, .github/workflows/ci.yml, .github/workflows/release.yml, scripts/kit.config.json]
proof: pnpm run check:version, node --test src/version-sync.test.ts, pnpm test, cargo test in src-tauri/, node scripts/merge-pr.mjs --check, and green windows-latest cargo test + Tauri NSIS build in GitHub Actions ci.yml
matched_plan: no, used tauri-apps/tauri-action@v1 (uploadUpdaterJson + updaterJsonPreferNsis) instead of v0 includeUpdaterJson
---

# 004: Windows CI verification and NSIS installer hardening

## Goal

Verify the Windows Tauri desktop build and Rust unit tests automatically in GitHub Actions on `windows-latest`, harden NSIS installer and updater metadata, add a release workflow for `v*` tags, and enforce version sync across `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`.

## Done when

- [x] `src/version-sync.ts` and `src/version-sync.test.ts` exist and `pnpm run check:version` verifies SemVer version sync across `package.json`, `src-tauri/Cargo.toml` (`[package]`), `src-tauri/Cargo.lock` (`periokey`), `src-tauri/tauri.conf.json` (both `"../package.json"` resolution and literal version strings), optional `--tag vX.Y.Z` matching, and NSIS/updater metadata invariants in `src-tauri/tauri.conf.json`.
- [x] `src-tauri/tauri.conf.json` has clean NSIS installer and updater metadata (`publisher`, `shortDescription`, `longDescription`, `copyright`, `category`, `windows.nsis.installMode: "currentUser"`, `installerIcon`, `uninstallerIcon`, `displayLanguageSelector: false`, `languages: ["English"]`, `windows.webviewInstallMode`, HTTPS updater endpoint, valid minisign pubkey, passive updater install mode) and passes `cargo check` and `cargo test` in `src-tauri/`.
- [x] `.github/workflows/ci.yml` runs on pull requests and pushes to `main` with both Linux checks (`ubuntu-latest`) and Windows verification (`windows-latest`: `pnpm run check:version`, `pnpm run build:desktop`, `cargo fmt --check`, `cargo test --locked`, and unsigned NSIS installer build with `createUpdaterArtifacts: false`), leaving kit-managed `.github/workflows/ci.yml.off` untouched (CORE-14).
- [x] `.github/workflows/release.yml` builds and publishes the signed Windows NSIS installer and `latest.json` updater manifest on `v*` tags after checking tag and version sync (`pnpm run check:version -- --tag "${{ github.ref_name }}"`), running `pnpm test` and `cargo test --locked`, and verifying `TAURI_SIGNING_PRIVATE_KEY` is configured.
- [x] `scripts/kit.config.json` includes a fast `version-sync` check running `pnpm run check:version`, `node scripts/merge-pr.mjs --check` passes cleanly, and the `windows-latest` CI job in `.github/workflows/ci.yml` runs and passes on GitHub Actions.

## Not in this slice

- Paid Windows Authenticode code signing certificate setup (open ask `0e3dc874`, waits on Stephen).
- macOS `.dmg` CI and release builds (Slice 009).
- Keymap modifier combos and multi-executable `program_match` (Slice 005).
- HIPAA BAA onboarding gate (Slice 006).

## Tasks

1. **Version sync checker, unit tests, and NSIS/updater metadata hardening (`build/004-version-installer`)**:
   - Harden `src-tauri/tauri.conf.json` `bundle` and `bundle.windows` metadata: add `publisher` (`"PerioKey"`), `shortDescription`, `longDescription`, `copyright` (`"Copyright (c) 2026 PerioKey"`), `category` (`"Medical"`), `bundle.windows.webviewInstallMode: { "type": "downloadBootstrapper" }`, and under `bundle.windows.nsis` keep `installMode: "currentUser"` and add `installerIcon: "icons/icon.ico"`, `uninstallerIcon: "icons/icon.ico"`, `displayLanguageSelector: false`, and `languages: ["English"]`. Keep `"version": "../package.json"`, `bundle.active: true`, `bundle.targets: ["nsis"]`, `bundle.createUpdaterArtifacts: true`, and the existing `plugins.updater` pubkey, HTTPS endpoint, and `windows.installMode: "passive"`. Verify `cargo check` and `cargo test` in `src-tauri/` still pass cleanly.
   - Add `src/version-sync.ts` exporting pure, testable functions `checkVersionSync(rootDir, options?)` and `checkInstallerMetadata(rootDir)` (plus a combined `checkReleaseConfig(rootDir, options?)` and a CLI main guard supporting `node src/version-sync.ts [--tag <tag>]`).
     - `checkVersionSync` must validate: `package.json` `version` is valid strict SemVer (`X.Y.Z` with optional prerelease/build); `src-tauri/Cargo.toml` `[package]` section `version` (parsing only inside `[package]`, stopping at the next `[section]`, ignoring comments/dependencies) equals `package.json`; `src-tauri/Cargo.lock` (when present) `[[package]]` entry with `name = "periokey"` has matching `version`; `src-tauri/tauri.conf.json` `version` either matches `package.json` directly or resolves a relative JSON path (such as `"../package.json"`, rejecting path traversal outside `rootDir` or missing files) whose `version` matches `package.json`; and when `options.tag` is provided (from `--tag <value>` or `--tag=<value>`), it matches exact `v${version}` (also reject unknown flags or missing `--tag` value with exit code 1).
     - `checkInstallerMetadata` must validate `src-tauri/tauri.conf.json`: `productName === "PerioKey"`, `identifier === "com.periokey.desktop"`, `bundle.active === true`, `bundle.targets` includes `"nsis"`, `bundle.createUpdaterArtifacts === true`, non-empty `publisher`/`shortDescription`/`longDescription`/`copyright`/`category`, `bundle.windows.nsis.installMode === "currentUser"`, `displayLanguageSelector === false`, `languages` includes `"English"`, `installerIcon` and `uninstallerIcon` and every `bundle.icon` entry exist on disk under `src-tauri/` (rejecting path traversal outside `src-tauri/`), `plugins.updater.windows.installMode === "passive"`, `plugins.updater.pubkey` decodes from base64 to text starting with `"untrusted comment: minisign public key:"` with at least two lines, and `plugins.updater.endpoints` is a non-empty array of valid `https:` URLs pointing to `github.com/Stephen-Garner/periokey/releases/` ending in `/latest.json`.
   - Add `"check:version": "node src/version-sync.ts"` to `package.json`.
   - Add comprehensive unit tests in `src/version-sync.test.ts` (using isolated temp directories plus a real-repo check against the workspace root) covering: real repo passes; Cargo.toml version mismatch fails; Cargo.toml `[dependencies]` version does not spoof `[package]` version; Cargo.lock `periokey` version mismatch fails; literal `tauri.conf.json` mismatch fails; relative `"../package.json"` and bad relative path/traversal in `tauri.conf.json` handled; invalid SemVer fails; `--tag` matching and mismatching and CLI exit codes (0 vs 1, unknown flag, missing tag value); and installer/updater metadata failures (`perMachine` rejected, missing icon rejected, HTTP non-HTTPS updater endpoint rejected, bad minisign pubkey rejected, missing publisher rejected).
   - Run `pnpm run check:version`, `node --test src/version-sync.test.ts`, `pnpm test`, `pnpm run build:desktop`, `cargo test` in `src-tauri/`, and `node scripts/merge-pr.mjs --check --fast`. Remember kit-lint bans comments in `src/` product files. Stamp final commit `Verified: tests, checks`.
2. **Windows CI workflow, release workflow, and `version-sync` kit check (`lead/004-windows-ci`, lead-only paths)**:
   - Because `.github/` and `scripts/kit.config.json` are `leadOnlyPaths` (CORE-3), the head agent creates `.github/workflows/ci.yml` (Ubuntu checks + `windows-latest` `cargo fmt --check`, `cargo test --locked`, `pnpm run check:version`, `pnpm run build:desktop`, and unsigned NSIS build via `--config '{"bundle":{"createUpdaterArtifacts":false}}'` with installer verification and short-retention artifact upload), `.github/workflows/release.yml` (on `v*` tags: `pnpm run check:version -- --tag "${{ github.ref_name }}"`, `pnpm test`, `cargo test --locked`, `TAURI_SIGNING_PRIVATE_KEY` guard, and `tauri-apps/tauri-action@v0` with `includeUpdaterJson: true`), and adds the fast `version-sync` check to `scripts/kit.config.json`, leaving kit-managed `.github/workflows/ci.yml.off` untouched (CORE-14).
   - Add weakening reason lines in `docs/weakenings/lead-004-windows-ci.md`, verify `windows-latest` GitHub Actions CI passes on the PR (delegating any Windows-only Rust fix discovered by CI to a fresh Claude builder on a `build/` branch with dual review), and obtain blind review + weakening rulings + official kit receipt from `codex/gpt-6.2-astra` (`Task: 004-2`; Gemini 4 Neon skipped on this lead-authored branch per CORE-5).

## Decision log

- Placed the version-sync and installer-metadata validator in `src/version-sync.ts` and `src/version-sync.test.ts` (run via `pnpm run check:version` on Node 24's native TypeScript execution) so it is automatically covered by `tsc --noEmit`, `eslint`, `oxlint`, `prettier`, and `pnpm test`.
- Split Slice 004 into Task 1 (`build/004-version-installer`, built by Claude Opus 5.5 fast mode with parallel blind review from Codex Astra + Gemini 4 Neon High) and Task 2 (`lead/004-windows-ci` for `leadOnlyPaths` `.github/workflows/` and `scripts/kit.config.json`, blind-reviewed by Codex Astra with live `windows-latest` GitHub Actions verification).
- Task 1 builder: `checkVersionSync`, `checkInstallerMetadata`, and `checkReleaseConfig` return a list of error strings (empty means pass) instead of throwing, so tests can assert each message and the CLI can print every problem at once.
- Task 1 builder: when `src-tauri/Cargo.lock` exists but has no `periokey` entry, the check fails (treated as a mismatch), since a lockfile without the app's own package means it is stale.
- Task 1 builder: a `tauri.conf.json` `version` ending in `.json` is treated as a path relative to `src-tauri/` (Tauri's own rule); anything else is a literal version.
- Task 1 builder: the CLI ignores a lone `--`, so `pnpm run check:version -- --tag vX.Y.Z` works whether or not pnpm forwards the `--`.
- Task 1 builder: `shortDescription` is "Speak perio chart numbers into the dental software." and `longDescription` is "PerioKey lets a dental hygienist speak periodontal chart numbers and types them into the dental software as keystrokes." (the plan did not give exact text).
- Task 1 R1 fix builder: the updater pubkey header's 16-hex key ID is checked against the 8 key ID bytes read little-endian (minisign's own order), confirmed against the real `tauri.conf.json` key (`94D30E9D93CA8634`); the decoded key's algorithm prefix is the bytes `Ed` (which base64-encode to the visible `RW`).
- Task 1 R1 fix builder: a `tauri.conf.json` `version` that is strict SemVer is always a literal version, even when it ends in `.json`; only non-SemVer values ending in `.json` are paths, and absolute paths are rejected.

## Review

Task 1 (`004-1`, PR #35):
Round 1 (2026-12-04): reviewed 6d5d631, changes needed, 3 important (Astra receipt 004-1-3fed1154.json) and 0 important, 2 nit (Neon High approve).
Round 2 (2026-12-04): reviewed 55ff767, changes needed, 1 important (Astra receipt 004-1-5d56128d.json) and 0 important, 1 nit (Neon High approve).
Round 3 (2026-12-04): reviewed 5f68517, approve, 0 findings (Astra receipt 004-1-5d1066c0.json + Neon High, LEVEL standard). Merged PR #35 at 235a286.

Task 2 (`004-2`, PR #41):
Round 1 (2026-12-04): reviewed 8b8513b, approve, 0 findings (Astra receipt 004-2-622c10de.json, 2 weakenings allowed, LEVEL standard; Actions run 47361135615 green on ubuntu-latest and windows-latest). Merged PR #41 at cba71dc.
Review: approved by codex/gpt-6.2-astra on 2026-12-04
