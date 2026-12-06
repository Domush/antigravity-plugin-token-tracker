# Final Implementation Summary — Plugin `rules/AGENTS.md` 5-Hour Usage Check Rules

## Created Files

- `rules/AGENTS.md` — Created plugin-level agent rules instructing main (primary) agents to monitor remaining 5-hour usage via `token_tracker_status` (passing `{"format": "markdown", "includeQuota": true}`, since by default it only returns agent stats without quota) according to the tiered check cadence and prompt via `ask_question` at low-quota thresholds.
- `.artifacts/2026-12-05_agents-md-usage-check-summary.md` — This final implementation summary artifact.

## Modified Files

- `package.json` — Added `"rules"` to the `"files"` array so `rules/AGENTS.md` is included in the published plugin package, and bumped version to `1.2.1`.
- `plugin.json` — Bumped version to `1.2.1`.
- `bin/cli.js`, `injector/install.js`, `mcp/server.js`, `sidecars/dashboard/server.mjs` — Updated version fallback and manifest strings to `1.2.1`.
- `tests/test_cli.js` — Updated `getPackageVersion` fallback assertion to `1.2.1`.
- `CHANGELOG.md` — Added `1.2.1` release notes for Built-In Subagent Quota Awareness.
- `README.md` — Updated CLI `--version` example to `v1.2.1` and documented Adaptive Subagent Quota Guardrails.
- `AGENTS.md` — Restored to its original state (lines 1–33) by removing the previously added `## 5-Hour Usage Checks Before Subagent Invocation` section.

## Implemented Behavior

Added plugin-distributed instructions in `rules/AGENTS.md` for main (primary) agents to monitor remaining 5-hour usage via the `token_tracker_status` MCP tool before invoking subagents:

- **Check Cadence (based on last known remaining 5-hour usage):**
  - Above 70%: check every 4th subagent call.
  - Above 50% (up to 70%): check every 3rd subagent call.
  - Above 30% (up to 50%): check every other (2nd) subagent call.
  - At or below 30%: check before every subagent call.
- **User Confirmation Thresholds:**
  - Prompt the user via `ask_question` to confirm whether to continue or pause if remaining 5-hour usage is below 5%, or below 10% when about to begin a large subagent task.
