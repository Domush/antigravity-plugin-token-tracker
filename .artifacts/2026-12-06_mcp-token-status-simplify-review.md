# Review: Simplify `token_tracker_status` & Soften Active Card Highlight

**Date:** 2026-12-06  
**Verdict:** PASS

---

## Findings

1. **Minimal Tool Schema, Graceful Legacy Param Handling & Automatic Quota (`mcp/status-tool.js` lines 18-48, 150-185, 225-275; `mcp/server.js` lines 16-36)**
   - Removed `includeQuota`, `format`, and `VALID_FORMATS` from `TOOL_DEFINITIONS` and exports, leaving `{ conversationId, includeSubagents, activeOnly, json }`.
   - `validateStatusArguments` accepts retired `includeQuota` / `format` parameters without error (honoring `format: "json"` when `json` is omitted) and emits `DEPRECATED_PARAMS_NOTE` only when retired parameters are supplied, guiding agents to `{}` or `{"json":true}`.
   - `executeTokenTrackerStatus` always invokes `quotaService.getQuotaSummary(false)` in parallel with `getCascadeUsage`, and passes `validatedArgs.json` to `formatStatusReport`.

2. **Ultra-Brief Markdown & Opt-In Compact JSON (`mcp/format.js` lines 97-179)**
   - `formatStatusMarkdown` returns a single pipe-delimited line by default (`<Model> | Ctx <cur>/<max> (<pct>%) | Cache <hit>% | Comp <rem> left (<pct>%) | Q: ...`), dropping conversation headers, cached/uncached token splits, and redundant KB estimates unless token headroom is unavailable.
   - `formatQuotaSegment` (`mcp/format.js` lines 53-77) automatically shows Gemini (`G`) quota and conditionally surfaces `3P` quota when the active model is `thirdParty`, when 3P quota is below 100% or has an active timer, or when Gemini quota is absent.
   - `formatStatusReport` emits compact single-line `JSON.stringify(payload)` only when `returnJson === true`.

3. **Rules, Docs & Status-Colored Card Borders (`rules/AGENTS.md` line 5; `sidecars/dashboard/cards.js` lines 60-66, 417-419, 447-449; `sidecars/dashboard/styles.css` lines 188-206; `README.md` lines 27, 70; `CHANGELOG.md` lines 5-12)**
   - `rules/AGENTS.md` now instructs primary agents to invoke `token_tracker_status` with `{}`.
   - `sidecars/dashboard/cards.js` adds `resolveCardState(node)` and applies `state-running`, `state-waiting`, `state-error`, or `state-idle` classes onto `.main-card` and `.sub-card`.
   - `sidecars/dashboard/styles.css` maps card borders to card status (`waiting` -> gold, `running` -> blue, `error` -> red, `idle` -> neutral gray) and applies a slightly brighter border plus a mild 5–6% status-matched background tint to `.is-current` selected cards, staying under the 500-line ceiling (497 lines).

4. **Test Coverage & Static Audit (`tests/test_mcp_status_tool.js`, `tests/test_dashboard_cards.js`, `tests/run-all.js`)**
   - `npm test` passed all 12 suites (106 passed, 0 failed; `Logs/test-results.log`).
   - `node scripts/audit-gate.js` passed across 54 project files with 0 violations (`Logs/audit-gate.log`).

---

## Recommended Next Steps

- Reinstall the local Antigravity plugin (`node bin/cli.js install`) if you want your currently installed global copy updated immediately.
- Bump version and tag a release when ready to publish to npm.
