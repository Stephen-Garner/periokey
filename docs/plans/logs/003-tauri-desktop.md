# 003: Tauri v2 desktop app shell log

## 2026-12-04 builder: Task 1, Rust Tauri v2 backend and R4.1 fix

- Done: ported `src-tauri/` (Cargo.toml, Cargo.lock, build.rs, tauri.conf.json, capabilities/default.json, icons/, src/main.rs, src/lib.rs, src/keys.rs, src/secrets.rs), `assets/periokey-logo.svg`, `.gitignore` (desktop/js/, src-tauri/target/, src-tauri/gen/), and `eslint.config.mjs` (ignores those build folders) from `origin/build/000-tauri-desktop`. Weakening reason in `docs/weakenings/build-003-tauri-desktop.md`.
- Done: R4.1. `read_existing` returns `Result<Option<String>, String>`: `NotFound` is `Ok(None)`, so only a missing file is a first launch (`Ok("")`). An existing zero-byte or blank file fails `load_settings_at` with a fixed message and is left untouched. `save_settings_at` skips the old-key move when there is no file; `clear_api_keys_at` treats a missing or blank file as nothing to strip, and damaged JSON still errors.
- Proof: new tests `a_zero_byte_settings_file_fails_to_load_and_is_kept`, `a_whitespace_only_settings_file_fails_to_load_without_quoting_it`, `clearing_keys_with_a_missing_or_blank_settings_file_succeeds`, `clearing_keys_with_damaged_settings_json_still_fails`; existing `a_missing_settings_file_loads_as_a_first_launch` still passes. With the blank check switched back to `Ok(String::new())`, the two load tests fail (25 passed, 2 failed); restored, 27 passed.
- Run: `cargo test` 27 passed; `cargo fmt --check` clean; `cargo check` clean; `cargo clippy` no warnings; `pnpm test` 148 passed (through the test slot); `node scripts/merge-pr.mjs --check --fast` all 11 checks passed.
- Not run: the `docs/verify.md` practice page recipe, because this task changes no TypeScript or page code. The desktop app itself cannot launch until Task 2 adds the windows.

Handoff:
- Added `desktop/.gitkeep` so `tauri::generate_context!` compiles (it needs `frontendDist` `../desktop` to exist). Task 2 adds the real files and may delete the placeholder.
- Trap: the first `cargo test` compiles all of Tauri (a few minutes); `src-tauri/target/` is gitignored.
- Left for Task 2: `src/desktop/`, `desktop/` HTML/CSS, package.json scripts, tsconfig, `EngineDeps` notes, R4.2.

## 2026-12-04: Task 1 Round 1 review findings (Astra + Neon High)

- Codex Astra verdict: changes needed on `2732696` (1 important, 0 nit, `LEVEL: standard`; official receipt `docs/receipts/003-1-21d99172.json`; `eslint.config.mjs` weakening allowed).
- Gemini 4 Neon High verdict: approve on `2732696` (0 important, 1 nit, `LEVEL: standard`; `eslint.config.mjs` weakening allowed).

Findings to fix on `build/003-tauri-desktop`:

- **R1.1 Important** (Astra), `src-tauri/src/lib.rs:104`: `save_settings_at` can overwrite a recoverable API key in an existing, nonblank, damaged `settings.json`. When `read_existing(path)?` returns `Some(old)` and `!old.trim().is_empty()`, propagate `secrets::strip_keys(&old)?` (returning its safe parsing error before writing, without quoting the file contents) instead of ignoring `Err` with `matches!(...)`. Add a Rust unit test proving that saving over a damaged nonblank `settings.json` fails without quoting the file and leaves the original bytes untouched on disk (and prove CORE-9 by verifying the test fails without the fix).
- **N1.1 Nit** (Neon High), `src-tauri/src/lib.rs:185`: in `set_hotkey`, if registering the new shortcut fails and restoring `old` via `shortcuts.register(old)` also fails, clear `*current = None` instead of ignoring the error with `let _ = shortcuts.register(old);`, so a subsequent `set_hotkey(old)` does not short-circuit without re-registering.

Fix builder instructions:
- Work directly on branch `build/003-tauri-desktop` (starting from `origin/build/003-tauri-desktop`) and push to `origin/build/003-tauri-desktop` so PR #26 updates in place.
- Answer R1.1 in `docs/findings/build-003-tauri-desktop.md` (`- R1.1 Important: fixed: <10 to 300 char note>`) and check `node scripts/findings.mjs` reports 0 unanswered findings.
- Run `cargo fmt --check`, `cargo check`, `cargo test` in `src-tauri/`, `pnpm test`, and `node scripts/merge-pr.mjs --check --fast`, and stamp the product-code commit `Verified: tests, checks`.
