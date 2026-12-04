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

## 2026-12-04 builder: Task 1 R1 review fixes

- Done R1.1: `checkPubkey` decodes both base64 layers strictly, needs exactly two lines, a 42-byte key starting `Ed`, and a header key ID that matches the key's ID bytes (little-endian). Proof: "a pubkey with a damaged key line is rejected" (`invalid`, a bad character, 41 bytes, wrong prefix, wrong key ID); the real-repo test still passes.
- Done R1.2: `cargoPackageVersion` reads `version = '...'` as well as `"..."`. Proof: "a Cargo.toml [package] version in single quotes is read like double quotes".
- Done R1.3: a strict-SemVer `tauri.conf.json` version is literal even if it ends in `.json`. Proof: "a SemVer version ending in .json is a version, not a file path" (`1.2.3-rc.json` in all four files).
- Done N1.1: CLI guard compares realpaths. Proof: "the CLI runs when started through a symlinked folder".
- Done N1.2: absolute version and icon paths rejected; `isInside` allows in-tree names starting with `..`. Proof: "absolute paths in tauri.conf.json are rejected even inside the project" and "an in-tree file whose name starts with .. is not treated as outside".
- CORE-9: with the old `src/version-sync.ts` restored, all 6 new tests fail (tap `not ok 19` to `not ok 24`); with the fix, 24 of 24 pass.
- Run: `pnpm run check:version` prints "versions and installer metadata are in sync"; `-- --tag v9.9.9` exits 1. No `docs/verify.md` section fits (no UI), so the stamp is `Verified: tests, checks`.

Handoff:

- Files: `src/version-sync.ts` (the five fixes), `src/version-sync.test.ts` (6 new tests), `docs/findings/build-004-version-installer.md` (answers), the plan's Decision log, and this log.
- Left: re-review (R2). Task 2 is unchanged.
- Traps: the minisign key's algorithm bytes are `Ed`, which show as `RW` only in base64 text.

## 2026-12-04 builder: Task 1 R2 review fixes

- Done R2.1: `checkPubkey` no longer skips blank lines. It drops one trailing `\r?\n`, splits on `\r?\n`, and needs exactly two lines (header, then key data). Proof: "a pubkey with a blank line before, between, or after its two lines is rejected" (blank line between, CRLF blank line between, leading blank line, extra trailing blank line), which also checks that a key with no trailing newline and a CRLF key still pass.
- Done N2.1: the symlinked-folder CLI test uses `symlinkSync(..., "junction")`. Proof: "the CLI runs when started through a symlinked folder" still passes on macOS; Windows is first proven by Task 2's `windows-latest` job.
- CORE-9: with the old blank-line filter put back in `src/version-sync.ts`, the new test fails (24 pass, 1 fail); with the fix, 25 of 25 pass.
- Code commit `c485633`, stamp `Verified: tests, checks` (no UI, so no `docs/verify.md` section fits).

Handoff:

- Files: `src/version-sync.ts` (R2.1), `src/version-sync.test.ts` (new test, junction link), `docs/findings/build-004-version-installer.md` (answers), this log.
- Left: re-review (R3). Task 2 is unchanged.
- Traps: none new.
