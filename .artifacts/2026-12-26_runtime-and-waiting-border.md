# Plan: Agent Run-Time Indicator & Darker Brown Waiting Border

## Goal
1. Display a live **run-time** duration next to the status icon whenever an agent is `running` or `waiting` (counting waiting/timer/background task time continuously as running time since the agent was last idle).
2. Format run-time using actual seconds (`0s`, `12s`, `59s`) below one minute instead of `<1m`, while keeping `<1m` for idle-time.
3. Update the `waiting` (timer/background task) left border color from `#c8945e` to a darker brown (`#6b3a1f`) so it is visually distinct from `question`'s amber (`#f59e0b`).

## Design & Architecture

### 1. Run-Time Start Resolution (`lib/run-timer.js`)
- `extractActiveRunStartAt(rawData)`: scans `GetCascadeTrajectorySteps` backwards to determine when the current active run began:
  - Walks past `CORTEX_STEP_TYPE_SYSTEM_MESSAGE` wakeups (subagent completions, timers, background tasks), tool calls, planner responses, checkpoints, and mid-run user inputs.
  - Stops at a `CORTEX_STEP_TYPE_USER_INPUT` that follows a completed turn boundary (`PLANNER_RESPONSE` with `DONE` status or `completedAt`, or `ASK_QUESTION` / `ask_question`) with a different `executionId`, returning that `USER_INPUT` timestamp (`startedAt || createdAt`).
  - Falls back to the earliest valid step timestamp if no prior idle boundary exists (e.g., subagents or single-run sessions).
- `RunTimerTracker`: stateful per-conversation tracker shared across sidecar polls:
  - Treats `running` and `waiting` as continuously active; preserves `activeSinceMs` across `running <-> waiting` transitions.
  - Clears `activeSinceMs` and records `lastIdleMs` when state becomes `idle`, `error`, or `question`.
  - Seeds from `stepRunStartAt` only when valid and not older than `lastIdleMs`; otherwise falls back to `fallbackStartAt` or `nowMs`.
  - Bounds memory by pruning stale idle entries when exceeding 500 tracked conversations.

### 2. Telemetry Wiring
- `lib/ls-cascade.js`: export `extractActiveRunStartAt` and include `activeRunStartAt` in `extractCascadeStepTelemetry(rawData)` without altering `extractLatestModelUsage`.
- `sidecars/dashboard/telemetry-payload.mjs`: accept optional `runTimerTracker` (defaulting to a module-level singleton) and attach `runningSinceAt` (ISO string or `null`) on every tree node and top-level payload after final `runState` resolution.

### 3. Dashboard UI & Styling
- `sidecars/dashboard/base.css`: change `--tt-waiting` from `#c8945e` to `#6b3a1f` and set `--tt-waiting-text` to `color-mix(in srgb, var(--tt-waiting) 68%, var(--tt-fg))` for legible dark- and light-theme contrast.
- `sidecars/dashboard/styles.css`: share tabular numeric styling across `.status-idle-time` and `.status-run-time`.
- `sidecars/dashboard/cards.js`: add shared `formatElapsed(timestampValue, showSeconds)`, export `formatRunElapsed`, preserve `<1m` in `formatIdleElapsed`, and render `<span class="status-run-time" data-running-since="...">` plus updated `.status-ind` tooltip on `running` and `waiting` cards when `runningSinceAt` is available.
- `sidecars/dashboard/app.js`: pass `runningSinceAt` in fallback tree construction and schedule a lightweight recursive `setTimeout` (1s) updating visible `.status-run-time` elements and their parent `.status-ind` titles in place (zero DOM replacement, preserves click stability). Keep `cards.js` and `app.js` under the 500-line ceiling.

## Edge Cases
- Existing `running`/`waiting` agents after dashboard restart seed accurately from step history (`extractActiveRunStartAt`) rather than resetting to `0s`.
- Timer/subagent wakeups (`CORTEX_STEP_TYPE_SYSTEM_MESSAGE`) do not reset run-time.
- `running -> waiting -> running` transitions preserve the original `runningSinceAt`.
- `idle -> running` ignores any stale pre-idle step timestamp before `lastIdleMs`.
- Missing `runningSinceAt` keeps exact default indicator titles (`"Processing"`, `"Waiting on timer or background task"`) with no stray span.
- Idle-time keeps `<1m` under 60s.
- Invalid/non-string/NaN timestamps return `""` safely.

## Verification Strategy
- Add `tests/test_run_timer.js` and register it in `tests/run-all.js`.
- Update `tests/test_dashboard_cards.js` for `formatRunElapsed`, `.status-run-time`, and `--tt-waiting: #6b3a1f`.
- Update `tests/test_dashboard_fixes.js` to confirm in-place run-time ticking preserves `card-header-btn` DOM identity.
- Run `npm test` (logging to `Logs/test-run.log`) and `node scripts/audit-gate.js` on all modified/created files.
- Update `README.md` and `CHANGELOG.md` to match current behavior.
