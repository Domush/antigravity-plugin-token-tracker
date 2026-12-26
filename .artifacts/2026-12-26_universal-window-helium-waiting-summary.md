# Summary: Universal Time Window, Gemini Helium Support & Waiting State Styling (v1.6.0)

## Modified Files
- [dashboard-prefs.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/dashboard-prefs.js)
- [server.mjs](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/server.mjs)
- [telemetry-payload.mjs](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/telemetry-payload.mjs)
- [app.js](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/app.js)
- [model-catalog.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/model-catalog.js)
- [models.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/models.js)
- [model-detector.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/model-detector.js)
- [quota-service.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/quota-service.js)
- [ls-cascade.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/ls-cascade.js)
- [subagent-tracker.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/subagent-tracker.js)
- [format.js](file:///c:/GitHub/antigravity-plugin-token-tracker/mcp/format.js)
- [base.css](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/base.css)
- [styles.css](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/styles.css)
- [test_dashboard_activity.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_dashboard_activity.js)
- [test_dashboard_cards.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_dashboard_cards.js)
- [test_models.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_models.js)
- [test_conversation_tracker.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_conversation_tracker.js)
- [package.json](file:///c:/GitHub/antigravity-plugin-token-tracker/package.json)
- [plugin.json](file:///c:/GitHub/antigravity-plugin-token-tracker/plugin.json)
- [README.md](file:///c:/GitHub/antigravity-plugin-token-tracker/README.md)
- [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-token-tracker/CHANGELOG.md)

## Implemented Behavior
1. **Universal History Window (`idleWindow`):**
   - Persisted `idleWindow` (`2m`, `5m`, `10m`, `20m`, `30m`, `1h`) alongside `displayMode` in `dashboard_prefs.json` via `lib/dashboard-prefs.js`, supporting seamless migration of older preference files missing `idleWindow` and atomic partial updates.
   - Updated `GET/POST /api/preferences` (both Sidecar SDK and standalone HTTP servers) and `buildTelemetryPayload()` so omitted `idleWindow` queries automatically honor the global persisted preference.
   - Updated `sidecars/dashboard/app.js` to cache `idleWindow` in `localStorage`, hydrate from `/api/preferences` and telemetry responses, omit `?idleWindow=` on initial uncached loads so new conversation panes open directly on the universal window, and guard preference updates with revision and in-flight-save counters.
2. **Gemini Helium & Latest Model Variants:**
   - Added `gemini-4-helium`, `gemini-helium`, unversioned `gemini-hydrogen`/`gemini-argon`/`gemini-carbon`/`gemini-neon`, short alias `helium`, and `minimal`/`extra`/`extra-high` thinking-level variants in `lib/model-catalog.js` (1M context, 512k compaction limit).
   - Updated fuzzy matchers in `lib/models.js` and extraction regexes in `lib/model-detector.js` to recognize optional `4` prefixes, Helium, and new thinking-level suffixes.
3. **Distinct Waiting State (Detection + Light-Brown Styling):**
   - Capped `stepCount` cache freshness in `lib/quota-service.js` at `DEFAULT_USAGE_CACHE_TTL_MS` (3s) so live `isWaitingForUser` flips update promptly even when step count stays constant.
   - Updated `lib/ls-cascade.js` to recognize numeric status `9` alongside `"CORTEX_STEP_STATUS_WAITING"`.
   - Updated `sidecars/dashboard/telemetry-payload.mjs` to clear stale SQLite-only `"waiting"` states when live step telemetry explicitly reports `isWaitingForUser === false` and cascade status is not waiting.
   - Added `runState` to `lib/subagent-tracker.js` entries and rendered `"waiting"` in `mcp/format.js`.
   - Added dedicated light-brown theme tokens (`--tt-waiting: #c49a6c`, `--tt-waiting-text`) in `sidecars/dashboard/base.css` and updated `sidecars/dashboard/styles.css` so waiting cards display light-brown borders, thick left/bottom stripes, icon, and subtle translucent tint (`10%` / `14%` when selected), clearly distinct from gray idle cards.
4. **Release Prep:** Bumped version to `1.6.0` in `package.json` and `plugin.json`, and updated `README.md` and `CHANGELOG.md`.

## Verification
- `npm test`: **111 passed, 0 failed** (log: [test-results.log](file:///c:/GitHub/antigravity-plugin-token-tracker/Logs/test-results.log)).
- `node scripts/audit-gate.js`: **GATE VERDICT: PASS** (0 errors, 0 warnings; log: [audit-gate.log](file:///c:/GitHub/antigravity-plugin-token-tracker/Logs/audit-gate.log)).
- All modified source and test files are under the 500-line ceiling.
