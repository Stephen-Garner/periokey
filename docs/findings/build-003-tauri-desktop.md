# Findings: build/003-tauri-desktop

- R1.1 Important: fixed: save_settings_at now returns the safe parse error for an existing nonblank damaged settings.json and never writes over it; test saving_over_a_damaged_settings_file_fails_and_keeps_it proves the bytes stay and the key is not quoted.
- N1.1 Nit: fixed: set_hotkey now clears the remembered hotkey when re-registering the old one fails, so a later set_hotkey(old) registers it again instead of returning early.
- R2.1 Important: fixed: set_hotkey now calls a pure change_hotkey helper; test a_lost_hotkey_is_registered_again_when_asked_for forces both registrations to fail, then asks for the old hotkey and sees a third register call. Removing the reset fails it.
