# Weakenings on build/009-macos-desktop

- src/desktop/host.test.ts: macOS now gets the native typing helper (Slice 009), so the "Live on macOS makes no speech connection" test moves to Linux and unknown platforms, which still have no helper; a new test proves macOS gets the helper.
- src-tauri/src/keys.rs: the off-Windows tests for an unsupported report and a refused key test now run only off Windows and macOS, and expect the reply "needs Windows or macOS", because macOS now has a real backend with its own tests in the `mac` module.
