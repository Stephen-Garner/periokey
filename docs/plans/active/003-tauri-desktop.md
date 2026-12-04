---
id: 3
status: in_progress
depends_on: [2]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/engine.test.ts, src/config.test.ts, src/keymap.test.ts]
code: [src/engine.ts, src/config.ts, src/keymap.ts, src/focus.ts]
log: docs/plans/logs/003-tauri-desktop.md
invariants: [INV-3, INV-4, INV-5, INV-6]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src-tauri/, src/desktop/, src/engine.ts, desktop/, assets/, package.json, pnpm-workspace.yaml, eslint.config.mjs, tsconfig.json, .gitignore]
proof: cargo test in src-tauri/, pnpm test (including src/desktop/*.test.ts), pnpm run build:desktop, node scripts/merge-pr.mjs --check, and docs/verify.md practice smoke test
---

# 003: Tauri v2 desktop app shell

## Goal

Package PerioKey as a Tauri v2 desktop app with a no-focus floating pill, Settings and Practice windows, OS credential storage for API keys, and Windows `SendInput` typing with PHI-free focus and program checks.

## Done when

- [x] `src-tauri/` holds the Tauri v2 crate (`Cargo.toml`, `Cargo.lock`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `icons/`, `src/main.rs`, `src/lib.rs`, `src/keys.rs`, `src/secrets.rs`) and `assets/periokey-logo.svg`, with `cargo test`, `cargo fmt --check`, and `cargo check` all passing cleanly on macOS.
- [x] R4.1 is fixed in `src-tauri/src/lib.rs`: `read_existing` distinguishes a missing `settings.json` (`NotFound` -> `Ok(None)`, first launch returns `Ok("")`) from an existing zero-byte or whitespace-only `settings.json` (`Ok(Some(...))` -> fails `load_settings_at` without overwriting or quoting file contents), pinned by Rust unit tests for both missing and existing empty/whitespace files.
- [ ] `src/desktop/` (`host.ts`, `mic-sync.ts`, `save-form.ts`, `pill.ts`, `settings.ts`, and their `*.test.ts` suites) and `desktop/` (`pill.html`, `settings.html`, `style.css`) implement the no-focus pill, Settings window (API keys saved in OS credential store, never written to `settings.json` and never readable by the Settings window), and Practice chart window wired to `src/engine.ts`.
- [ ] R4.2 is fixed with a regression unit test covering the `reloadSeq` overlapping-read guard used by `src/desktop/pill.ts`, proving a slow earlier settings/keys reload finishing after a newer reload is dropped and never overwrites newer state.
- [ ] `pnpm run build:desktop` bundles `src/desktop/pill.ts` and `src/desktop/settings.ts` cleanly into `desktop/js/` (gitignored), `pnpm test` passes all unit tests, and `node scripts/merge-pr.mjs --check` passes with zero errors.

## Not in this slice

- Windows CI workflow (`.github/workflows/ci.yml`), release workflow, and version-sync checks (Slice 004).
- Modifier key combos, function keys, expanded `ten_to_fifteen` styles, and multi-executable `program_match` (Slice 005).
- macOS native `CGEvent` key injection and Accessibility permission check (Slice 009).
- HIPAA BAA onboarding gate (Slice 006).

## Tasks

Reference code for this slice lives on `origin/build/000-tauri-desktop` (previously reviewed through 4 rounds of Astra + Neon High review; inspect with `git show origin/build/000-tauri-desktop:<path>` rather than cherry-picking unrelated commits). Keep all Slice 001 and Slice 002 improvements on `main` intact (do not modify `public/app.js`, `src/config.ts`, `src/injector.ts`, or `profiles/`).

1. **Rust Tauri v2 backend, credential store, Windows SendInput, icons, and R4.1 fix (`build/003-tauri-desktop`)**: Port `src-tauri/` (`Cargo.toml`, `Cargo.lock`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `icons/`, `src/main.rs`, `src/lib.rs`, `src/keys.rs`, `src/secrets.rs`), `assets/periokey-logo.svg`, `.gitignore` (`desktop/js/`, `src-tauri/target/`, `src-tauri/gen/`), and `eslint.config.mjs` (ignoring `desktop/js/`, `src-tauri/target/`, `src-tauri/gen/`, with a weakening reason in `docs/weakenings/build-003-tauri-desktop.md`). Fix R4.1 from day 1 in `src-tauri/src/lib.rs`: change `read_existing` to return `Result<Option<String>, String>` so `NotFound` returns `Ok(None)` (first launch returns `Ok("")`), while any existing zero-byte or whitespace-only `settings.json` fails `load_settings_at` cleanly without overwriting or quoting contents. Handle `Option<String>` in `save_settings_at` and `clear_api_keys_at` (in `clear_api_keys_at`, treat `None` or whitespace-only existing file as no old keys to strip, while non-empty damaged JSON still returns an error). Add Rust unit tests covering missing `settings.json`, zero-byte `settings.json`, and whitespace-only `settings.json` on load (and keep all existing `lib.rs`, `keys.rs`, and `secrets.rs` tests passing). Run `cargo test`, `cargo fmt --check`, `cargo check` in `src-tauri/`, `pnpm test`, and `node scripts/merge-pr.mjs --check --fast`. Stamp final commit `Verified: tests, checks`.
2. **Desktop TypeScript modules, HTML/CSS windows, build scripts, and R4.2 `reloadSeq` test (`build/003-tauri-desktop-2`)**: Port `src/desktop/` (`host.ts`, `host.test.ts`, `mic-sync.ts`, `mic-sync.test.ts`, `save-form.ts`, `save-form.test.ts`, `pill.ts`, `settings.ts`), `desktop/` (`pill.html`, `settings.html`, `style.css`), `package.json` (`build:desktop`, `tauri`, `@tauri-apps/cli`, `esbuild`), `pnpm-lock.yaml`, `pnpm-workspace.yaml`, and `tsconfig.json` (`resolveJsonModule`, `lib: ["es2023", "dom", "dom.iterable"]`). Add optional `micBlockedNote?: string` and `noTargetNote?: string` to `EngineDeps` in `src/engine.ts` (preserving the existing web defaults when omitted) and cover them in `src/desktop/host.test.ts`. Fix R4.2 from day 1: extract the `reloadSeq` overlapping-read guard used by `src/desktop/pill.ts` into a clean testable helper in `src/desktop/` (for example `createReloadRunner` or `createLatestGuard`) and add unit tests proving that when reload 1 starts before reload 2 and finishes after reload 2, reload 2's settings/keys/block win and slow reload 1 is dropped without applying or reconfiguring. Avoid unnecessary fixed `setTimeout` waits in new tests where deferred promises or microtasks suffice; record any required weakening reasons (such as `tsconfig.json` and any unavoidable test wait) in `docs/weakenings/build-003-tauri-desktop-2.md`. Verify `pnpm run build:desktop` (leaving `desktop/js/` untracked/gitignored), `pnpm test`, `node scripts/merge-pr.mjs --check --fast`, and `docs/verify.md` practice smoke test (stopping the Node server by PID only, never `pkill`). Stamp final commit `Verified: ran, tests, checks`.

## Decision log

- Split the Tauri v2 desktop app from parked Slice 000 (`origin/build/000-tauri-desktop`) into two focused tasks (Task 1: Rust backend + R4.1; Task 2: Desktop TypeScript/HTML/CSS UI + build tooling + R4.2) so each PR is small, cohesive, and converges cleanly within `maxTaskReviewRounds` (4) with unique `Task: 003-1` and `Task: 003-2` review IDs.
- Task 1 (builder): `tauri.conf.json` points `frontendDist` at `../desktop`, and `tauri::generate_context!` refuses to compile when that folder is missing. Task 2 adds the real `desktop/` files, so Task 1 adds an empty `desktop/.gitkeep` so `cargo check` and `cargo test` pass on this branch alone. Task 2 may delete it once real files land.
- Task 1 (builder): R4.1: an existing zero-byte or blank `settings.json` fails `load_settings_at` with a fixed message ("the saved settings file is empty or damaged") and leaves the file as it is. `save_settings_at` still overwrites a blank existing file (it holds no keys to move), and `clear_api_keys_at` treats a missing or blank file as nothing to strip.
- Task 1 fix round 1 (builder): R1.1: `save_settings_at` refuses to write over an existing nonblank `settings.json` that is not valid JSON, returning the fixed "settings are not valid JSON" error. A blank existing file is still replaced. N1.1: when `set_hotkey` cannot restore the old hotkey, it forgets it (`None`) so the next request for it registers again.
- Task 1 fix round 2 (builder): R2.1: the hotkey state change moved out of `set_hotkey` into `change_hotkey(current, hotkey, unregister_all, register)`, which takes two closures instead of a trait (the simplest shape that lets a test fake the OS shortcut service). `set_hotkey` only locks the state and passes the real `global_shortcut()` calls in.
- Task 2 (builder): R4.2: the overlapping-reload guard moved out of `pill.ts` into `src/desktop/reload.ts` as `createReloadRunner(read, apply)`. Each call numbers itself; after its read finishes, only the newest call runs `apply`. `pill.ts` passes the settings and keys read as `read` and the reconfigure, config block, and hotkey steps as `apply`, so a dropped read never reconfigures. Tests use deferred promises, no fixed waits.
- Task 2 (builder): `src/engine.ts` also answers `{ type: "hello" }` with the current state. The Settings window sends it when it opens; without it, that window shows nothing until the next state change. Tested in `src/engine.test.ts`.
- Task 2 (builder): deleted `desktop/.gitkeep` now that real `desktop/` files land. No weakening reason was owed (`node scripts/test-changes.mjs` printed none), so no `docs/weakenings/build-003-tauri-desktop-2.md` file was added. The two ported `setTimeout(20)` waits in `host.test.ts` come unchanged from the reviewed reference; new tests add none.
- Task 2 fix round 1 (builder): R1.1: `desktopInjectorFor(platform)` matches `/^win|windows/i`, not `/win/i`, because Node and Tauri report macOS as `"darwin"`, which holds "win". On a non-Windows platform it returns `() => null`, so the engine's existing "Live mode needs Windows" refusal runs before any speech connection.
- Task 2 fix round 1 (builder): R1.2: after a failed first read, Save that finds storage readable again does not write the form; it refills the form from the fresh file and asks the user to check and press Save again, because the form's mic and provider fields were filled from blank defaults and would overwrite the saved ones. A mode switch writes only `PERIOKEY_MODE` on top of the fresh file. The engine still gets the mode message even when the write is refused (the write, not the switch, was the bug).
- Task 2 fix round 1 (builder): R1.3: the partial-key note names the saved and failed key names and does not save `settings.json` (the loop stops at the failed key, as before).
- Task 2 fix round 2 (builder): R2.1: `settings-state.ts` gained `busy()` and `exclusive(work)`. `exclusive` runs one write at a time and answers `SETTINGS_BUSY` (writing nothing) while another runs. In `settings.ts`, Save and the mode switch both run inside it, and the form refill after a recovered read happens inside the same lock, so the lock ends only once the form shows the saved values. Save and both mode buttons are disabled for that time. A mode click while busy shows the busy note and does not message the engine. N2.2: `fillForm(true)` ignores the engine's `view.profile` so a reload shows the saved profile.
- Task 2 fix round 1 (builder): N1.4: Settings lists mics again on `visibilitychange` or window `focus` only while mic names are still hidden, so a later focus does not reset an unsaved mic choice.

## Review

Task 1 (`003-1`, PR #26):
Round 1 (2026-12-04): reviewed 2732696, changes needed, 1 important (Astra receipt 003-1-21d99172.json) and 0 important, 1 nit (Neon High).
Round 2 (2026-12-04): reviewed 3a0e495 / 4381b55, changes needed, 1 important (Astra receipt 003-1-43a54d09.json); Neon High approve (0/0).
Round 3 (2026-12-04): reviewed 9503b34, approve, 0 findings (Astra receipt 003-1-d3a268f9.json + Neon High, LEVEL standard). Merged PR #26 at a732c73.
