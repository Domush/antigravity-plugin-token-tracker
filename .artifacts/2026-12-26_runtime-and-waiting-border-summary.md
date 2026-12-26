# Summary: Agent Run-Time Indicator & Darker Brown Waiting Border

## Changes Made

### Created Files
- [run-timer.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/run-timer.js):
  - Added `parseValidTimestampMs(value)` and `isActiveRunState(runState)` (`running` and `waiting` both count as active run-time).
  - Added `extractActiveRunStartAt(rawData)` to inspect `GetCascadeTrajectorySteps` backwards and locate the start of the active run since the last completed turn boundary (`PLANNER_RESPONSE` done / `completedAt` or `ASK_QUESTION` with a different `executionId`). `CORTEX_STEP_TYPE_SYSTEM_MESSAGE` wakeups (timers, background tasks, subagent completions) and mid-run user inputs do not reset run-time.
  - Added `RunTimerTracker` to track per-conversation `runningSinceAt` across polls, preserving the start time across `running <-> waiting` transitions, clearing it on `idle`/`question`/`error`, ignoring stale pre-idle step timestamps when resuming, and capping stored entries with idle-first pruning.
- [test_run_timer.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_run_timer.js):
  - Added 6 unit/integration tests covering timestamp parsing, step boundary extraction, `RunTimerTracker` transitions/pruning/validation, `buildTelemetryPayload` integration, `formatRunElapsed` vs `formatIdleElapsed`, `.status-run-time` rendering, and CSS waiting border/timer styles.

### Modified Files
- [ls-cascade.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/ls-cascade.js): Exported `extractActiveRunStartAt` and included `activeRunStartAt` in `extractCascadeStepTelemetry`.
- [telemetry-payload.mjs](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/telemetry-payload.mjs): Added optional `runTimerTracker` (defaulting to a module singleton) and `nowMs` parameters, attaching `runningSinceAt` to every agent tree node and the top-level payload after final `runState` resolution.
- [base.css](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/base.css): Darkened `--tt-waiting` from `#c8945e` to `#6b3a1f` for the waiting/timer border and set `--tt-waiting-text` to `color-mix(in srgb, #b57952 75%, var(--tt-fg))` so the clock icon and run-time text stay bright, warm brown, and legible on both dark and light themes (`6.88:1` / `5.64:1` contrast).
- [styles.css](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/styles.css): Shared tabular numeric styling between `.status-idle-time` and `.status-run-time`.
- [cards.js](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/cards.js): Added shared `formatElapsed(timestampValue, showSeconds)` helper, exported `formatRunElapsed` (showing `${diffSec}s` below 60s while `formatIdleElapsed` keeps `<1m`), and rendered `<span class="status-run-time" data-running-since="...">` plus updated `.status-ind` tooltips for `running` and `waiting` states.
- [app.js](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/app.js): Passed `runningSinceAt` into fallback tree nodes and added a recursive 1-second `setTimeout` ticker (`refreshRunTimers` / `scheduleRunTimerTick`) updating visible `.status-run-time` elements and their parent `.status-ind` titles in place without replacing card DOM buttons. Consolidated vertical formatting to remain under the 500-line ceiling (478 lines).
- [run-all.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/run-all.js): Registered Suite 15 (`test_run_timer.js`).
- [test_dashboard_cards.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_dashboard_cards.js): Updated `--tt-waiting` regex assertion to `#6b3a1f`.
- [test_dashboard_activity.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_dashboard_activity.js): Updated `extractCascadeStepTelemetry` deep equality assertion to include `activeRunStartAt: null`.
- [README.md](file:///c:/GitHub/antigravity-plugin-token-tracker/README.md) & [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-token-tracker/CHANGELOG.md): Documented the live run-time counter, darker brown waiting border, and Marketplace-prefixed CLI detection.
- [cli-cleanup.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/cli-cleanup.js): Added generic `findMarketplacePluginDirs(pluginsRootDir, pluginNames)` to detect `<publisher>--token-tracker` and `<publisher>--antigravity-plugin-token-tracker` directories/symlinks without hardcoding publisher names or mutating them.
- [cli.js](file:///c:/GitHub/antigravity-plugin-token-tracker/bin/cli.js): Added `--force` / `-f` flag; `install` detects existing Marketplace-managed installs and blocks duplicate standalone installs unless `--force` is passed; `uninstall` leaves Marketplace-managed copies untouched and instructs users to manage them via the Antigravity Plugins Manager.
- [test_cli.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_cli.js): Updated `parseCliArgs` flag expectation and added 3 tests for `findMarketplacePluginDirs`, duplicate-install blocking / `--force` / non-destructive `uninstall`, and `--force` / `-f` parsing.

## Verification
- `npm test` (logged to `Logs/test-run.log`): **121 passed, 0 failed** across all 15 suites.
- `node scripts/audit-gate.js -f ...` (11 modified/created source and test files): **0 errors, 0 warnings (`GATE VERDICT: PASS`)**.
- All modified source files remain under the 500-line ceiling (`run-timer.js`: 273, `ls-cascade.js`: 272, `telemetry-payload.mjs`: 326, `cards.js`: 498, `app.js`: 478, `base.css`: 190, `styles.css`: 461).
