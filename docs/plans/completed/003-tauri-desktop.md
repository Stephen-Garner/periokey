---
id: 3
status: done
depends_on: [2]
builder: "claude/claude-opus-5-5"
reviewer: "codex/gpt-6.2-astra"
tests: [src/engine.test.ts, src/config.test.ts, src/keymap.test.ts, src/desktop/host.test.ts, src/desktop/mic-sync.test.ts, src/desktop/reload.test.ts, src/desktop/save-form.test.ts, src/desktop/settings-state.test.ts]
code: [src/engine.ts, src/config.ts, src/keymap.ts, src/focus.ts, src-tauri/src/lib.rs, src-tauri/src/keys.rs, src-tauri/src/secrets.rs, src/desktop/host.ts, src/desktop/mic-sync.ts, src/desktop/reload.ts, src/desktop/save-form.ts, src/desktop/settings-state.ts, src/desktop/pill.ts, src/desktop/settings.ts, desktop/pill.html, desktop/settings.html, desktop/style.css]
log: docs/plans/logs/003-tauri-desktop.md
invariants: [INV-3, INV-4, INV-5, INV-6]
risk: high
undo: revert the Task 1 and Task 2 merge commits
owns: [src-tauri/, src/desktop/, src/engine.ts, desktop/, assets/, package.json, pnpm-workspace.yaml, eslint.config.mjs, tsconfig.json, .gitignore]
proof: cargo test in src-tauri/, pnpm test (including src/desktop/*.test.ts), pnpm run build:desktop, node scripts/merge-pr.mjs --check, and docs/verify.md practice smoke test
matched_plan: no, also added engine hello reply for Settings startup, desktopInjectorFor macOS gate, and settings-state write lock
---

# 003: Tauri v2 desktop app shell

## Goal

Package PerioKey as a Tauri v2 desktop app with a no-focus floating pill, Settings and Practice windows, OS credential storage for API keys, and Windows `SendInput` typing with PHI-free focus and program checks.

## Done when

- [x] `src-tauri/` holds the Tauri v2 crate (`Cargo.toml`, `Cargo.lock`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `icons/`, `src/main.rs`, `src/lib.rs`, `src/keys.rs`, `src/secrets.rs`) and `assets/periokey-logo.svg`, with `cargo test`, `cargo fmt --check`, and `cargo check` all passing cleanly on macOS.
- [x] R4.1 is fixed in `src-tauri/src/lib.rs`: `read_existing` distinguishes a missing `settings.json` (`NotFound` -> `Ok(None)`, first launch returns `Ok("")`) from an existing zero-byte or whitespace-only `settings.json` (`Ok(Some(...))` -> fails `load_settings_at` without overwriting or quoting file contents), pinned by Rust unit tests for both missing and existing empty/whitespace files.
- [x] `src/desktop/` (`host.ts`, `mic-sync.ts`, `save-form.ts`, `pill.ts`, `settings.ts`, and their `*.test.ts` suites) and `desktop/` (`pill.html`, `settings.html`, `style.css`) implement the no-focus pill, Settings window (API keys saved in OS credential store, never written to `settings.json` and never readable by the Settings window), and Practice chart window wired to `src/engine.ts`.
- [x] R4.2 is fixed with a regression unit test covering the `reloadSeq` overlapping-read guard used by `src/desktop/pill.ts`, proving a slow earlier settings/keys reload finishing after a newer reload is dropped and never overwrites newer state.
- [x] `pnpm run build:desktop` bundles `src/desktop/pill.ts` and `src/desktop/settings.ts` cleanly into `desktop/js/` (gitignored), `pnpm test` passes all unit tests, and `node scripts/merge-pr.mjs --check` passes with zero errors.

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

- Split the Tauri v2 desktop app from parked Slice 000 (`origin/build/000-tauri-desktop`) into Task 1 (Rust backend + R4.1, `Task: 003-1`) and Task 2 (Desktop UI + build tooling + R4.2, `Task: 003-2`).
- Task 1: added temporary `desktop/.gitkeep` so `tauri::generate_context!` compiles before Task 2; deleted in Task 2.
- Task 1 (R4.1): `read_existing` distinguishes missing (`Ok(None)`) from existing blank/damaged `settings.json` (fails load without quoting or overwriting); `save_settings_at` refuses damaged nonblank JSON (R1.1) and replaces blank files; `clear_api_keys_at` treats missing/blank as nothing to strip.
- Task 1 (N1.1/R2.1): extracted pure `change_hotkey(current, hotkey, unregister_all, register)` so hotkey rollback clears `current` to `None` when restore fails, covered by unit tests.
- Task 2 (R4.2): extracted `createReloadRunner(read, apply)` in `src/desktop/reload.ts` with deferred-promise tests.
- Task 2: `src/engine.ts` answers `{ type: "hello" }` with current state for Settings startup (tested in `src/engine.test.ts`).
- Task 2 (R1.1): `desktopInjectorFor(platform)` matches `/^win|windows/i` (refusing `"darwin"`), so macOS Live mode pauses before opening any speech connection.
- Task 2 (R1.2/R2.1/N2.2): `src/desktop/settings-state.ts` keeps unread state across failed reads, serializes Save and mode switches via `exclusive()`, refills the form with `fillForm(true)` before releasing the lock, and disables buttons while busy.
- Task 2 (R1.3): partial two-key save refreshes key status, emits `settings-changed`, clears only succeeded inputs, keeps failed input for retry, and skips `settings.json` write.
- Task 2 (N1.4/N2.1): Settings defers `getUserMedia` while `document.hidden` and resets `micsHidden` synchronously on reveal/focus to prevent duplicate prompts.

## Review

Task 1 (`003-1`, PR #26):
Round 1 (2026-12-04): reviewed 2732696, changes needed, 1 important (Astra receipt 003-1-21d99172.json) and 0 important, 1 nit (Neon High).
Round 2 (2026-12-04): reviewed 3a0e495 / 4381b55, changes needed, 1 important (Astra receipt 003-1-43a54d09.json); Neon High approve (0/0).
Round 3 (2026-12-04): reviewed 9503b34, approve, 0 findings (Astra receipt 003-1-d3a268f9.json + Neon High, LEVEL standard). Merged PR #26 at a732c73.

Task 2 (`003-2`, PR #29):
Round 1 (2026-12-04): reviewed 164c4dc, changes needed, 4 important (Astra receipt 003-2-62608339.json) and 0 important, 4 nit (Neon High).
Round 2 (2026-12-04): reviewed dd3dc5b, changes needed, 1 important (Astra receipt 003-2-f5abae29.json) and 0 important, 2 nit (Neon High).
Round 3 (2026-12-04): reviewed a13f749, approve, 0 findings (Astra receipt 003-2-48deb173.json + Neon High, LEVEL standard). Merged PR #29 at cb4233d.
Review: approved by codex/gpt-6.2-astra on 2026-12-04
