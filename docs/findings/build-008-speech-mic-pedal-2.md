# Findings on build/008-speech-mic-pedal-2

- R1.1 Important: fixed: the drill line now asks only for the sites still empty in the current 3-site group (DrillStatus.say); a new chart.test.ts test follows the shown prompt after back to 100% and fails without the fix.
- R1.2 Important: fixed: the page uses createMicSwitch (mic-sync.ts, served as /mic-sync.js), which keeps the working mic until a new one opens, skips default and communications ids, and ignores replaced opens; list reads are numbered; six new mic-sync tests.
- R1.3 Important: fixed: Settings shows the saved mic in #mic at once (createMicList seeds micView(null, saved)), so Save before the list loads keeps it; a new save-form.test.ts test fails without the seed.
- R1.4 Important: fixed: Save refreshes the mic list, and createMicList numbers its reads and reads the saved mic when the reply arrives; two new save-form.test.ts tests (newest list wins, hint gone after a new mic) fail without it.
- R1.5 Nit: fixed: LIVE_LOCK now says "check the box above", matching the guide shown below the BAA checkbox.
- R1.6 Nit: fixed: hotkey capture now ends on window blur or a click anywhere but the capture button, removing its keydown listener.
- R2.1 Important: fixed: recover() now closes and clears the ended mic first, so an overlapping devicechange skips its open and recovery reaches micBlocked; a new mic-sync.test.ts test fails without the fix.
- R2.2 Nit: fixed: reloaded() re-seeds #mic with micView(null, settings.mic) before listMics(), so a Save before the list loads keeps the recovered saved mic. No unit test (settings.ts has no DOM harness).
- R3.1 Important: fixed: the reload seed moved into createMicList's reload(), which settings.ts reloaded() calls; a new save-form.test.ts test (failed load, recovered usb-1, Save while pending) fails without the seed.
