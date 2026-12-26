# Summary: Deterministic Agent Name & Card Background Colors

## Modified Files
- [cards.js](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/cards.js)
- [styles.css](file:///c:/GitHub/antigravity-plugin-token-tracker/sidecars/dashboard/styles.css)
- [test_dashboard_cards.js](file:///c:/GitHub/antigravity-plugin-token-tracker/tests/test_dashboard_cards.js)
- [README.md](file:///c:/GitHub/antigravity-plugin-token-tracker/README.md)
- [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-token-tracker/CHANGELOG.md)

## Implemented Behavior
- Extracted `computeLabelHue(labelKey)` inside `sidecars/dashboard/cards.js`, constrained to `12°–229°` (rust/copper, amber/gold, olive, sage/emerald, teal/jade, cyan/sky, and steel/cobalt — no pink, magenta, or purple), so tool/skill/role badges (`hsl(hue, 58%, 50%)`) and agent cards share the exact same deterministic hash-to-hue mapping.
- Added `computeAgentIdleAccentColor(labelKey)` (`hsl(${hue}, 28%, 48%)`) and `applyAgentTint(cardEl, labelKey)`, applying `.agent-tinted`, `--agent-accent`, and `--agent-accent-idle` to main and subagent cards using `displayText` (`conversationName`/`subagentName`, falling back to `shortId`; skipped when empty or `"--"`).
- Exported `computeAgentIdleAccentColor` on `window.TokenTrackerCards`.
- Updated `sidecars/dashboard/styles.css` so:
  - Agent names (`.conv-name`, `.sub-name`, `.card-head .short-id`, `.sub-head .short-id`) render in their deterministic hue (`56%` `--agent-accent` when active/selected, `52%` `--agent-accent-idle` when idle and unselected).
  - Active cards (`state-running`, `state-waiting`) tint their background with `--agent-accent` (`13%` default, `16%` when `.is-current`) while preserving status-colored borders.
  - Idle cards (`state-idle`) tint their background and thin borders with the less-saturated `--agent-accent-idle` (`12%` bg / `34%` border unselected; `15%` bg / `62%` border when `.is-current`) instead of neutral gray.
  - Every card displays a `4px` left status border (`--card-status-border`: blue processing, amber waiting, red error, translucent gray `32%` idle / `48%` selected idle), and `.is-current` active cards display a matching `4px` bottom border (replacing the inset `box-shadow`).
  - Error cards (`state-error`) retain red status borders over the desaturated `--agent-accent-idle` background.
  - Subagent grid (`.sub-branch`) scales responsively from 1 to 4 columns (`<460px`: 1 col, `460–699px`: 2 cols, `700–939px`: 3 cols, `≥940px`: 4 cols).
- Extended `tests/test_dashboard_cards.js` with deterministic agent tinting assertions (case/whitespace normalization, matching names, distinct names, `shortId` fallback, `"--"` omission, and `12 <= hue < 230` non-pink bounds check) and CSS rule checks.
- Updated `README.md` and added an `[Unreleased]` entry in `CHANGELOG.md`.

## Verification
- `npm test`: **111 passed, 0 failed** (log saved at [test-results.log](file:///c:/GitHub/antigravity-plugin-token-tracker/Logs/test-results.log)).
- `node scripts/audit-gate.js -f "sidecars/dashboard/cards.js,sidecars/dashboard/styles.css,tests/test_dashboard_cards.js"`: **GATE VERDICT: PASS** (0 errors, 0 warnings).
