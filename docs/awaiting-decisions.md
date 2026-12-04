# Awaiting Decisions

Stephen's inbox, kept by the agents: what agents chose for him to review, and his answers waiting to be applied. What only he can do or decide is an ask instead (`docs/agents/procedures/inbox.md`). Only the head agent edits this file. Newest items go at the top of each section. If Stephen says he wants to look into an item more deeply first, the head agent moves it to his own list, `docs/planning-required.md`.

Status: loop running (2026-12-04). Look first at the open asks on the dashboard (on-site Eaglesoft check, HIPAA BAA choice, optional Windows code signing, optional logo pick) and the REV-6 split below.

## To review

Choices agents made without Stephen since his last review, each with where it lives and how to undo it. When he has read one, the head agent moves it to `docs/reviewed-choices.md` (or, if he wants a change, into Decided, to apply).

- 2026-12-04, slice 001, **Parked Slice 001 Task 2 per REV-6 and split into Slice 002** (head agent). Slice 001 Task 1 merged cleanly on `main` (PR #13, PR #14). Task 2 (PR #17, `origin/build/001-core-engine-2`) accidentally reused `TASK: 1` from Task 1, consuming the 5/4 grace round when Gemini 4 Neon High approved 0/0 and Codex Astra requested 1 missing unit test for the R3.2 dead-helper `watchHotkey` guard in `src/injector.ts`. Rather than overriding review caps, recorded receipt `1-44f7f6a5.json`, closed PR #17 keeping `origin/build/001-core-engine-2` on GitHub, parked Slice 001, added per-task `Task: <slice>-<task>` guidance to `docs/project-rules.md`, and split Task 2 into Slice 002 (renumbering unplanned rows to 003 to 012). Lives in `docs/roadmap.md`, `docs/plans/active/001-core-engine.md`, and `docs/project-rules.md`. Undo: restore PR #17 from `origin/build/001-core-engine-2` and add `1` to `extraReviewRoundSlices` in `scripts/kit.config.json`.
- 2026-12-04, overnight loop launch, **Split PR #1 into Slices 001 and 002 per REV-6 and expanded roadmap to Slices 001 to 011** (head agent). PR #1 (61 files, 12 commits) hit `maxTaskReviewRounds` (4/4) with Neon High approving 0/0 and Astra finding 2 small items (empty vs missing settings file, `reloadSeq` unit test). Rather than overriding review caps, parked Slice 000, closed PR #1 (keeping `origin/build/000-tauri-desktop` on GitHub), and split the Tauri desktop app cleanly into Slice 001 (core engine and provider safety) and Slice 002 (Tauri v2 app shell, Rust backend, and R4.1/R4.2 fixes), followed by Windows CI, keymap upgrades, Eaglesoft onboarding wizard, multi-software PMS profiles, speech/mic hardening, macOS desktop, and full security sweep. Lives in `docs/roadmap.md` and `docs/plans/active/000-foundation.md`. Undo: restore PR #1 from `origin/build/000-tauri-desktop` and add `0` to `extraReviewRoundSlices` in `scripts/kit.config.json`.
- 2026-12-04, overnight loop launch, **25-minute T3 Code scheduled monitor with 3-recovery cap** (head agent). Monitors loop health every 25 minutes, disables itself automatically when the loop stops cleanly or hits a stop condition, and caps unexpected-crash auto-recovery at 3 total. Lives in `docs/decisions/003-loop-monitoring.md` and T3 Code scheduled tasks. Undo: disable or delete the scheduled task in T3 Code.
- 2026-12-04, overnight loop launch, **Claude fast mode builder and dual blind review (Astra + Neon High)** (head agent, per Stephen). Builders launch `claudeAgent` / `claude-opus-5-5` with `fastMode: true`; every code PR gets parallel blind reviews from `codex` / `gpt-6.2-astra` (official receipt) and `antigravity` / `gemini-4-neon` (`thought_level: "high"`). Lives in `AGENTS.md` and `docs/project-rules.md`. Undo: edit `AGENTS.md` and `docs/project-rules.md`.
- 2026-11-24, slice 000, **Eaglesoft refuses 10 to 15 for now** (builder). No public source gives Eaglesoft's key for 10 mm or more, so the profile says `not_set` and PerioKey buzzes instead of guessing. Lives in `profiles/eaglesoft.json`. Undo: set `ten_to_fifteen` to the key found on-site.
- 2026-11-24, slice 000, **Deepgram is the default speech service** (builder). Fast streaming with keyterms, and a training opt-out. Lives in `src/config.ts`. Undo: set `STT_PROVIDER=openai` in `.env` or pick OpenAI in Settings.

## Decided, to apply

Stephen's answers, waiting for an agent to put them into a plan, the roadmap, or a decision file. Deleted once applied.

- None.
