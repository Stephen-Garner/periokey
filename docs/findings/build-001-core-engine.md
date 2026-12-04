# Findings on build/001-core-engine

- R1.1 Important: fixed: a non-blank unknown STT_PROVIDER now picks no service, sets providerInvalid, turns the AI filter off, and shows a fixed setting note with no key; config.test.ts fails without the guard.
- R1.2 Important: fixed: the prev_tooth comments in src/chart.ts and public/app.js now say the Left jump is simulated and unverified until checked in real Eaglesoft, so Live mode refuses it.
- R1.3 Important: fixed: stt.test.ts now starts Deepgram, OpenAI browser, and OpenAI header providers with malformed keys and proves no throw, one fixed error without the key, and safe no-op sendAudio and close.
- R1.4 Important: fixed: keymap.test.ts now proves a string program_match passes validateProfile and the number 123 throws "program_match must be text"; it fails when the check is removed.
- R1.5 Nit: fixed: audio.test.ts now resamples a ramp and a steady level at 48 kHz, checks interpolation at 32 kHz, and tests merge directly.
- R1.6 Nit: fixed: openSafely now returns a dead session whose close() clears the pending error timer, and stt.test.ts proves an early close() silences the error.
