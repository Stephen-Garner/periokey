# 004: Windows CI verification and NSIS installer hardening log

## 2026-12-04 builder: Task 1 (version sync checker, unit tests, NSIS/updater metadata)

- Done: `src-tauri/tauri.conf.json` bundle metadata (`publisher`, `shortDescription`, `longDescription`, `copyright`, `category: "Medical"`), `bundle.windows.webviewInstallMode: downloadBootstrapper`, and NSIS `installerIcon`, `uninstallerIcon`, `displayLanguageSelector: false`, `languages: ["English"]`. Kept `installMode: "currentUser"`, the `../package.json` version, `createUpdaterArtifacts: true`, and the updater pubkey, endpoint, and passive mode. Proof: `cargo test` in `src-tauri/` passes (31 passed; Tauri's build script reads this config), and the real-repo test in `src/version-sync.test.ts` passes.
- Done: `src/version-sync.ts` with `checkVersionSync`, `checkInstallerMetadata`, `checkReleaseConfig`, `parseArgs`, `main`, and a CLI guard. Proof: `pnpm run check:version` prints "versions and installer metadata are in sync" (exit 0); `pnpm run check:version -- --tag v0.1.0` exits 0.
- Done: `"check:version"` script in `package.json`.
- Done: `src/version-sync.test.ts`, 18 tests on temp-folder fixtures plus the real repo: Cargo.toml mismatch, `[dependencies]` and commented `version` lines not spoofing `[package]`, Cargo.lock mismatch and missing entry, literal and relative tauri version, missing and outside-project version paths, bad SemVer (and a valid prerelease+build), tag match and mismatch, `parseArgs`, CLI exit codes 0 and 1 (tag mismatch, unknown flag, missing tag value, missing publisher), `perMachine`, missing icons and icon path traversal, `http:` and foreign endpoints, empty endpoints, bad minisign pubkeys, missing publisher, language selector, updater install mode, and `createUpdaterArtifacts`.
- Checks run: `node --test src/version-sync.test.ts` (18 pass), `pnpm test` through the slot (200 pass, 0 fail), `pnpm run build:desktop` (done), `cargo test` in `src-tauri/` (ok), `node scripts/merge-pr.mjs --check --fast` (all 11 checks passed). No `docs/verify.md` section covers this change (no UI), so the stamp is `Verified: tests, checks`.

Handoff:

- Files: `src/version-sync.ts` (the checker and CLI), `src/version-sync.test.ts` (its tests), `src-tauri/tauri.conf.json` (installer metadata), `package.json` (`check:version` script), this log, and the plan's Decision log.
- Left for Task 2 (head agent, lead-only paths): `.github/workflows/ci.yml`, `.github/workflows/release.yml`, and the `version-sync` entry in `scripts/kit.config.json`. In CI, call `pnpm run check:version` from the repo root; the CLI checks `process.cwd()`.
- Traps: the CLI reads files relative to the current folder, so run it from the repo root. A lone `--` is ignored, so `pnpm run check:version -- --tag "$TAG"` works. `cargo test` was run on macOS only; the Windows NSIS build itself is first proven by Task 2's `windows-latest` job.
- Setup: none beyond `pnpm install`.
