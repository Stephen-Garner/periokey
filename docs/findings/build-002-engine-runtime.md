# Findings on build/002-engine-runtime

- R1.1 Important: fixed: engine.ts typingPauseNote passes only count-only Stop and focus-loss notes, else a fixed note; osascript and mac key failures carry fixed text; engine and injector tests fail without each guard.
- R1.2 Important: fixed: new macInjectorFromRunner types one key per script, checks focus before each key, and checks a stop sequence around each step; stop() wakes the delay and close() stops; injector tests fail without each guard.
- R1.3 Nit: fixed: 838c0d9 ends with Verified: ran, tests, checks in its last trailer paragraph, and parseVerified on its message reports none: false.
- R2.1 Important: fixed: each macOS key runs one System Events script (macKeyScript) checking front app and sending the key together with windowMatch passed via argv after "--"; blank names send nothing, only "OK" counts, and app-switch tests fail on the old code.
- R3.1 Important: fixed: createOsInjector("darwin") now returns null, so Live mode on macOS is refused with a Practice-mode note until native key delivery (slice 009); the AppleScript typer is removed; injector and engine tests fail if macOS gets an injector.
