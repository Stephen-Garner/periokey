# Slice 009 Task 1 Round 1 findings (reviewed 6752e99)

Fix all Important findings (with tests that fail without each fix, CORE-9) and the cheap Nits below on `build/009-macos-desktop` (PR #118). Record one answer line per finding (`R1.1` through `R1.6`, 10 to 300 chars per note) in `docs/findings/build-009-macos-desktop.md`, and add any new weakening reasons to `docs/weakenings/build-009-macos-desktop.md`.

- **R1.1 [Important] `src-tauri/src/keys.rs:1223` (Stop race during AX focus check)**:
  `type_each` checks `stopped()` before asking the front app which window has focus. If Stop arrives while the focus/modifier check is running, PerioKey still posts one key and returns `OK`. Re-check `stopped()` again after the focus and modifier checks, immediately before posting the key. Add a unit test proving that setting Stop during the focus check returns `STOPPED 0` and sends zero keys.

- **R1.2 [Important] `src-tauri/src/keys.rs:893-894` (explicit Shift character override)**:
  In `mac_key_plan`, `unicode` is set whenever neither `MAC_CONTROL` nor `MAC_OPTION` is set, even when an explicit `"shift"` modifier is applied to an unshifted ASCII character (such as `{ key: "1", mods: ["shift"] }` from `ten_to_fifteen: "shift_digit"` / `"shift_one_digit"`, or `{ key: "z", mods: ["shift"] }`). Calling `CGEventKeyboardSetUnicodeString` with `'1'` or `'z'` overrides macOS's Shift translation so target apps receive `'1'` / `'z'` instead of `'!'` / `'Z'`. Omit `unicode` (`None`) whenever `flags & (MAC_CONTROL | MAC_OPTION) != 0` OR an explicit `"shift"` modifier is combined with an unshifted character (`!shifted && (flags & MAC_SHIFT) != 0`), so macOS translates `(code, MAC_SHIFT)` naturally (or make the text match the shifted key). Update/add tests covering `shift+1` and `shift+a` (and `shift+z`).

- **R1.3 [Important] `src-tauri/src/keys.rs:1081` (macOS program path splitting on backslash)**:
  macOS passes its executable path to `program_is` / `program_file_name`, which splits on both `/` and `\`. On macOS, `\` is a legal character in a file name, so an executable named `Other\Chart` falsely matches `Chart`. Use macOS path rules (splitting on `/` only) for both detection (`program_file_name`) and matching (`program_is` / `target_matches`) on macOS (while keeping `/` and `\` splitting for Windows paths). Add a unit test proving that on macOS `/Applications/Other\Chart` does not match `Chart` and its file name is `Other\Chart`.

- **R1.4 [Nit] `src/desktop/host.ts:475` (stale comment)**:
  Update the `// why:` comment above `desktopInjectorFor` to state that Windows and macOS have native helpers while Linux and unknown platforms stay refused.

- **R1.5 [Nit] `src-tauri/src/keys.rs:1121` (redundant Accessibility IPC read in `focus_check`)**:
  `focus_check` fetches `AXTitle` once to check emptiness and a second time inside `matches()`. Read the focused title once and pass it into `target_matches`.

- **R1.6 [Nit] `src-tauri/src/keys.rs:1146` (partial key-down before key-up allocation)**:
  In `post`, allocate both key-down and key-up `CGEvent` `CfRef`s before posting either to `CGEventPostToPid`, so a key-up creation failure can never leave a stuck key-down.

Also please check two build hygiene items while fixing:
- Clear the 1 `dead_code` compiler warning reported by `cargo test` in `src-tauri/src/keys.rs` on macOS.
- Run `pnpm update minimatch` (updating `pnpm-lock.yaml` only, if `minimatch` resolves to `>=11.0.10`) so `pnpm audit` passes cleanly against upstream advisory `GHSA-3924-r96c-gp9w`.
- Merge `origin/main` into `build/009-macos-desktop` first so the branch has `docs/receipts/009-1-066c7dd3.json` and this findings file, then push and stamp the final commit `Verified: tests, checks`.
