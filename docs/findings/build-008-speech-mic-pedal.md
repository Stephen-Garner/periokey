# Findings on build/008-speech-mic-pedal

- R1.1 Important: fixed: PkWin.HotkeyDown now needs the held Ctrl, Alt, and Shift to match the hotkey exactly; four new -SelfTest cases cover extra modifiers (not run locally: no PowerShell on this Mac; Windows CI runs them).
- R1.2 Important: fixed: all four table lookups in hotkey.ts go through an Object.hasOwn guard; a new hotkey.test.ts test rejecting constructor+A, __proto__+1, constructor+Space fails without it.
- R1.3 Important: fixed: a service refusal now reports onError(message, true), and withReconnect stops at once with that message even mid-reconnect; two new stt.test.ts tests fail without it.
- R1.4 Important: fixed: a device change that comes while a mic is still opening is kept and checked once the open finishes; a new mic-sync test for that exact order fails without it.
- R1.5 Important: fixed: stop() clears the swap flag and the swap note, so Stop, pedal release, or focus loss mid-swap never leaves the note up; a new mic-sync test fails without it.
- R1.6 Nit: fixed: onDeviceChange numbers each call and drops any enumerateDevices reply that a newer call has replaced.
- R1.7 Nit: fixed: a saved mic of "default" or "communications" is never a switch-back target; a new mic-sync test fails without it.
- R2.1 Important: fixed: Deepgram uses the Node ws socket by default (pill passes a browser one), and a 401/403 handshake on Deepgram or OpenAI header is a fatal key error, so withReconnect stops after one try; five new stt.test.ts tests fail without it.
- R2.2 Nit: fixed: the devicechange numbering moved into createLatestRunner in mic-sync.ts, used by the pill; a new mic-sync test with two reads finishing in reverse order fails without it.
