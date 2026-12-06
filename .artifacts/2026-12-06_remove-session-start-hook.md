# Plan: Remove SessionStart Hook

## Goal
Remove the `SessionStart` lifecycle hook (`hooks/session-start.js` and its `hooks.json` registration) while preserving `PreInvocation` (`hooks/pre-invocation.js`), updating all affected tests and documentation.

## Implementation Steps
1. **Unregister & Remove Hook:**
   - Remove `"SessionStart"` from `hooks.json`.
   - Delete `hooks/session-start.js`.
2. **Update Tests:**
   - Remove `session-start.js` isolation assertions from `tests/run-all.js` (keep `pre-invocation.js` assertions).
   - Remove `runSessionStart` import and test #7 from `tests/test_hooks_live_usage.js`.
   - Remove `runSessionStart` import and test #8 from `tests/test_hooks_live_fallback.js` (keep tests #9 and #10).
3. **Update Documentation:**
   - Update `README.md` Architecture Overview to reflect `PreInvocation` only.
   - Update `CHANGELOG.md` with a concise, end-user-friendly note.
4. **Verify:**
   - Run `npm test` (logging output to `Logs/`) and `node scripts/audit-gate.js` on all modified files.

## Edge Cases & Risks
- `PreInvocation` (`hooks/pre-invocation.js`) already updates `active_conversation.json` on each turn, so active conversation tracking remains intact.
- Ensure no dangling imports or references to `session-start.js` remain in `tests/` or `hooks.json`.
