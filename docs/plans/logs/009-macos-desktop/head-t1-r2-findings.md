# Slice 009 Task 1 Round 2 findings (reviewed 0be9a5e)

Fix the one remaining Round 2 Important finding on `build/009-macos-desktop` (PR #118) with tests that fail when either old behavior is restored (CORE-9). Append the `R2.1` answer line (10 to 300 chars) to `docs/findings/build-009-macos-desktop.md` (keeping existing `R1.1` through `R1.6` lines intact).

- **R2.1 [Important] `src-tauri/src/keys.rs:1160` and `src-tauri/src/keys.rs:1188` (missing tests for R1.5 and R1.6 fixes)**:
  Both fixes are present in the code, but restoring either old behavior still lets all 57 Rust tests pass.
  1. For R1.6 (`mac::post` building both key-down and key-up events before posting either): extract a small testable helper (for example `post_pair(make_event, send_event)`) used by `mac::post` so a unit test can make creation of the key-release event fail and assert that ZERO events were sent (and a second case asserts both key-down then key-up are sent when both succeed). Prove it fails if key-down is posted before key-up is created.
  2. For R1.5 (`mac::focus_check` reading the focused window title once instead of twice): extract a small testable helper (for example `focus_state(program_path, read_title, window_match, program_match)`) used by `mac::focus_check` so a unit test counts `read_title` calls during a successful `"MATCH"` (and `"MISMATCH"` / `"EMPTY"`) focus check and asserts `read_title` is called at most once (exactly 1 time on `"MATCH"`). Prove it fails if `read_title` is called twice.

Merge `origin/main` into `build/009-macos-desktop` first so the branch includes `docs/receipts/009-1-11e78d44.json` and this findings file, run `cargo fmt --check`, `cargo test --locked`, and `node scripts/merge-pr.mjs --check --fast`, stamp the commit `Verified: tests, checks`, and push to `build/009-macos-desktop`.
