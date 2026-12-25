# Dashboard Click Reliability & Parent Retention — Review

**Date:** 2026-12-24  
**Verdict:** PASS

## Findings

1. **`lib/agent-tree.js:345-348` — Fixed:** `shouldRetainSubagent(node)` now checks `node.isCurrent` alongside `node.isActive`, `node.runState === "waiting"`, and `isWithinIdleGrace(...)`. This ensures a currently viewed subagent enters `retainedSubagents`, walks up to its root main agent, and adds that root to `activeParentIds` even when both have idled past the timeout.
2. **`sidecars/dashboard/app.js:73-221` — Fixed:** Replaced unconditional `container.replaceChildren()` with:
   - An active interaction guard (`pointerdown`/`pointerup`/`pointercancel`, `Enter`/`Space` `keydown`/`keyup`, and `window` `blur` safety release) that defers DOM mutations while pressing or activating a card and flushes pending updates on a `0ms` timer after `click` dispatches.
   - In-place keyed reconciliation using `data-conv-id` and `data-render-sig` (mode, idle elapsed bucket, and serialized card fields excluding `children`), preserving DOM identity for unchanged `<button class="card-header-btn">` elements.
3. **`tests/test_dashboard_fixes.js` — Verified:** All 7 new regression tests and all 111 total tests pass (`Logs/test-run.log`, `Logs/test-dashboard-fixes.log`). Initially tripped the 500-line ceiling at 503 lines; trimmed formatting to pass `audit-gate.js` cleanly.
4. **Static Audit Gate:** `node scripts/audit-gate.js -f "lib/agent-tree.js,sidecars/dashboard/app.js,tests/test_dashboard_fixes.js,tests/run-all.js"` returned `GATE VERDICT: PASS` (0 errors, 0 warnings).

## Recommended Next Steps

- Restart or reload the Antigravity Aux Pane dashboard sidecar so the updated `app.js` and `lib/agent-tree.js` are served live.
- Optionally add a changelog entry and bump the patch version if preparing a release.
