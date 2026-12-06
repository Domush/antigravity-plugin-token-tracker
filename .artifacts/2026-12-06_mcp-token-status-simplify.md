# Plan: Simplify `token_tracker_status` MCP Tool & Brief Output

**Date:** 2026-12-06  
**Goal:** Eliminate token waste in `token_tracker_status` by shrinking its tool schema, automatically returning ultra-brief pipe-delimited Markdown with quota details by default, and returning compact JSON only when explicitly requested via `json: true`.

---

## Implementation Phases

### Phase 1 — Simplify Schema, Validation & Execution (`mcp/status-tool.js`, `mcp/server.js`)
1. Replace `includeQuota` and `format` parameters in `TOOL_DEFINITIONS` with a single optional `json` boolean (`default: false`), and tighten tool/property descriptions to minimize prompt schema tokens.
2. Remove `VALID_FORMATS` from `mcp/status-tool.js` and `mcp/server.js`.
3. Update `validateStatusArguments` to validate `{ conversationId, includeSubagents, activeOnly, json }` with strict type checks (`readOptionalBoolean` for `json`).
4. Update `executeTokenTrackerStatus` to always fetch `quotaService.getQuotaSummary(false)` in parallel with `getCascadeUsage`, and invoke `formatStatusReport(report, validatedArgs.json)`.

### Phase 2 — Ultra-Brief Markdown & Compact JSON Formatting (`mcp/format.js`)
1. Rewrite `formatStatusMarkdown(report)` to emit an ultra-compact single-line summary by default:
   `<Model> | Ctx <cur>/<max> (<pct>%) | Cache <hit>% | Comp <rem> left (<pct>%) | Q: <quotas>`
2. Omit verbose headers, conversation IDs/names, cached/uncached token splits, and KB estimates when token compaction data is available (retaining `~<kb>KB` fallback when token headroom is unavailable, and appending `⚠️` when `isNearCompaction` is true).
3. Include Gemini (`G`) quota by default and Third-Party (`3P`) quota when `metrics.model.group === "thirdParty"`, when 3P quota is non-100% / has an active countdown, or when Gemini quota is absent. Format `quotaError` briefly (`Q: err (<msg>)`) or `Q: n/a`.
4. When `includeSubagents` is true, emit a compact summary header line and one compact pipe-delimited line per subagent.
5. Update `formatStatusReport(report, returnJson = false)` to return compact single-line `JSON.stringify(payload)` (always including `quota` and optional `quotaError`) only when `returnJson === true`.

### Phase 3 — Rules & Documentation (`rules/AGENTS.md`, `README.md`, `CHANGELOG.md`)
1. Update `rules/AGENTS.md` to instruct agents to call `token_tracker_status` with `{}` (no `format` or `includeQuota` arguments).
2. Update `README.md` (targeted bullet under On-Demand Agent Status & Subagent Monitoring) and add an `[Unreleased]` entry in `CHANGELOG.md`.

### Phase 4 — Tests & Verification (`tests/test_mcp_status_tool.js`, `tests/run-all.js`)
1. Add comprehensive unit and integration tests covering `TOOL_DEFINITIONS`, `validateStatusArguments`, `executeTokenTrackerStatus`, `formatStatusMarkdown`, `formatStatusReport`, and `handleJsonRpcMessage` (`tools/list` & `tools/call`).
2. Refine `sidecars/dashboard/styles.css` to remove the gold background tint on `.main-card.is-current` / `.sub-card.is-current` and soften `--tt-gold` border brightness, with CSS contract assertions in `tests/test_dashboard_cards.js`.
3. Run `npm test` (capturing output to `Logs/test-results.log`) and `node scripts/audit-gate.js` (capturing output to `Logs/audit-gate.log`).
4. Create review and final summary artifacts in `.artifacts/`.

---

## Edge Cases
- **Quota service failure or null quota:** Non-fatal; outputs `Q: err (<message>)` or `Q: n/a` in Markdown and `quota: null` + `quotaError` in JSON.
- **Third-party active model (`claude` / `gpt`):** Ensures `3P` quota is surfaced automatically even at `100%` remaining.
- **Offline fallback (no `tokensRemainingFormatted`):** Falls back to `Comp ~<kbRemaining>KB left (<percentCompacted>%)`.
- **Invalid `json` argument type:** Throws `TypeError("json must be a boolean.")`, mapped to JSON-RPC `-32602` by `mcp/server.js`.
- **Subagents requested with 0 matches:** Outputs single-line `Subagents: none (N scanned)` or `Subagents: none active (N scanned)`.
