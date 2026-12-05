# 003: Scheduled Loop Monitoring and Recovery Watchdog

- **Status:** accepted
- **Date:** 2026-12-04
- **Decided by:** Head agent (per Stephen's request on 2026-12-04, reversible; pending Stephen's review)

## Decision

Run a T3 Code scheduled monitoring task (`schedule_task`, interval 25 minutes, `freshSession: true`) that inspects loop health (`node scripts/check-plans.mjs --status`, `t3_thread_list`, `docs/awaiting-decisions.md` from `origin/main`, and open PRs) and self-disables as soon as any stop condition holds. If an active loop thread dies unexpectedly without hitting a stop condition and with no other loop thread running, the monitor may launch a fresh recovery loop thread, capped strictly at 3 auto-recoveries total.

## Options

- **Option A:** Unmonitored thread chain only (`docs/agents/loop.md` default); zero monitor overhead, but if one head agent thread crashes or stops silently overnight, the entire overnight run stalls until morning.
- **Option B (chosen):** 25-minute fresh-session T3 Code scheduled monitor with strict stop-condition checks and a hard cap of 3 total auto-recoveries; keeps overnight work moving if a thread dies unexpectedly while guaranteeing bounded token spend and automatic shutdown when work completes or blocks.

## Reason

Stephen asked for an overnight loop plus a way to monitor it so PerioKey finishes everything needed to be installable across Eaglesoft and other dental software. A lightweight 25-minute monitor checks stop conditions first on every tick:

1. If `docs/awaiting-decisions.md` on `origin/main` starts with `Status: loop stopped`, or every non-Stephen-blocked slice (Slices 001 through 009) is `done`, or any stop condition in `docs/agents/loop.md` holds (model unavailable, broken merge/slot script, Stephen wrote "stop the loop", or everything left is blocked on Stephen): the monitor disables itself (`schedule_task` with `enabled: false`) and writes a concise summary.
2. If a PerioKey loop head agent thread is currently `running` (or `waiting` on an active delegated builder/reviewer): the monitor does nothing and ends cleanly with a one-line status log.
3. If no loop thread is running, no stop condition holds, and work remains: the monitor checks how many recoveries it has already performed in its thread history. If fewer than 3, it launches a fresh loop head agent thread in its own worktree (`origin/main`, `startFromOrigin: true`, `antigravity` / `gemini-4-neon`, `thought_level: "high"`), confirms it is running, and logs the recovery count (e.g., `Recovery 1/3`). If 3 recoveries have already been used, it stops, writes a clear note, and disables itself (`enabled: false`).

## What would change our mind

If the monitor triggers 3 auto-recoveries in a single night (meaning an underlying blocker is repeatedly killing threads) or triggers a false recovery while a loop thread is actively working, disable the scheduled task immediately and investigate the root cause before re-enabling. Undo at any time: disable or delete the scheduled task in T3 Code (`delete_scheduled_task` or `schedule_task` with `enabled: false`).

## Stopped

Stopped cleanly on 2026-12-05 under stop condition #2 once Slice 013 merged and closed (all automated slices 002 through 009 and 011 through 013 are `done`; only Stephen-blocked Slices 014 and 015 remain). Scheduled monitor task is disabled (`enabled: false`).
