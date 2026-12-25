# Dashboard Click Reliability & Viewed Subagent Parent Retention Plan

**Date:** 2026-12-24  
**Status:** Planned

## Goal

Fix two usability bugs in the Native Aux Pane dashboard and active agent tree discovery:

1. **Double-click required to switch conversations:** Polling responses replace the entire `#tt-tree-root` DOM tree via `container.replaceChildren()`, detaching `<button class="card-header-btn">` nodes between `pointerdown`/`mousedown` and `mouseup` so the browser drops the `click` event.
2. **Main agent hidden when idle past timeout while viewing its subagent:** `shouldRetainSubagent()` in `lib/agent-tree.js` does not include `node.isCurrent`, causing a currently viewed subagent (and therefore its idle parent main agent) to be pruned once both idle past `idleGraceMs`.

## Implementation Steps

### 1. Parent Retention for Viewed Subagent (`lib/agent-tree.js`)
- Update `shouldRetainSubagent(node)` to retain nodes where `node.isCurrent` is `true`, alongside `node.isActive`, `node.runState === "waiting"`, and `isWithinIdleGrace(...)`.
- Because retained subagents enter the ancestor chain walk (`activeParentIds`), the true root main agent (even when idle past the timeout and absent from initial `candidateIds`) is loaded from disk and retained with the viewed subagent nested under it.
- Verify multi-level chains (`main` -> `idle mid-subagent` -> `viewed idle leaf-subagent`) resolve up to `main` and retain `main` with `leaf-subagent` attached, while unviewed idle siblings remain pruned.

### 2. Single-Click Navigation Reliability (`sidecars/dashboard/app.js`)
- Add a lightweight interaction guard on `#tt-tree-root`:
  - Track active pointer presses (`pointerdown` on `#tt-tree-root`, cleared on `pointerup`/`pointercancel` on `window`) and activation keys (`Enter`/`Space` `keydown` on `#tt-tree-root`, cleared on `keyup` on `window`), plus `window` `blur` safety cleanup.
  - When `renderAgentTree(agentTree)` runs while an interaction is active, sync toolbar buttons and defer DOM mutations into `pendingAgentTree`.
  - Flush `pendingAgentTree` inside `setTimeout(..., 0)` after release so the browser completes dispatching `click` to the intact `<button class="card-header-btn">` before any queued render applies.
- Replace unconditional `container.replaceChildren()` with in-place keyed reconciliation:
  - Tag `.tree-group`, `.main-card`, and `.sub-card` elements with `data-conv-id` and `data-render-sig` (computed from `displayMode`, `formatIdleElapsed(...)`, and serialized card data excluding `children`).
  - Reuse existing DOM elements verbatim when `data-render-sig` matches, replace only changed cards, remove stale elements, and reorder via `insertBefore` only when positions actually change.
  - Preserve existing `buildMainCard`/`buildSubagentCard` contracts in `sidecars/dashboard/cards.js` without breaking direct tests or styling.

### 3. Regression Tests
- **`tests/test_agent_tree.js`:**
  - Viewing a subagent idle past `idleGraceMs` whose main parent is also idle past `idleGraceMs` (in default `"2m"` mode with `includeIdleMain: false`) retains both the main root and the viewed subagent nested beneath it, while keeping unviewed idle siblings pruned.
  - Multi-level hierarchy (`main` -> `idle mid-sub` -> `viewed idle leaf-sub`) keeps `main` with `leaf-sub` attached and prunes `mid-sub`.
  - Active/in-grace subagent with an idle-past-timeout main parent continues to retain `main`.
- **`tests/test_dashboard_cards.js`:**
  - Verify `app.js` preserves unchanged `<button class="card-header-btn">` element identity across repeated `renderAgentTree` calls so clicks and focus are not disrupted.
  - Verify `app.js` defers DOM replacement while a pointer press or activation key (`Enter`/`Space`) is active on `#tt-tree-root`, allows the `click` event to fire and switch conversations on the first click, and flushes the pending tree update afterward.
  - Verify `app.js` still updates cards when data changes (or display mode toggles) and reconciles additions, removals, and ordering.

## Edge Cases

- Duplicate `conversationId` or empty `conversationId` nodes handled cleanly without losing elements.
- Lost `pointerup` (e.g., focus moved out of the window) cleared via `window.blur` so deferred renders never stall permanently.
- Missing parent database file gracefully leaves the viewed subagent as a standalone root.
- Idle elapsed time (`<1m` -> `1m` -> `2m`) included in card signatures so the idle clock label still updates when minutes tick over.
- Toolbar toggle (`View: Detailed` / `View: Simple`) sits outside `#tt-tree-root`, so toggling updates immediately.

## Verification Strategy

1. Run `npm test` (writing stdout/stderr to `Logs/test-run.log`) and verify 0 failures.
2. Run `node scripts/audit-gate.js -f "lib/agent-tree.js" "sidecars/dashboard/app.js" "tests/test_agent_tree.js" "tests/test_dashboard_cards.js"` and verify exit code 0 with zero findings.
3. Re-read modified regions to verify clean, minimal diffs and compliance with all P0 rules and the 500-line ceiling.
