# Review Guide

The reviewer reads this first. Only the head agent edits it. Replace each example with this project's own.

## What failure looks like here

| Area | Failure | Look hardest at |
|---|---|---|
| `src/parser.ts`, `src/ai-filter.ts` | Part of a bad phrase is typed, ordinary chatter reaches AI, or AI emits free text or unbounded actions | Every reject path returns before any action; glued digits holding a 0 (other than "10"), like "110", are refused, while "123" types 1 2 3 by choice; with the AI filter off, "next tooth three two three" types 3 2 3 by choice; signed/decimal/out-of-range numbers and prototype keys (`constructor`); strict `tooth: true` and AI input/action caps |
| `src/keymap.ts`, `profiles/` | A key is wrong for the dental program or an unverified key runs silently in Live mode | Keys no on-site check confirms marked `verified: true` or omitted from `README.md` (`CL-1`); invalid modifier combos; whitespace-only `window_match` or missing `program_match` |
| `src/engine.ts`, `src/server.ts`, `src/injector.ts` | Keys typed into the wrong window, late phrases typed after Stop/focus loss, or unauthenticated cross-origin `/ws` | Pre-phrase and per-key focus/program checks; Stop and focus loss cancelling in-flight phrases and reconnects; localhost-only binding and `/ws` Origin allowlist; single-tab `captureOwner` |
| `src/stt.ts`, `src/config.ts` | Patient speech or API key saved or logged, silent fallback to the unchosen provider, or Live audio sent without a BAA | Any `console.log`, file write, or error string holding a transcript, window title, or key; `STT_PROVIDER` refusal without fallback (`INV-5`); per-provider `PERIOKEY_BAA_ACK` gate (`INV-7`) |
| `src/win-helper.ps1` | SendKeys special characters not escaped, background MDI child matches, or Stop ignored mid-phrase | Escaping of `+ ^ % ~ ( ) { } [ ]`; upfront whole-phrase validation; `GetGUIThreadInfo` + `GetParent` + `!IsIconic` active exam check; dual outer/exam `HWND` and held-modifier checks; `S` Stop cancellation; fixed non-PHI error strings |
| `src-tauri/src/` (`keys.rs`, `lib.rs`, `secrets.rs`) | Wrong window invokes privileged IPC, legacy keys left on disk, null CF pointer crash, or overlapping Live/test typing | Strict `window.label()` scoping on every Tauri command; recursive `KEY_NAMES` stripping across nested objects/arrays and `plaintextKeyRemaining` surfacing; non-blocking shared typing lock (`ERR typing_busy`); macOS `CfRef` null guard and `AXFocusedWindow` `CFEqual`; Stop checked before focus/permission |
| `src/desktop/`, `desktop/`, `public/` | Patient window title exported in a custom profile, stale settings reload races, or Settings unlocking Live with plain-text keys remaining | `looksLikePatientWindowTitle` on Save/Mark verified/Import/Export; `profileEdits` allowlist sanitization; clearing inherited `verified` flags when `window_match` or `program_match` changes; immediate mic stop + `Paused: reloading settings` block on `settings-changed`; `stop_test_typing` on key-tester Cancel |
| `.github/workflows/`, `src/version-sync.ts` | Movable third-party action tags or version drift across package/Rust/Tauri configs | Every third-party `uses:` pinned to a 40-char commit SHA; `pnpm run check:version` covering `package.json`, `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, and `Info.plist`; `.github/workflows/ci.yml.off` untouched (CORE-14) |

## Do not flag

- Formatting. The formatter owns it.
- Missing code comments. The kit bans them in product code.

## Evidence and summary

Every finding gives a file and line, and how you saw it, never a guess from a name. The summary leads with the COUNT line, and says so plainly when there is nothing to fix.

## Traps reviewers miss

- A test that checks the encoder with a profile built inside the test, instead of loading the real file in `profiles/`.
- A `Map` or plain-object lookup in `src/parser.ts` that does not guard `Object.prototype` keys (`constructor`, `toString`).
- An error path (`catch`, PowerShell stderr, JSON import failure, Rust OS error) that interpolates raw exception text, file contents, transcripts, or window titles (`INV-3`).
- A custom profile edit or import that preserves `verified: true` flags after changing `window_match`, `program_match`, or an action key (`INV-6`).
- A Rust or PowerShell per-key loop that checks only the outer process/window instead of the exact matched exam/focused window handle, held physical modifiers, and Stop before every key (`INV-4`).
