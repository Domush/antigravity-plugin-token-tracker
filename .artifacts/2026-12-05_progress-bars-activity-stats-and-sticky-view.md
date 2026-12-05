# Plan: Progress Bars, Agent Activity Stats, and Sticky Simple/Detailed Toggle

**Date:** 2026-12-05
**Status:** Planned

## Goal

Update the Token Tracker Native Aux Pane dashboard so both main and subagent cards replace circular progress rings with text metric lines featuring inline progress bars underneath each line, add per-agent activity statistics (skills used, tool calls, turns, top 3 tools used with counts, and files read/created/edited), replace the header `Rings`/`Text` toggle with a sticky `Simple`/`Detailed` toggle, highlight the currently viewed (`isCurrent`) main or subagent card instead of showing a `Current` badge, keep both main and subagent cards ordered strictly by creation time so they never jump when switching views or during concurrent updates, make the entire top row of each card clickable, and make `Active Agents` (2m idle window) clickable alongside clock-icon history links (`5m`, `10m`, `20m`, `30m`, `1h`) that include both main and subagent conversations idle within those timespans.

## Architecture & Implementation Phases

### Phase 1 — Backend Activity Stats & Sticky Preferences (`@team-coder`)

1. **`lib/ls-cascade.js`**:
   - Add `extractActivityStats(rawData)` to parse `GetCascadeTrajectorySteps` payloads (`steps` / `response.steps`) into:
     - `skillsUsedCount` (number) & `skillsUsed` (ordered unique skill names extracted from non-error `CORTEX_STEP_TYPE_VIEW_FILE` / `read_file` steps targeting `.../skills/<skill-name>/SKILL.md`, plus `load_skill`/`use_skill` if present)
     - `toolCallsCount` (total tool call steps with resolved tool name; for `call_mcp_tool` with `mcpTool.toolCall.name`, attribute to the underlying MCP tool name)
     - `turnsCount` (count of `CORTEX_STEP_TYPE_PLANNER_RESPONSE` steps)
     - `topTools` (top 3 `{ name, count }` sorted by descending count then ascending name)
     - `filesReadCount`, `filesCreatedCount`, `filesEditedCount` (distinct normalized file paths from non-error/non-canceled read and code-action steps; `createFile === true` vs edit/overwrite)
   - Add `extractCascadeStepTelemetry(rawData)` returning `{ usage: extractLatestModelUsage(rawData), activityStats: extractActivityStats(rawData) }`. Keep `extractLatestModelUsage(rawData)` backward-compatible.

2. **`lib/quota-service.js` & `lib/compaction.js`**:
   - Update `QuotaService` step cache (`cascadeUsageCache`) to store `{ stepCount, fetchedAt, usage, activityStats }`.
   - Add `getCascadeStepTelemetry(conversationId, stepCount = null, forceRefresh = false)` returning `{ usage, activityStats } | null` while preserving `getCascadeUsage(...)` exact return contract (`usage | null`).
   - Add `applyActivityStatsToTreeNode(node, activityStats)` (or attach inside `telemetry-payload.mjs` / `lib/compaction.js`) so tree nodes carry normalized `activityStats` alongside token/cache/compaction metrics.

3. **`lib/dashboard-prefs.js`** (new focused module < 150 lines):
   - Manage persistent dashboard display preferences in `~/.gemini/antigravity/plugin_data/token-tracker/dashboard_prefs.json` (with overridable `prefsPath` / `pluginDataDir` for testing).
   - Valid `displayMode` values: `"simple"` and `"detailed"` (default `"detailed"`).
   - Fail-fast validation on write (`TypeError`/`RangeError`), safe fallback to default on missing/corrupt JSON on read, atomic temp-file write with safe Windows rename fallback.

4. **`sidecars/dashboard/telemetry-payload.mjs` & `sidecars/dashboard/server.mjs`**:
   - In `buildTelemetryPayload`, fetch `getCascadeStepTelemetry` (with graceful fallback to `getCascadeUsage` if a mock only implements `getCascadeUsage`), attach `activityStats` to both main/child tree nodes and top-level payload (`activityStats`), and include `preferences: readDashboardPrefs(...)`.
   - In `server.mjs` (both `SidecarApp` and standalone HTTP server modes), expose `GET /api/preferences` and `POST /api/preferences` to read/persist `{ displayMode }` cleanly with 400 validation on bad input.

### Phase 2 — Dashboard UI: Progress Bars, Stats Section & Sticky Toggle (`@team-coder`)

1. **`sidecars/dashboard/index.html`**:
   - Replace `#tt-sub-mode-btn` (`Subagents: Rings`) with `#tt-detail-mode-btn` (`View: Detailed`), updated accessible title and `aria-pressed`.

