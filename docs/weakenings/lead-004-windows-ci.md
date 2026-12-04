# Weakenings on lead/004-windows-ci

- .github/workflows/ci.yml: Adds Linux checks and Windows cargo test plus unsigned Tauri NSIS installer verification on pull requests and pushes to main without modifying kit-managed ci.yml.off.
- .github/workflows/release.yml: Adds the v* tag Windows release workflow that enforces version and tag sync, runs tests, checks TAURI_SIGNING_PRIVATE_KEY, and publishes the signed NSIS installer and latest.json.
