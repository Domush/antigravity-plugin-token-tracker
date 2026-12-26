# Summary: Waiting & Timer State Detection Fix (v1.6.1)

## Root Cause
1. Antigravity's `GetAllCascadeTrajectories` reports `status: "CASCADE_RUN_STATUS_IDLE"` even when a conversation is paused waiting on a `schedule` timer, background command, or running subagent — signaling the wait via `notFullyIdle: true`, `backgroundTaskCount > 0`, and `hasRunningSubagents: true`.
2. In `GetCascadeTrajectorySteps` and SQLite `steps`, an active `schedule` timer stays at `status = "CORTEX_STEP_STATUS_RUNNING"` (`2`) with non-empty `task_details` and `metadata.toolCall.name = "schedule"` rather than `status = 9` (`CORTEX_STEP_STATUS_WAITING`).
3. Previously, Token Tracker only checked `status.includes("WAITING")` and `status = 9`, causing waiting sessions and timer-paused sessions to render as `idle` (gray).

## Modified Files
- [ls-cascade.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/ls-cascade.js)
- [agent-history.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/agent-history.js)
- [agent-tree.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/agent-tree.js)
- [telemetry-payload.mjs](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/telemetry-payload.mjs)
- [base.css](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/base.css)
- [styles.css](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/styles.css)
- [test_waiting_state.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_waiting_state.js)
- [test_dashboard_cards.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_dashboard_cards.js)
- [run-all.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/run-all.js)
- [package.json](file:///c:/GitHub/antigravity-plugin-token-tracker/package.json)
- [plugin.json](file:///c:/GitHub/antigravity-plugin-token-tracker/plugin.json)
- [README.md](file:///c:/GitHub/antigravity-plugin-token-tracker/README.md)
- [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-token-tracker/CHANGELOG.md)

## Implemented Behavior
1. **Language Server Waiting Flags (`lib/ls-cascade.js`):** Updated `parseCascadeStatuses` so non-running cascades with `notFullyIdle === true`, `backgroundTaskCount > 0`, or `hasRunningSubagents === true` resolve to `isWaiting: true` (`isIdle: false`).
2. **Active Timer Detection (`lib/ls-cascade.js`, `lib/agent-history.js`, `lib/agent-tree.js`, `sidecars/dashboard/telemetry-payload.mjs`):**
   - `extractStepExecutionState` / `extractLatestModelUsage` detect running `schedule` timer steps (`status === "CORTEX_STEP_STATUS_RUNNING"` or `2`) across the full step history (`hasActiveTimer: true`).
   - Added `probeWaitingStepState(dbPath)` in `lib/agent-history.js` checking trailing `status = 9` steps and active SQLite `status = 2` `schedule` timer steps (non-empty `task_details` plus `schedule` + `DurationSeconds`/`CronExpression` metadata), preserving `hasWaitingTrailingStep` compatibility.
   - `agent-tree.js` and `telemetry-payload.mjs` mark non-running cascades with active timers or pending background flags as `runState: "waiting"` / `isActive: true`, while keeping actively executing turns as `"running"` and never prematurely clearing legitimate waiting states.
3. **Distinct 5-State Status Model (`question` vs `waiting` vs `idle`), Icons & Top Active Border (`lib/ls-cascade.js`, `lib/agent-history.js`, `lib/agent-tree.js`, `lib/subagent-tracker.js`, `mcp/format.js`, `sidecars/dashboard/telemetry-payload.mjs`, `sidecars/dashboard/app.js`, `sidecars/dashboard/base.css`, `sidecars/dashboard/styles.css`, `sidecars/dashboard/cards.js`):**
   - `question`: amber (`--tt-warning`) with `?` circle icon solely for `ask_question` / user approval prompts (`CASCADE_RUN_STATUS_WAITING`, `status = 9`, or trailing running `ask_question` steps).
   - `waiting`: light brown (`--tt-waiting: #c8945e`) left status border (and matching top border when selected) with clock circle icon for active `schedule` timers, background tasks, and running child subagents — leaving each card's normal background and outer thin border unchanged.
   - `idle`: gray (`--tt-muted`) with stop-circle icon and elapsed duration.
   - `running` (blue spinner) and `error` (red `!` circle) unchanged; selected card (`.is-current`) now uses a thick `4px` top border matching `--card-status-border`.
4. **Live Sync & Release Prep:** Kept at `1.6.1` and synced runtime files directly to `C:\Users\domus\.gemini\config\plugins\domush--token-tracker`.

## Verification
- `npm test`: **115 passed, 0 failed** (log: [test-results.log](file:///c:/GitHub/antigravity-plugin-token-tracker/Logs/test-results.log)).
- `node scripts/audit-gate.js`: **GATE VERDICT: PASS** (0 errors, 0 warnings; log: [audit-gate.log](file:///c:/GitHub/antigravity-plugin-token-tracker/Logs/audit-gate.log)).
- Live telemetry check confirmed `f667a958` and `efd7b5c4` resolve to `runState: "waiting"`, `isActive: true`, while active turns remain `"running"` and finished subagents remain `"idle"`.
