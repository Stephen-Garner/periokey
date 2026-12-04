# Findings on build/003-tauri-desktop-2

- R1.1 Important: fixed: desktopInjectorFor(platform) makes the typing helper only on Windows (/^win|windows/i, so "darwin" is refused); pill.ts passes navigator.platform; host.test.ts proves zero speech connections and the refusal note on MacIntel and darwin.
- R1.2 Important: fixed: new settings-state.ts keeps a failed read as unread and reads again before Save or a mode switch; still unreadable writes nothing, recovered applies the mode on the fresh file; settings-state.test.ts fails without the re-read.
- R1.3 Important: fixed: when a later key fails after an earlier one saved, saveForm refreshes key status, announces settings-changed, clears only the saved key fields, and keeps the failed key typed; save-form.test.ts covers it.
- R1.4 Important: fixed: both 20 ms waits are now one setImmediate event-loop turn; test-changes.mjs now spots only the WebSocket swap restored in finally, and the weakening reason says so.
- N1.1 Nit: fixed: applyHotkey calls render() right after it clears a Hotkey side note, so a resolved hotkey conflict disappears at once.
- N1.2 Nit: fixed: settings.ts awaits tauri.event.listen("engine-out") before it sends hello, so hello cannot race ahead of the listener.
- N1.3 Nit: fixed: desktop/settings.html marks bleeding unverified, matching README.md and docs/spec.md; previous tooth, 10 to 15 mm, and program file name were already marked.
- N1.4 Nit: fixed: listMics skips the getUserMedia ask while document.hidden, and lists mics again on visibilitychange or window focus while names are still hidden.
- R2.1 Important: fixed: settings-state.ts exclusive() runs one write at a time and returns SETTINGS_BUSY otherwise; Save and mode switches run inside it with the form refill, and their buttons stay disabled; settings-state.test.ts fails without the lock.
- N2.1 Nit: fixed: listMicsIfHidden sets micsHidden = false before it starts listMics, so back-to-back visibilitychange and focus start one mic ask.
- N2.2 Nit: fixed: reloaded() calls fillForm(true), which picks the profile from the freshly loaded settings instead of the stale view.profile.
