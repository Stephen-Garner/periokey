# Findings on build/002-engine-runtime

- R1.1 Important: fixed: engine.ts typingPauseNote passes only count-only Stop and focus-loss notes, else a fixed note; osascript and mac key failures carry fixed text; engine and injector tests fail without each guard.
- R1.2 Important: fixed: new macInjectorFromRunner types one key per script, checks focus before each key, and checks a stop sequence around each step; stop() wakes the delay and close() stops; injector tests fail without each guard.
- R1.3 Nit: fixed: 838c0d9 ends with Verified: ran, tests, checks in its last trailer paragraph, and parseVerified on its message reports none: false.
- R2.1 Important: fixed: each macOS key now runs one System Events script (macKeyScript) that checks the front app and sends the key together, with the window name passed after "--" as argv; a blank window name sends nothing and only an "OK" reply counts a key; injector tests that model an app switch after a passed check fail on the old two-script code.
