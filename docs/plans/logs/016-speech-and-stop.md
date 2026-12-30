# 016: Reject ambiguous measurements and stop delayed entries log

## 2026-12-25 builder: task 2 Stop delayed entries

- Done. In `src/engine.ts`, Start, the 500 ms poll and each entry share one pending window check. The three stalled-check tests in `src/engine.test.ts` showed a pause at 2 seconds, a chart warning, a Stop request, no more audio sent and no keys on a late match. An overdue reply that ran before its timer also typed nothing.
- Done. The Windows pipe simulation held one unanswered check across three restarts and a timeout. A late match freed its slot. A fresh mismatch kept speech closed. A new match reopened speech, and only a fresh phrase with its own check sent a key command. The existing Stop test now holds the second check because Start checks immediately. It also sends a phrase while recovery is waiting and verifies it is discarded.
- Done. Rejected checks pause safely. An old rejection and its timer left the next session running. The Live and Practice tests proved new work can finish even with an old AI request still waiting. Its late error had no effect. Existing queued correction, late pause and queued Practice tests still pass.
- Done. A simulated 48-depth run sent 96 alternating digit and Tab keys at a configured 40 ms delay. Polls waited for typing to finish and resumed on the next tick. A stuck typing run paused and dropped the next phrase. Its late failure did not stop recovery. Already delivered keys cannot be recalled. Check the chart on a partial count or timeout.
- Offline checks. Ran the engine, injector and serial test files separately with Node. Passed 125, 37 and 1 respectively, with zero failures or skips reported. The Windows-only PowerShell self-test returns early on this Mac. Formatting, both linters, types, version, switch-offs, ratchets and rule checks passed. After commit, the test change checker flagged a local typed array. The reason is in `docs/weakenings/build-016-speech-and-stop-2.md` for review.
- Limits. Stopped the fast check when it launched multiple kit test files together. The plan allows individual files only. No full suite, online audit, live recipe, microphone, real typing or service. Use the simulated engine tests above as the offline verification recipe. Blind review and on-site verification remain separate.

Handoff. Only the engine, engine tests, two plan records and test change reason changed. The helper and its ordered reply list needed no change. No setup beyond the prepared dependencies. A helper that never returns keeps Live speech blocked. A new Start waits at most 2 seconds for that old reply before pausing again.

## 2026-12-25 builder: task 2 R1.1 late loss of focus

- Done in `24241dd`. The engine reads the key count from the same two complete messages it allows on screen. The Stop-only helper stays unchanged. The new engine tests simulate Stop and Start before the old typing reply arrives. One of three keys sent now leaves Live paused with the exact chart warning and no audio sent. Zero keys lets speech resume after a fresh match.
- Proof. With the tests committed, restored only `src/engine.ts` from the parent and ran `node --test --test-name-pattern='late focus loss' src/engine.test.ts`. The zero-key case passed. The one-key case failed with Listening instead of Paused. Restored the fix and all 10 selected focus, Stop, privacy and late error cases passed.
- Ran `node --test src/engine.test.ts` and `node --test src/injector.test.ts` separately. Passed 127 and 37 with no reported skips. The Windows PowerShell self-test returns early on Mac. Formatting and both linters passed for both changed source files. Types and commit checks passed.

Handoff. Answered R1.1 in the branch findings file and logged the decision. No setup changes. The lead runs grouped checks and arranges review. Offline simulation only. No app, live recipe, real input, service or full suite.
