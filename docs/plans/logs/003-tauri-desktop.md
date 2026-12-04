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
