# Findings on build/004-version-installer

- R1.1 Important: fixed: checkPubkey now needs strict base64 on both layers, exactly two lines, a key line that decodes to 42 bytes starting "Ed", and a header key ID that matches the key ID bytes read little-endian; a damaged-key-line test fails without it.
- R1.2 Important: fixed: cargoPackageVersion reads [package] version in TOML basic ("...") or literal ('...') form, with a trailing comment allowed; a single-quoted Cargo.toml test fails without it.
- R1.3 Important: fixed: a tauri.conf.json version that is strict SemVer is a literal version even when it ends in .json; a 1.2.3-rc.json test across all four files fails without it.
- N1.1 Nit: fixed: the CLI guard compares realpaths of process.argv[1] and the module file (resolve fallback on error); a test runs the CLI through a symlinked src folder and fails without it.
- N1.2 Nit: fixed: absolute version and icon paths are rejected before resolving, and isInside allows in-tree names that start with ".."; tests cover an absolute in-tree path and a "..installer.ico" icon.
- R2.1 Important: fixed: checkPubkey reads the decoded key as written: it drops one trailing newline, then needs exactly two lines with no blank line before, between, or after; a blank-line test (between, leading, extra trailing, CRLF) fails without it.
- N2.1 Nit: fixed: the symlinked-folder CLI test now makes a "junction" link, which works on Windows without Administrator rights or Developer Mode and is ignored on macOS and Linux.
