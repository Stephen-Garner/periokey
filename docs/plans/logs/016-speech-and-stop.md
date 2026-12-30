# 016: Reject ambiguous measurements and stop delayed entries log

## 2026-12-25 builder: task 1, reject ambiguous speech as a whole

- Done. The new parser cases and both simulated keyboard cases failed before the change. With the change, the parser rejects navigation, corrections and labels even between two runs. The recording keyboard got zero keys for those phrases with the AI check off, both with the shipped 10 to 15 setting and with two-digit keys enabled. It got the expected keys for both approved readings, an internal sound-alike, a separated tooth label and the final clean reading. Only the configured copy entered the plain 10 to 15 group.
- Done. Valid spoken edits still reach the optional check. Invalid tooth numbers with a number sign stay blocked. No patient data, microphone, real service, keyboard, app or device was used.
- Ran each file with `node --test` separately. `src/parser.test.ts` passed 32, `src/ai-filter.test.ts` passed 21, `src/engine-speech.test.ts` passed 2 and `src/engine.test.ts` passed 115. None skipped.
- Partly done. Stopped `node scripts/merge-pr.mjs --check --fast` when it started kit tests together. The rules check passed first. Ran formatting, project lint, TypeScript, version sync, switch-off, ratchet and whitespace checks separately. All passed. After commit, the test change check flagged the local Keystroke[][] list as a shared write. The reason is in docs/weakenings/build-016-speech-and-stop.md for review. The raw Oxlint output flagged only kit scripts, which the project lint command excludes. The full suite and the manual page recipe are outside this task.
- Handoff. `src/parser.ts` checks instructions before extracting runs. `src/ai-filter.ts` shares its surface list. Their tests cover refusals and routing. `src/engine-speech.test.ts` is separate so task 2 can edit the existing engine tests. No extra setup. The head agent should update the README paragraph on tooth numbers, which still says an ambiguous label can type, and add this offline test to the verification guide. Task 2, blind review and on-site checks remain separate.

## 2026-12-25 builder: task 1, speech follow-up before review

- Done. Reproduced all seven unwanted entries and all three refused readings from the lead's note on d560c1c. Before the fix, three new parser tests, the AI routing test and both keyboard simulations failed.
- Done. In `src/parser.ts`, directions remain visible even when they include filler words. A leading “next tooth” allows complete groups of three with fillers and bleeding. The ordinary checks for bleeding, range and length still apply. `src/ai-filter.ts` uses the same correction lists. Valid edits can reach the optional check. Invalid numbers stay blocked.
- Done. `src/parser.test.ts` covers multiple runs, directions, replacements, extra labels and complete groups. `src/ai-filter.test.ts` checks routing. In `src/engine-speech.test.ts`, the fake keyboard received zero keys before the clean phrases with either 10 to 15 setting. It then received the expected readings and bleeding mark. Only the simulated copies mark the bleeding key as checked.
- Ran `node --test` on each file separately. Parser passed 35, AI filter 21, simulated speech 2 and engine 115. None skipped. Formatting, project lint, TypeScript, version sync, switch-off, ratchet and whitespace checks passed separately.
- Handoff. No setup changes. Offline simulations only. The lead runs grouped checks and arranges blind review. The README and verification guide suggestions above still apply. No app, microphone, real typing, external speech service or on-site verification.

## 2026-12-25 builder: task 1, first review fixes

- Done. After committing dc3708a, I restored just the previous parser from b3c3039. All four new parser tests failed. R1.1 through R1.4 each failed on both simulated keyboards. The new AI routing test failed too. I put dc3708a back and repeated the three files. All passed.
- R1.1 done. Other forms of navigation and edit verbs cancel all runs, including a run before the instruction. They do not add new AI edit words.
- R1.2 done. Contracted, past tense and abbreviated labels no longer add a depth. Bad tooth numbers, signs and decimals stay blocked. A surface still separates a valid label. A spoken “no” between readings still sends the edit to the optional check.
- R1.3 done. Joined directions and digits joined to “tooth” stay visible. A joined label cannot start a next tooth group.
- R1.4 done. The first depth must be clear. A sound-alike later in a complete group still works. Both approved readings, fillers and bleeding marks kept the expected keys.
- Ran each file separately with node --test. src/parser.test.ts passed 39, src/engine-speech.test.ts passed 10, src/ai-filter.test.ts passed 22 and src/engine.test.ts passed 115. None skipped. Formatting, both project lint commands, TypeScript, version sync, switch-off, ratchet, whitespace and commit checks passed. The test change check lists the same local keyboard array as before. Its reason is already on the branch for review.
- Handoff. src/parser.ts holds the rules. The three changed test files cover the parser, simulated keys and AI routing. Answers are in docs/findings/build-016-speech-and-stop.md. No setup changes. Offline simulations only. No app, microphone, real keys, service or device. The lead runs grouped checks and arranges fresh review. No merge or on-site check.

## 2026-12-25 builder: task 1, second review fixes

- R2.1 done. The parser keeps joined replacement depths available after a clear correction. The optional check runs for all eleven positive examples. Neither simulated keyboard typed the replacements with the check off. “Oh, no, 434” still rejects without a call because “oh” is only a possible zero. Explicit labels, signs and decimals stay guarded.
- R2.2 done. Each ordinary “no one” example produced no keys, buzz or optional check. The parser still refused instructions and extra readings.
- Proof. After committing 9abf0c2 I restored only the earlier parser from f2fea8d. The R2.1 routing test failed. The R2.2 parser test failed and both simulated keyboards counted three extra buzzes. Restored 9abf0c2 and reran those three files successfully.
- Ran node --test separately on src/parser.test.ts (41 passed), src/ai-filter.test.ts (24), src/engine-speech.test.ts (14) and src/engine.test.ts (115). None skipped. Formatting, both project lint checks, TypeScript, version sync, switch-off, ratchet, whitespace and commit checks passed. The test change check still flags only the previously explained local keyboard list.
- Handoff. src/parser.ts holds both fixes. The three changed test files cover decisions, optional checks and simulated output. Both answers are in docs/findings/build-016-speech-and-stop.md. No setup changes. Offline only, no app, microphone, real keys, device or live service. The lead runs grouped checks and arranges fresh review. No merge or on-site check.

## 2026-12-25 builder: task 1, third review fix

- R3.1 done. Seven edits now take the same optional check with 434 and 4 3 4. Words like “that” alone do not trigger it. Invalid labels, signs and decimals stayed blocked. Both simulated keyboards sent zero keys with the check off.
- Proof. After committing b7a806d I restored src/parser.ts and src/ai-filter.ts from 06c912a. The R3.1 test failed on “change that, no, 434”. Restoring b7a806d made all 25 filter tests pass again.
- Ran node --test separately on src/ai-filter.test.ts (25 passed), src/parser.test.ts (41), src/engine-speech.test.ts (16) and src/engine.test.ts (115). None skipped. Formatting, both project lint checks, types, version sync, switch-off, ratchet, whitespace and commit checks passed. Raw Oxlint only reported kit files, which the project excludes. The test change check still flags only the previously explained local keyboard list.
- Handoff. The parser and optional check share the existing pointer words. The filter and simulated speech tests cover R3.1. The decision and finding are recorded. No setup changes. Offline only. The lead runs grouped checks and handles review. No app, microphone, real keys, live service, device, on-site check or merge.
