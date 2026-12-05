# Findings on build/009-macos-desktop

- R1.1 Important: fixed: type_each checks Stop again after the focus and modifier check, right before each key; stop_during_the_focus_check_sends_no_key proves STOPPED 0 and zero keys, and fails without the re-check.
- R1.2 Important: fixed: mac_key_plan sends no typed character when Shift is added to an unshifted key, so shift+1 types "!" and shift+a or shift+z types a capital; a new test fails without the fix.
- R1.3 Important: fixed: matching and the program name now take the path rules; macOS splits only on "/", Windows on both; a_mac_file_name_may_hold_a_backslash proves Other\Chart does not match Chart.
- R1.4 Nit: fixed: the why comment above desktopInjectorFor now says Windows and macOS have native helpers, while Linux and unknown platforms get none.
- R1.5 Nit: fixed: the macOS focus_check reads AXTitle once and passes it to target_matches through title_fits.
- R1.6 Nit: fixed: post makes both the key-down and key-up events before posting either, so a failed key-up can never leave a key held down.
- R2.1 Important: fixed: extracted `post_pair` and `focus_state`; four tests fail if key-down is sent before key-up is made or the title is read twice.
