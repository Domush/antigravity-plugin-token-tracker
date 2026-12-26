# Review: Deterministic Agent Name & Card Background Colors

## Findings

1. **Deterministic Hue Sharing (`sidecars/dashboard/cards.js:176-206`)**
   - `computeLabelHue(labelKey)` extracts the existing FNV-1a + Murmur hash constrained to `12°–229°` (warm rust/copper, amber/gold, olive, sage/emerald, teal/jade, cyan/sky, and steel/cobalt — excluding pink, magenta, and purple), so `computeBadgeAccentColor` (`hsl(h, 58%, 50%)`) and `computeAgentIdleAccentColor` (`hsl(h, 28%, 48%)`) produce matching developer-friendly hues with zero duplicated hashing logic.
   - `applyAgentTint(cardEl, labelKey)` safely skips empty values and `"--"`, preserving base theme fallback for untitled cards with missing short IDs.

2. **Active vs. Desaturated Idle Card Backgrounds (`sidecars/dashboard/styles.css:40-93`)**
   - Active cards (`state-running`, `state-waiting`) tint their background with `--agent-accent` (`13%` default, `16%` when `.is-current`), matching the agent name color while preserving status-colored borders (`--tt-primary`, `--tt-warning`).
   - Idle cards (`state-idle`) use `--agent-accent-idle` (`12%` background / `34%` top-right-bottom border when unselected, `15%` background / `62%` border when `.is-current`) instead of plain gray.
   - All cards render a `4px` left status border (`--card-status-border`: `--tt-primary` running, `--tt-warning` waiting, `--tt-danger` error, and translucent gray `color-mix(in srgb, var(--tt-muted) 32%, transparent)` for idle, rising subtly to `48%` on `.state-idle.is-current`).
   - Selected/active cards (`.is-current`) render a matching `4px` bottom border (`--card-status-border`), replacing the inset `box-shadow` so corner joins are crisp.
   - Error cards (`state-error`) keep red status borders while using the desaturated `--agent-accent-idle` surface tint so error indicators remain prominent.
   - Agent title selectors (`.conv-name`, `.sub-name`, `.card-head .short-id`, `.sub-head .short-id`) apply `--agent-accent` (`56%` mixed with `--tt-fg`) when active/selected and `--agent-accent-idle` (`52%` mixed with `--tt-fg`) when idle and unselected.

3. **Source File Ceiling Advisory (`sidecars/dashboard/cards.js`)**
   - Currently at `498` lines (passes the 500-line audit gate ceiling with 2 lines of headroom). Future additions to `cards.js` should extract color/badge or header helpers into a dedicated module.

   - **Responsive 1–4 Column Subagent Grid (`sidecars/dashboard/styles.css:230-250`)**
     - `.sub-branch` defaults to `repeat(2, minmax(0, 1fr))` and adapts across `@media (max-width: 459px)` (1 col), `@media (min-width: 700px)` (3 cols), and `@media (min-width: 940px)` (4 cols).
     - Verified live at `420px` (1 col), `600px` (2 cols), `800px` (3 cols), and `1060px` (4 cols, wrapping 5th subagent card cleanly to Row 2) with zero text clipping or overlap.

4. **Verification Results**
   - Visually verified side-by-side in Dark and Light themes across all 4 responsive breakpoints (`420px` 1 col, `600px` 2 cols, `800px` 3 cols, `1060px` 4 cols); zero pink/purple/magenta tones remain, all cards display crisp `4px` status left borders (softened translucent gray for idle), `.is-current` cards display matching `4px` bottom borders, and 4-column subagent cards fit cleanly without clipping.
   - `npm test`: `111 passed, 0 failed` (logged to `Logs/test-results.log`).
   - `node scripts/audit-gate.js -f "sidecars/dashboard/cards.js,sidecars/dashboard/styles.css,tests/test_dashboard_cards.js"`: `GATE VERDICT: PASS` (0 errors, 0 warnings).

## Recommended Next Steps
- Visually inspect the Aux Pane dashboard in both dark and light Antigravity themes to confirm tint intensity feels balanced across active and idle cards.
- If further card features are added later, split tinting/badge helpers out of `sidecars/dashboard/cards.js` to stay comfortably below the 500-line ceiling.
- Note that the local dashboard sidecar server should be reloaded (or Antigravity pane refreshed) to pick up the updated `cards.js` and `styles.css`.
