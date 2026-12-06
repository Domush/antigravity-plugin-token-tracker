# Implementation Summary: Newest-First Creation-Time Ordering for Agent & Subagent Cards

## Overview
Updated `compareNodesByCreated` so that both main agent cards (`roots`) and subagent cards (`root.children`) sort **descending** by `createdAt` (newest created first, oldest created last).

## Modified Files
- [lib/active-status.js](file:///c:/GitHub/antigravity-plugin-token-tracker/lib/active-status.js#L186-L215):
  - Changed `compareNodesByCreated` to compare valid `createdAt` timestamps descending (`bMs - aMs`) with descending sub-millisecond ISO tie-breaking (`bIso.localeCompare(aIso)`).
  - Preserved valid-before-invalid/missing ordering (`aValid ? -1 : 1`) and deterministic `conversationId` tie-breaking (`aId.localeCompare(bId)`).
- [tests/test_agent_tree.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_agent_tree.js):
  - Updated `compareNodesByCreated`, `root.children`, and `roots` creation-time ordering assertions to verify newest-first order.
- [tests/test_dashboard_activity.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_dashboard_activity.js#L358):
  - Updated `payload10m.agentTree.roots` order expectation to `["main-conv", "idle-main-5m"]` (newest created first).
- [package.json](file:///c:/GitHub/antigravity-plugin-token-tracker/package.json#L4) & [plugin.json](file:///c:/GitHub/antigravity-plugin-token-tracker/plugin.json#L5):
  - Bumped version from `1.2.1` to `1.2.2`.
- [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-token-tracker/CHANGELOG.md#L5-L8) & [README.md](file:///c:/GitHub/antigravity-plugin-token-tracker/README.md#L27):
  - Added `[1.2.2]` release notes and updated the dashboard feature summary to describe newest-first creation-ordered main sessions and subagents.

## Verification
- **Test Suite (`npm test`, saved to [Logs/test-results.log](file:///c:/GitHub/antigravity-plugin-token-tracker/Logs/test-results.log))**: `97 passed, 0 failed`.
- **Static Audit Gate (`node scripts/audit-gate.js -f "lib/active-status.js,tests/test_agent_tree.js,tests/test_dashboard_activity.js,package.json,plugin.json"`)**: `GATE VERDICT: PASS` (0 errors, 0 warnings).
