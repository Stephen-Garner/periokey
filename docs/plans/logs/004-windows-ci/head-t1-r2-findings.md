# Task 1 Round 2 findings (`build/004-version-installer`, reviewed `55ff767`)

Append one answer line per finding to `docs/findings/build-004-version-installer.md` (`- R2.1 Important: fixed: <10-300 char note>` and `- N2.1 Nit: fixed: <10-300 char note>`), prove R2.1 with a test that fails without the fix (CORE-9), stamp the code commit `Verified: tests, checks`, and push to `origin HEAD:build/004-version-installer`.

## Official review (Codex Astra, receipt `docs/receipts/004-1-5d56128d.json`, 1 important, 0 nit)

- **R2.1 [Important] `src/version-sync.ts:188`**: Release check accepts an updater key with a blank line between the header and the key data because `checkPubkey` skips blank lines (`filter(...)`). The app's `minisign-verify` reads the first two lines as written (line 1 = `untrusted comment: minisign public key: ...`, line 2 = base64 key data), so a blank second line breaks signed updates. Check the lines as written without skipping interior blank lines (allow at most one trailing `\r?\n` at EOF, require exactly two lines where line 1 is the header and line 2 is the key data, rejecting any leading blank line, blank line between line 1 and line 2, or extra trailing blank lines), and add a unit test with a blank line between header and key data (plus leading/extra blank line if helpful).

## Parallel blind review (Gemini 4 Neon High, approve, 0 important, 1 nit)

- **N2.1 [Nit] `src/version-sync.test.ts:519`**: `symlinkSync(join(repoRoot, "src"), link, "dir")` fails with `EPERM` on Windows without Administrator privileges or Developer Mode. Change `"dir"` to `"junction"` (works unprivileged on Windows and is ignored on POSIX) so `pnpm test` stays portable on `windows-latest` CI.
