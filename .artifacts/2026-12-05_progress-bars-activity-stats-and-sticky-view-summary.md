# Summary: Progress Bars, Activity Stats, Sticky View Toggle, Active Card Highlight & History Filters

**Date:** 2026-12-05
**Plan:** [.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view.md](file:///c:/GitHub/antigravity-plugin-token-tracker/.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view.md)
**Review:** [.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view-review.md](file:///c:/GitHub/antigravity-plugin-token-tracker/.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view-review.md)

---

## Created & Modified Files

### Backend Telemetry, Ordering & Preferences
- `lib/cascade-activity.js` (324 lines, created): Extracted step activity parsing (`extractActivityStats`) and added `extractActiveTaskSteps` to detect active `update_steps` checklists (`currentIndex`, `totalCount`, `currentTitle`, `steps`).
- `lib/ls-cascade.js` (229 lines): Re-exports `extractActivityStats` and `extractActiveTaskSteps`; `parseCascadeStatuses` captures `createdTime`, detects `CASCADE_RUN_STATUS_WAITING*` as `isWaiting: true, isIdle: false`, and sets `isSubagent` strictly from non-self `rootConversationId`/`parentConversationId` or `subagentSpec` (preventing `agentScript`-only or self-rooted main sessions from misclassification).
- `lib/compaction.js` (368 lines): Added `applyActivityStatsToTreeNode` with `sanitizeActiveTask` validation.
- `lib/dashboard-prefs.js` (139 lines, created): Persistent cross-session preference storage (`dashboard_prefs.json`) for `displayMode` (`"detailed"` | `"simple"`) with fail-fast validation and atomic writes.
- `lib/active-status.js` (495 lines): Included `birthtimeMs` in `verifyConfinedRegularFile`, replaced alphabetical comparator with `compareNodesByCreated(a, b)`, and updated `isCascadeSubagentEntry(entry, conversationId)` for self-root exclusion.
- `lib/agent-history.js` (265 lines, created): Added `IDLE_WINDOW_OPTIONS` (`2m`, `5m`, `10m`, `20m`, `30m`, `1h`), `resolveIdleWindowConfig`, `hasWaitingTrailingStep` (SQLite trailing `steps.status = 9` check), and `collectCandidateConversationIds` (prioritizing active/waiting conversations before recent idle entries).
- `lib/agent-tree.js` (463 lines): Integrated `collectCandidateConversationIds`, `hasWaitingTrailingStep`, `includeIdleMain`, `createdAt` resolution, `compareNodesByCreated` for both main sessions (`roots`) and subagents (`root.children`), and guaranteed retention for waiting agents (`runState === "waiting"`).

### Sidecar Server & Dashboard UI
- `sidecars/dashboard/telemetry-payload.mjs` (271 lines): Attaches `activityStats` (including `activeTask`), `preferences`, `isWaitingForUser` (`runState = "waiting", isActive = true`), and resolved `idleWindow`.
- `sidecars/dashboard/server.mjs` (404 lines): Exposed `GET`/`POST /api/preferences` and `idleWindow` query/body validation across both `SidecarApp` and standalone HTTP modes; updated fallback version string to `"1.1.3"`.
- `sidecars/dashboard/index.html` (117 lines): Replaced header mode toggle with `#tt-detail-mode-btn` (`View: Detailed`) and made `Active Agents` (`2m`) clickable alongside clock-icon `5m`, `10m`, `20m`, `30m`, and `1h` history buttons.
- `sidecars/dashboard/cards.js` (478 lines): Removed circular SVG progress rings; added inline `4px` progress bars under `Context`, `Cache`, and `Compaction` lines on all cards; always renders `.agent-stats` (`Activity`, `Files`, `Skills`) on main cards while moving `Top Tools` to full-width `.card-footer-tools` (hidden in `Simple` mode); wrapped stat numbers in `<strong class="stat-num">`; wrapped top two rows in full-width `.card-header-btn` (`'switch to <name>'` tooltip); added upper-right `.step-badge` with full step-list tooltip; phase-synced `.status-spin`; applied deterministic `--badge-accent` / `.badge-tinted` colors across role, skill, and tool badges.
- `sidecars/dashboard/styles.css` (488 lines): Styled `4px` `.metric-bar` + `14px` `.metric-line`, responsive 2-column `.has-stats` card layout (`@container (min-width: 400px)`), `.card-footer-tools`, `.step-badge`, gold `.is-current` highlights (`--tt-gold`), lighter dark-mode `--tt-accent-text`, softened `--tt-badge-*` and `.badge-tinted` (`8%` bg / `20%` border / `32%` text mix), bold `.stat-num` + larger stats typography (`11.5px`/`11px`/`10.5px`/`10px`), `.card-header-btn` neutral hover, increased title font sizes (`13px`/`12px`), continuous `.status-spin` (including reduced-motion support), and `.agent-window-nav`/`.window-link`/`.history-clock-svg`.
- `sidecars/dashboard/app.js` (346 lines): Implemented race-safe `displayMode` hydration/persistence (`prefRevision` + `/api/preferences`) and `idleWindow` filter state/polling (`idleWindowRevision`).

### Documentation, Version Bump (`1.2.0`), Tests & Local Plugin Sync
- `package.json` (64 lines), `plugin.json` (18 lines), `bin/cli.js` (412 lines), `injector/install.js` (378 lines), `mcp/server.js` (353 lines), `sidecars/dashboard/server.mjs` (404 lines): Bumped version and fallback strings to `1.2.0`.
- `README.md` (137 lines) & `CHANGELOG.md` (55 lines): Updated Native Aux Pane feature descriptions, aligned CLI `--version` example (`v1.2.0`), and promoted release notes under `## [1.2.0] - 2026-12-05`.
- `tests/test_cli.js` (384 lines): Updated `getPackageVersion` fallback assertion to `1.2.0`.
- `tests/test_agent_tree.js` (493 lines): Updated creation-order main & subagent tests, `maxScan` newest-idle test, `includeIdleMain` tests, and waiting main-agent / self-root `agentScript` retention tests.
- `tests/test_dashboard_activity.js` (449 lines, created): Suite 10 (`Dashboard Activity`) covering `ls-cascade`, `cascade-activity` (`extractActiveTaskSteps`), `compaction` (`sanitizeActiveTask`), `quota-service`, `dashboard-prefs`, `agent-history`, `telemetry-payload`, and standalone `server.mjs` HTTP routes.
- `tests/test_dashboard_cards.js` (419 lines, created) & `tests/run-all.js` (260 lines): Suite 11 (`Dashboard Cards`) covering `.card-header-btn`, always-visible main stats, `<strong class="stat-num">`, `.card-footer-tools`, `.step-badge`, `.status-spin`, `metric-bar`, `.is-current`, and deterministic badge tinting.
- Synced updated plugin files to `C:\Users\domus\.gemini\config\plugins\domush--token-tracker`.

---

## Verification

- **`npm test`:** **97 passed, 0 failed, 0 skipped** across all 11 suites (`Logs/test-results.log`).
- **`node --check`:** Exit code `0` across all 16 modified/created JS/MJS files.
- **`node scripts/audit-gate.js`:** **GATE VERDICT: PASS** across all 53 project files (`Logs/audit-gate.log`).
- **Visual Inspection:** Verified rendered dashboard UI at 420x760 (`final_step_10.png`) and 560x760 (`final_step_18.png`, `final_step_30.png`, `final_step_36.png`) across 2-column layout, full-width Top Tools footer, active step badge, gold highlight, lighter blue text, uniform 4px bars, deterministic badge tinting with softened backgrounds/borders, bold stat numbers, `Simple`/`Detailed` toggle, and `Active Agents`/`10m` filter switching.
