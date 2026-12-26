# Plan: Deterministic Agent Name & Card Background Colors

## Goal
Give every agent card name (`conversationName` / `subagentName`, falling back to `shortId` when present) a deterministic hue matching the existing tool/skill/role badge tinting algorithm, tint card backgrounds with the agent's color when active (`state-running`, `state-waiting`), and tint idle cards (`state-idle`) with a less-saturated version of that same hue instead of neutral gray.

## Implementation Steps
1. **Shared hue & tint helpers (`sidecars/dashboard/cards.js`)**
   - Extract `computeLabelHue(labelKey)` from `computeBadgeAccentColor` so badge and agent hues share one deterministic FNV-1a + Murmur hash.
   - Add `computeAgentIdleAccentColor(labelKey)` returning `hsl(${hue}, 24%, 48%)` for desaturated idle tinting.
   - Add `applyAgentTint(cardEl, labelKey)` applying `.agent-tinted` plus `--agent-accent` and `--agent-accent-idle` CSS variables when a non-empty key (other than `"--"`) is provided.
   - Call `applyAgentTint` inside `buildMainCard` and `buildSubagentCard` using `displayText` (ignoring `"--"`).
   - Keep `cards.js` under the 500-line ceiling and preserve all existing exports (`computeBadgeAccentColor`, etc.), plus export `computeAgentIdleAccentColor`.

2. **Card background, border, and name styling (`sidecars/dashboard/styles.css`)**
   - Preserve existing `--card-accent` status border rules for `state-running`, `state-waiting`, `state-error`, and `.is-current`.
   - For `.agent-tinted` cards:
     - Idle (`state-idle`, default): background `color-mix(in srgb, var(--agent-accent-idle) 10%, var(--card-base-bg))` and border `color-mix(in srgb, var(--agent-accent-idle) 28%, var(--tt-border))`.
     - Idle & selected (`state-idle.is-current`): background `14%` of `--agent-accent-idle`, border & inset bar `62%` / `65%` of `--agent-accent-idle`.
     - Active (`state-running`, `state-waiting`): background `12%` of `--agent-accent` (and `15%` when `.is-current`), preserving status-colored border & inset bar.
     - Error (`state-error`): background `10%` of `--agent-accent-idle` (`14%` when `.is-current`), preserving red status border & inset bar.
   - Agent name text (`.conv-name`, `.sub-name`, `.card-head .short-id`, `.sub-head .short-id`):
     - Active or selected: `color-mix(in srgb, var(--agent-accent) 52%, var(--tt-fg))`.
     - Idle & unselected: `color-mix(in srgb, var(--agent-accent-idle) 48%, var(--tt-fg))`.

3. **Targeted Documentation Updates (`README.md`, `CHANGELOG.md`)**
   - Update the Native Aux Pane dashboard feature description in `README.md` to mention deterministic agent name colors and active vs. muted idle card backgrounds.
   - Add an `[Unreleased]` section in `CHANGELOG.md` describing the improvement cleanly in end-user-friendly language.

4. **Tests (`tests/test_dashboard_cards.js`)**
   - Add assertions verifying:
     - Main and subagent cards receive `.agent-tinted`, `--agent-accent`, and `--agent-accent-idle` deterministically from their display name (and fallback `shortId`), ignoring case/whitespace.
     - Cards with identical agent names share identical `--agent-accent` / `--agent-accent-idle`; different names differ.
     - Cards with missing name and `"--"` shortId omit `.agent-tinted`.
     - `styles.css` defines the `.agent-tinted` active/idle background, border, and agent-name color rules.

## Edge Cases
- Missing `conversationName` / `subagentName`: falls back to `shortId`.
- Both name and `shortId` missing (`"--"`): skips `.agent-tinted` and falls back to base theme variables.
- Light and dark Antigravity themes: `color-mix(in srgb, ..., var(--card-base-bg))` and `var(--tt-fg)` ensure high contrast in both modes.
- Existing single-click DOM identity preservation: card signatures remain untouched; `.agent-tinted` and CSS variables are deterministic per card node.

## Verification Strategy
- Run `npm test` (all suites including `test_dashboard_cards.js`) and log output to `Logs/`.
- Run `node scripts/audit-gate.js -f "sidecars/dashboard/cards.js" "sidecars/dashboard/styles.css" "tests/test_dashboard_cards.js"`.
- Inspect modified files post-edit to verify zero legacy code, zero stubs, and line-count compliance.
- Write review and summary artifacts under `.artifacts/`.
