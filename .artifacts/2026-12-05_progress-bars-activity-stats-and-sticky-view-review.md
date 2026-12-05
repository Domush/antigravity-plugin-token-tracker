# Review: Progress Bars, Activity Stats, Sticky View Toggle, Active Highlight & History Filters

**Date:** 2026-12-05
**Plan:** [.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view.md](file:///c:/GitHub/antigravity-plugin-token-tracker/.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view.md)
**Outcome:** Approved (`VERDICT: PASS` across all final audit and QA gates)

## Audit Findings & Resolutions

1. **[DEF-01] [P1 -> Resolved] `lib/ls-cascade.js:387-392` — Double `toSlashNormalizedPath` Execution:**
   - **Finding:** `extractActivityStats` invoked `toSlashNormalizedPath(rawReadPath)` and then passed `rawReadPath` into `normalizeFilePathForDedupe`, executing slash/URI normalization twice per read step.
   - **Resolution:** Extracted `dedupeNormalizedSlashPath(slashPath)` (`lib/ls-cascade.js:303-306`) and passed `slashPath` directly in `isReadStep` (`lib/ls-cascade.js:395-401`). Verified fixed in subsequent `@team-auditor` pass (`2a1784f5-497a-4839-a26b-7c89515febed`).

2. **[DEF-02] [P0 -> Resolved] `tests/test_dashboard_activity.js:111-136` — `startStandaloneServer` Lifecycle & Teardown Symmetry:**
   - **Finding:** `startStandaloneServer` could leave an orphaned `server.mjs` child process if the 5000 ms bind timeout fired or if `stop()` timed out at 2000 ms, and lacked startup `error`/`exit` listeners.
   - **Resolution:** Added startup `error` and `exit` listeners with listener cleanup on settlement, `child.kill("SIGKILL")` prior to rejecting on bind timeout, and `SIGKILL` escalation in `stop()` (`tests/test_dashboard_activity.js:106-161`). Verified fixed in fresh `@team-auditor` pass (`8fc2c609-4ceb-4925-91d6-ce0f042fe0bb`).

3. **[DEF-03] [P1 -> Resolved] `tests/test_agent_tree.js:251` — Stale Symbol Name in Test Description:**
   - **Finding:** Test description still referenced `compareSubagentNodes` after replacing it with `compareNodesByCreated`.
   - **Resolution:** Updated test title at `tests/test_agent_tree.js:251` to `compareNodesByCreated`. Verified fixed in `8fc2c609-4ceb-4925-91d6-ce0f042fe0bb`.

4. **[DEF-04] [P1 -> Resolved] `README.md:27` — Creation-Order Coverage Scope:**
   - **Finding:** `README.md:27` initially stated creation-ordered main sessions before subagents were also switched to creation-time ordering.
   - **Resolution:** Updated `README.md:27` to `creation-ordered main sessions and subagents for stable navigation`. Verified fixed in `8fc2c609-4ceb-4925-91d6-ce0f042fe0bb`.

5. **[DEF-05] [P1 -> Resolved] `lib/compaction.js:308-309` — `sanitizeActiveTask` Active-Step Guard:**
   - **Finding:** `sanitizeActiveTask` accepted a valid `currentIndex` without confirming at least one step had `"in_progress"` or `"pending"` status.
   - **Resolution:** Added `if (!steps.some((s) => s.status === "in_progress" || s.status === "pending")) return null;` at `lib/compaction.js:309`.

6. **[INFO] `README.md:59` (Non-blocking Pre-existing):**
   - CLI `--version` example displays `v1.1.2` while `package.json` and `plugin.json` are `1.1.3`; left untouched per `AGENTS.md` targeted-changes policy.

## Verification & Visual Scrutiny Summary

- **Full Test Suite (`npm test`):** **97 passed, 0 failed, 0 skipped** across all 11 suites (`Logs/test-results.log`).
- **Static Audit Gate (`node scripts/audit-gate.js`):** **GATE VERDICT: PASS** across all 53 project files (`0` errors, `0` warnings; `Logs/audit-gate.log`).
- **Visual Verification:** Inspected rendered standalone dashboard at 420x760 (`final_step_10.png`) and 560x760 (`final_step_18.png`, `final_step_30.png`): inline `4px` progress bars align uniformly under Context, Cache, and Compaction with zero circular rings; active card uses gold `.is-current` highlight without a `'Current'` badge; wide cards render a 2-column body (metrics + always-visible main card stats) with a full-width Top Tools footer (hidden in Simple mode); upper-right `.step-badge` renders active task step + full checklist tooltip; full 2-row `.card-header-btn` shows `'switch to <name>'` tooltip with neutral hover tint; role, skill, and tool badges render deterministic per-label colors across all cards; clickable `Active Agents` and clock-icon `5m`/`10m`/`20m`/`30m`/`1h` filters toggle timespans cleanly.

## Recommended Next Steps

- Tag/release `v1.2.0` (updating `package.json`, `plugin.json`, `CHANGELOG.md` `[Unreleased]` heading, and `README.md:59`) when ready to publish.
- Reload or reopen the Token Tracker Aux Pane in Antigravity to verify the updated sidecar UI inside a live session.
