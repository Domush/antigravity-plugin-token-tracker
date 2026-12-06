# Plan: Order Agent and Subagent Cards Newest-First by Creation Time

## Goal
Fix `compareNodesByCreated` in `lib/active-status.js` so that both main agent cards (`roots`) and subagent cards (`root.children`) are ordered descending by `createdAt` (newest created first, oldest created last), instead of ascending.

## Implementation Steps
1. **Update `compareNodesByCreated` in `lib/active-status.js`**:
   - Sort valid `createdAt` timestamps descending (`bMs - aMs`) and break sub-millisecond ties descending (`bIso.localeCompare(aIso)`).
   - Keep valid timestamps ordered before invalid/missing timestamps (`aValid ? -1 : 1`), with deterministic `conversationId` tie-breaking (`aId.localeCompare(bId)`).
   - Update JSDoc comment to document descending (newest-first) order.
2. **Update unit & integration tests in `tests/test_agent_tree.js`**:
   - Update `compareNodesByCreated` unit assertions to expect newest-first ordering.
   - Update `root.children` and `roots` ordering assertions (including fallback `birthtimeMs`/`mtimeMs` and sub-ms tie-breaking tests) to expect newest-first ordering.

## Edge Cases
- Valid `createdAt` vs missing/invalid `createdAt`: valid timestamps must still sort before invalid/missing ones so unparseable entries stay at the bottom.
- Identical `createdAt` timestamps: deterministic tie-break by `conversationId` (`aId.localeCompare(bId)`).
- Sub-millisecond ISO timestamps: `bIso.localeCompare(aIso)` ensures newer sub-ms timestamps appear first.

## Verification Strategy
- Run `npm test` and save output to `Logs/test-results.log`.
- Run `node scripts/audit-gate.js -f "lib/active-status.js,tests/test_agent_tree.js"`.
