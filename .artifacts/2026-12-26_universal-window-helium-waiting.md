# Plan: Universal Time Window, Gemini Helium Support & Waiting State Styling

**Date:** 2026-12-26
**Target Version:** `1.6.0`

## 1. Goal

1. **Universal History Window (`idleWindow`):** Persist the selected time window (`2m` / `5m` / `10m` / `20m` / `30m` / `1h`) globally alongside `displayMode` so switching to a conversation where Token Tracker was not previously open preserves the user's chosen window instead of resetting to `2m`.
2. **Helium & Latest Models:** Add support for `Gemini Helium`, `Gemini 4 Helium`, `Gemini Hydrogen`/`Neon`/`Carbon`/`Argon` unversioned aliases, and `minimal`/`extra`/`extra-high` thinking-level variants across the model catalog, lookup helpers, and binary/text detector.
3. **Distinct Waiting State (Detection + Light Brown Styling):** Fix live waiting-state staleness in step telemetry caching, detect numeric `9` (`CORTEX_STEP_STATUS_WAITING`) in step payloads, surface `waiting` in subagent status formatting, and add dedicated light-brown CSS tokens (`--tt-waiting`) so waiting cards are unmistakably distinct from gray idle cards.

## 2. Implementation Phases

### Phase 1: Universal `idleWindow` Persistence
- `lib/dashboard-prefs.js`: Extend `DEFAULT_DASHBOARD_PREFS` with `idleWindow: "2m"`, add `VALID_IDLE_WINDOWS` and `validateIdleWindow`, read legacy files missing `idleWindow` cleanly as `"2m"`, and support partial updates in `writeDashboardPrefs` (merging with persisted state on disk while rejecting invalid types/values and empty/unknown updates).
- `sidecars/dashboard/server.mjs`: Update `GET/POST /api/preferences` (both Sidecar SDK and standalone HTTP paths) to persist `displayMode` and/or `idleWindow`. Allow `parseTelemetryRequestOptions` to return `idleWindow: null` when omitted so `buildTelemetryPayload` falls back to persisted `prefs.idleWindow`.
- `sidecars/dashboard/telemetry-payload.mjs`: Read `prefs = readDashboardPrefs(prefsPath)` before resolving `idleWindow`; when `idleWindow` is `null`/`undefined`/`""`, default to `prefs.idleWindow`.
- `sidecars/dashboard/app.js`: Persist `idleWindow` in `localStorage` (`tt-idle-window`) and via `POST /api/preferences`; hydrate both `displayMode` and `idleWindow` via `GET /api/preferences` and telemetry responses with revision and in-flight-save guards so a stale GET never reverts a user click. Omit `?idleWindow=` on the initial pre-hydration fetch when no local value is saved, and trigger an immediate re-fetch if server hydration updates `idleWindow`.

### Phase 2: Gemini Helium & Latest Model Variants
- `lib/model-catalog.js`: Add `gemini-4-helium` and `gemini-helium` (plus unversioned `gemini-hydrogen`, `gemini-argon`, `gemini-carbon`, `gemini-neon`) with `minimal`, `low`, `medium`, `high`, `xhigh`, `extra`, `extra-high`, `sonar`, `orchestrator`, and `tiered-*` variants, plus short alias `helium`. Add `minimal`/`extra`/`extra-high` to Gemini 4 element models.
- `lib/models.js`: Include `helium` in `getModelContextWindow` and `getModelCompactionThreshold` fuzzy matchers.
- `lib/model-detector.js`: Update Gemini element regexes to match optional `4` (`gemini-(?:4-)?...` / `Gemini\s+(?:4\s+)?...`), include `helium`/`Helium`, and recognize `minimal`/`extra`/`extra-high` suffixes.

### Phase 3: Waiting State Detection & Light Brown Theme
- `lib/quota-service.js`: Bound `stepCount` cache hits by `DEFAULT_USAGE_CACHE_TTL_MS` (3s) so `isWaitingForUser` updates promptly when waiting state flips without incrementing `stepCount`.
- `lib/ls-cascade.js`: Accept numeric `9` in addition to `"CORTEX_STEP_STATUS_WAITING"` inside `extractStepExecutionState`.
- `sidecars/dashboard/telemetry-payload.mjs`: When live step telemetry explicitly reports `usage.isWaitingForUser === false` and `!cascadeEntry?.isWaiting`, clear a stale SQLite-only `"waiting"` state.
- `lib/subagent-tracker.js` & `mcp/format.js`: Propagate `runState` (`"error" | "waiting" | "running" | "idle"`) on subagent entries and render `"waiting"` in Markdown output.
- `sidecars/dashboard/base.css` & `sidecars/dashboard/styles.css`: Add `--tt-waiting: #c49a6c` and `--tt-waiting-text`, switch `.state-waiting` cards and `.status-waiting` indicators to light brown with subtle light-brown background tinting on tinted waiting cards.

### Phase 4: Tests, Version & Docs
- Update `tests/test_dashboard_activity.js`, `tests/test_dashboard_cards.js`, `tests/test_dashboard_fixes.js`, `tests/test_models.js`, `tests/test_conversation_tracker.js`, `tests/test_quota_service.js` as needed.
- Bump version to `1.6.0` in `package.json` and `plugin.json`; update `README.md` and `CHANGELOG.md`.

## 3. Edge Cases

- Existing `dashboard_prefs.json` files containing only `{ "displayMode": "simple" }` migrate transparently to `{ displayMode: "simple", idleWindow: "2m" }`.
- Invalid `POST /api/preferences` payloads (`{}`, bad `displayMode`, bad `idleWindow`, wrong types) fail fast with HTTP 400.
- Rapid click on `10m` while an earlier telemetry or preference request is in flight must not revert to `2m` or `5m`.
- `cards.js` remains untouched (under 500-line ceiling); all modified source files remain under 500 lines.

## 4. Verification Strategy

- `npm test` (logged to `Logs/test-results.log`)
- `node scripts/audit-gate.js` (logged to `Logs/audit-gate.log`)
- Verify all modified files pass zero-warning checks and remain under 500 lines.
