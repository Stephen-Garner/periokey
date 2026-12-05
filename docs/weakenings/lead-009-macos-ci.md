# Weakenings on lead/009-macos-ci

- .github/workflows/ci.yml: adds a new macos-desktop CI job (Info.plist lint, pnpm test, cargo fmt, cargo test --locked, and unsigned .dmg build) without removing or relaxing any existing Ubuntu or Windows check.
- .github/workflows/release.yml: adds a sequential macos release job (needs windows) building and uploading .dmg and signed updater artifacts on v* tags without weakening any existing Windows release check or signing guard.