2. **`sidecars/dashboard/cards.js` & `sidecars/dashboard/styles.css`**:
   - Remove circular SVG ring rendering (`makeMiniRing`, `makeRingsTrio`, `.rings-trio`, `.sub-rings-row`, `.mini-ring*`) from both main and subagent cards.
   - Update `makeMetricLine` to render a metric header row (`label`, `valueText`, `pctText`) plus a full-width progress bar underneath (`.metric-bar` > `.metric-fill` with health class `ok`/`warn`/`danger` matching Context, Cache, and Compaction thresholds).
   - Add `makeStatsSection(node, className)` rendered when `displayMode === "detailed"` on both main and subagent cards, showing:
     - Turns & Tool Calls counts
     - Files read / created / edited counts
     - Skills used (count + skill badges/names, or `None`)
     - Top 3 tools used with counts (or `None`)
   - Ensure cards stay compact, responsive, theme-aware (light/dark CSS vars), and never overflow in narrow sidecar panes.

3. **`sidecars/dashboard/app.js`**:
   - Replace `subagentDisplayMode` (`graphic`/`text`) with `displayMode` (`detailed`/`simple`).
   - Pass `displayMode` to both `buildMainCard(root, displayMode)` and `buildSubagentCard(sub, displayMode)`.
   - Hydrate `displayMode` from server `preferences` (`GET /api/preferences` / `/api/telemetry`) and `localStorage` fallback; persist clicks via `POST /api/preferences` with revision tracking so in-flight polls never clobber a user toggle.
   - Include `activityStats` in `buildFallbackTreeFromTelemetry`.

### Phase 3 — Documentation & Adversarial Code Audit (`@team-coder` + `@team-auditor`)

- Update `README.md` and `CHANGELOG.md` per repository `AGENTS.md` (end-user friendly, zero historical references, positive framing, targeted edits).
- Run `@team-auditor` single-pass line 1 to EOF audit on all modified/created production and documentation files.

### Phase 4 — Adversarial Testing & Test Audit (`@team-test` + `@team-auditor`)

- Author deterministic unit, boundary, and negative-path tests covering:
  - `extractActivityStats` & `extractCascadeStepTelemetry` (turns, skills from `SKILL.md`, tool calls + MCP unwrapping, top 3 tie-breaking, file read/create/edit deduplication, errored/canceled exclusion, malformed inputs)
  - `QuotaService.getCascadeStepTelemetry` caching and fallback
  - `dashboard-prefs.js` read/write/validation/corruption recovery
  - `telemetry-payload.mjs` and `sidecars/dashboard/server.mjs` `/api/preferences` + `/api/telemetry` integration
  - `cards.js` DOM rendering checks (progress bars on main + subagents, zero rings, Simple hides stats, Detailed renders all stats)
- Audit authored tests with `@team-auditor`.

### Phase 5 — QA Execution, Visual Verification & Plugin Reinstall (`@team-qa` + `@team-planner`)

- Run `npm test` (`Logs/test-results.log`), `node --check`, and `node scripts/audit-gate.js` (`Logs/audit-gate.log`).
- Visually verify the rendered dashboard in standalone mode / browser screenshot capture (`read_file` scrutiny).
- Run `node bin/cli.js install` to deploy updated plugin files locally.
- Save review artifact (`.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view-review.md`) and summary artifact (`.artifacts/2026-12-05_progress-bars-activity-stats-and-sticky-view-summary.md`).

## Edge Cases

- **Opaque `blob:` origin in Antigravity `SafeContentFrame`**: `localStorage` may be ephemeral or unavailable; server-side `dashboard_prefs.json` guarantees stickiness across sessions.
- **Race between user toggle click and 3-second telemetry poll**: Monotonic `prefRevision` ensures an in-flight `/api/telemetry` response fetched before the click never reverts the UI or preference.
- **Early turn before `modelUsage` arrives**: `getCascadeStepTelemetry` still extracts `activityStats` even when `extractLatestModelUsage` returns `null`.
- **Windows vs POSIX file URIs**: Normalize `file:///C:/...` and `c:\...` consistently before counting unique files read/created/edited.
- **Denied/errored tool calls (e.g., pre-tool hooks)**: Exclude `CORTEX_STEP_STATUS_ERROR` and `CORTEX_STEP_STATUS_CANCELED` from file counts and skills used.
- **500-line ceiling**: Keep every modified/created file strictly under 500 lines (`audit-gate.js`).

## Verification Strategy

1. `node scripts/audit-gate.js` -> `GATE VERDICT: PASS` (0 errors, 0 warnings).
2. `node --check` on all modified/created `.js` and `.mjs` files -> exit code 0.
3. `npm test` -> 100% pass, 0 failed, 0 skipped, output logged to `Logs/`.
4. Visual inspection of rendered dashboard in both Simple and Detailed views.
5. `node bin/cli.js install` -> exit code 0.
