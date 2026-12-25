# Dashboard Click Reliability & Parent Retention — Implementation Summary

**Date:** 2026-12-24  
**Status:** Complete

## Root Causes & Changes

1. **Sometimes requiring two clicks to switch conversations (`sidecars/dashboard/app.js`):**
   - `renderAgentTree()` previously cleared `#tt-tree-root` via `container.replaceChildren()` on every 3-second poll, detaching `<button class="card-header-btn">` mid-click whenever a poll response landed between `pointerdown`/`mousedown` and `mouseup`.
   - Added an interaction guard (`pointerdown`/`pointerup`/`pointercancel`, `Enter`/`Space` `keydown`/`keyup`, and `window.blur` cleanup) that defers tree DOM mutations during active press/activation and flushes queued updates after click dispatch via `setTimeout(..., 0)`.
   - Replaced unconditional teardown with keyed in-place reconciliation (`data-conv-id` + `data-render-sig`) so unchanged card header buttons keep their DOM identity across polls while still updating changed cards, display mode toggles, idle elapsed labels, order, and empty states.
2. **Main agent hidden past idle timeout while viewing its subagent (`lib/agent-tree.js`):**
   - `shouldRetainSubagent(node)` omitted `node.isCurrent`, causing a viewed subagent idle past `idleGraceMs` to be removed before ancestor traversal could add its parent main agent to `activeParentIds`.
   - Added `node.isCurrent` to `shouldRetainSubagent(node)` so the viewed subagent and its root main agent stay visible (including across multi-level chains while still pruning unviewed idle intermediates/siblings).

## Files Modified / Created

- `lib/agent-tree.js` — Retain `node.isCurrent` subagents so their ancestor main agent stays visible.
- `sidecars/dashboard/app.js` — Add interaction-deferred rendering and keyed in-place DOM reconciliation.
- `package.json`, `plugin.json`, `README.md` — Bumped version to `1.4.1`.
- `CHANGELOG.md` — Added `1.4.1` release notes.
- `tests/test_dashboard_fixes.js` — Added 7 regression tests covering both fixes and edge cases.
- `tests/run-all.js` — Registered `Dashboard Fixes` suite.
- `.artifacts/2026-12-24_dashboard-click-and-parent-retention.md` — Implementation plan.
- `.artifacts/2026-12-24_dashboard-click-and-parent-retention-review.md` — Verification review.
- `.artifacts/2026-12-24_dashboard-click-and-parent-retention-summary.md` — This summary.

## Verification

- `node bin/cli.js --version`: `antigravity-plugin-token-tracker v1.4.1`.
- `node tests/run-all.js` (saved to `Logs/test-run.log`): **111 passed, 0 failed** (exit 0).
- `node tests/test_dashboard_fixes.js` (saved to `Logs/test-dashboard-fixes.log`): **7 passed, 0 failed** (exit 0).
- `node scripts/audit-gate.js -f "lib/agent-tree.js,sidecars/dashboard/app.js,tests/test_dashboard_fixes.js,tests/run-all.js"`: **GATE VERDICT: PASS** (0 errors, 0 warnings).
