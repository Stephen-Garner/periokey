---
id: 16
status: in_progress
depends_on: [13]
builder: "codex/gpt-6.3-astra"
reviewer: "antigravity/gemini-4-neon"
tests: [src/parser.test.ts, src/ai-filter.test.ts, src/engine.test.ts, src/injector.test.ts]
code: [src/parser.ts, src/ai-filter.ts, src/engine.ts, src/injector.ts, src/win-helper.ps1]
log: docs/plans/logs/016-speech-and-stop.md
invariants: [INV-1, INV-2, INV-3, INV-4, INV-6, INV-7]
risk: high
undo: revert the affected task merge and stay in Practice
owns: [src/parser.ts, src/parser.test.ts, src/ai-filter.ts, src/ai-filter.test.ts, src/engine.ts, src/engine.test.ts, src/injector.ts, src/injector.test.ts, src/win-helper.ps1]
proof: offline simulated speech to a recording test double, a stalled helper, delayed replies and restart
---

# 016 Reject ambiguous measurements and stop delayed entries

## Goal

Keep instructions out of measurements. Stop accepting speech when the window check stalls. No old work may enter a new session.

## Done when

- [ ] Task 1 tests show zero keys for navigation, corrections and ambiguous tooth labels with the optional speech check off. Both chosen readings and supported phrases still work.
- [ ] Task 2 tests show a bounded wait, visible pause, no further audio or delayed entries, safe recovery, and normal long typing.
- [ ] Each task has passed its own blind review and checks. On-site verification remains separate.

## Tasks

1. Reject ambiguous speech as a whole on build/016-speech-and-stop. Cover go to, change the last, change tooth, fix, wrong, delete, remove, tooth or teeth plus numbers, tooth number, number, #, tooth is, sound-alikes and joined digits. Include multiple runs. Preserve plain depths, internal sound-alikes, existing separated tooth and surface phrases, supported commands and valid AI routing. With the check off, "next tooth three two three" means 3 2 3 and "123" means 1 2 3. Check both shipped and configured 10 to 15 keys. Test through the engine as well as the parser. Put new engine cases in a separate test file to avoid overlapping task 2.
2. Stop delayed entries on build/016-speech-and-stop-2. Bound outstanding window checks including startup, periodic and pre-entry checks, even across Stop and Start. Pause with a useful note and stop audio on a stall. Do not replay queued speech, reuse stale answers, lose ordered reply matching, or let an old error or timer stop a new session. Require a fresh good check before resuming. Cover delays before and after Stop, late AI and Practice work, rejected checks, recovery and a healthy 48-depth phrase with Tab and 40 ms between keys. Account for a helper busy typing. Test with controlled promises or simulated time. Document any limit for keys already sent.

## Limits

Offline simulations only. Use made-up input and test doubles for speech, windows and keys. No microphone, real keystrokes, real app sessions, patient data, real service, device, deployment or separate desktop copy. No manual live recipe. Run individual test files only as builder. Keep logs and personal data out of commits. Each task is reviewed on its own branch. No high-risk merge without Stephen.

## Decision log

- Stephen confirmed both readings in task 1. The on-site checks in 014 and 015 stay blocked and do not prevent offline tests.

- Task 1 accepts complete groups of three depths after a leading “next tooth”, including fillers and bleeding marks. At least three readings must be clear numbers, as in other readings mixed with speech. An extra number could name a tooth. Other numeric labels need an intervening surface word from the same list the optional AI check uses. Keep the # marker even beside digits so the parser sees the label.
- Task 1 checks for directions before dropping fillers so “moving to” cannot add a 2. The fixed rules and optional AI check share edit words, including replace, correct and erase. Test both key setups with in-memory copies of the Eaglesoft profile. Only the simulated configured copy uses two digits for 10 to 15.
- Task 1 uses the individual offline tests in place of the page recipe. The standard fast check groups kit tests despite its name, so run the code checks separately.
- Task 1 review. Use the extra verb forms only to block ambiguous readings. Keep the optional AI edit list unchanged. Check abbreviated and contracted labels for bad numbers without treating every label as a named tooth for AI. Treat a joined tooth number like a number marked with #. Require a clear first depth after “next tooth”.
- Task 1 second review. Use the previous reading, edit cue or surface to tell a correction from a label. Skip fillers and bleeding marks when looking back. Keep digits attached to No. or Nos. marked as labels. Ignore “no one” only when it stands for nobody and there are no other readings or commands. “Waiting” alone in that context is ordinary speech.
- Task 1 third review. Share the existing list of pointer words with the parser. Only look past one such word before “no” when an edit or correction word directly precedes it.

## Review

Pending.
