# Plan: Compact 4-Column Main & Side-by-Side Subagent Card Layout (v1.4.0)

**Date:** 2026-12-09
**Status:** Planned

## Goal

Redesign the Native Aux Pane dashboard main and subagent cards in `sidecars/dashboard/` to implement the approved compact hybrid layout:
- **1/1 Full-Width Main Cards:** 4-column body (`Context`/`Cache`/`Compact` + `Turns`/`Tool calls` in Column 1, vertically stacked `Read`/`Created`/`Edited` in Column 2, vertically stacked `Skills` in Column 3, vertically stacked `Tools` in Column 4) with no separate bottom footer row.
- **1/2-Width Side-by-Side Subagent Cards:** Fluid 2-column grid for subagents (`minmax(0, 1fr) minmax(0, 1fr)`, gracefully collapsing to 1 column below ~460px), each card using Column 1 (`Context`, `Cache`, `Compact`, `Turns` / `Tool calls`), Column 2 (vertical `Read` / `Created` / `Edited`), and a compact unified `Skills` + `Tools` footer strip.

## Detailed Implementation Steps

### Phase 1 — Dashboard UI, Version Bump & Documentation (`@team-coder`)
1. Inspect `sidecars/dashboard/cards.js`, `sidecars/dashboard/styles.css`, `sidecars/dashboard/app.js`, `sidecars/dashboard/index.html`, `package.json`, `plugin.json`, `README.md`, and `CHANGELOG.md`.
2. Update `sidecars/dashboard/cards.js` and `sidecars/dashboard/styles.css` (and `app.js` / `index.html` if container layout or classes require updates):
   - **Header (2 rows, full width):** Row 1 has elapsed clock + full-width title (preserving clickability, active step badges, and status highlighting). Row 2 places the agent role pill with the model name directly beside it (`justify-content: flex-start`).
   - **Column 1 (4 rows):**
     - `Context`, `Cache`, and `Compact` (replacing `Compaction` label) rows with crisp square (`border-radius: 0`) horizontal progress bars.
     - Row 4: `Turns <n>` and `Tool calls <n>` (replacing `Activity` heading and `Tools` label).
   - **Column 2 (vertical file counts):** `Read`, `Created`, and `Edited` stacked vertically (`label` above `value`, centered, no `Files` heading).
   - **1/1 Full-Width Main Card Columns 3 & 4:** Vertically stacked `Skills` (no `(N)` count suffix) in Column 3 and vertically stacked `Tools` (replacing `Top Tools` / `Top`) in Column 4, eliminating the bottom footer row on main cards.
   - **1/2-Width Subagent Grid & Cards:** Render subagents in a fluid 2-column grid (`minmax(0, 1fr) minmax(0, 1fr)`) with a compact `Skills` + `Tools` footer strip.
   - **Uniform Typography:** Ensure all metric labels (`Context`, `Cache`, `Compact`, `Turns`, `Tool calls`, `Read`, `Created`, `Edited`, `Skills`, `Tools`) share one uniform font size and all numeric/fraction values share one uniform font size, with clean breathing room down to ~`520px` pane width (`~250px` per 1/2-width card).
   - **Simple vs Detailed Mode:** Ensure `View: Simple` / `View: Detailed` toggle continues to work cleanly without empty gaps or legacy fallback code.
3. Bump version from `1.3.1` to `1.4.0` in `package.json`, `plugin.json`, and any referencing manifest/doc.
4. Update `README.md` and `CHANGELOG.md` (`## [1.4.0] - 2026-12-09`) following `AGENTS.md` rules (end-user friendly, zero historical references, positive framing, targeted edits).
5. Run syntax checks (`node --check`) and `node scripts/audit-gate.js -f "..."`.

### Phase 2 — Adversarial Code Audit (`@team-auditor`)
- Perform a single-pass line 1 to EOF audit of all modified files against `coding-standards.md` and `AGENTS.md`.
- Record review findings in `.artifacts/2026-12-09_compact-card-layout-review.md`.

### Phase 3 — Adversarial Test Authoring & Test Audit (`@team-test` + `@team-auditor`)
- Update/add deterministic unit and DOM tests in `tests/` verifying the new 4-column main card layout, 2-column subagent grid & card structure, `Compact` / `Tool calls` / `Skills` (no count) / `Tools` labels, vertical file counts, uniform styling hooks, `Simple`/`Detailed` modes, and `1.4.0` version parity.
- Audit the test suite with a fresh `@team-auditor`.

### Phase 4 — QA Execution & Visual Verification (`@team-qa` + `@team-planner`)
- Run `npm test` (logged to `Logs/test-results.log`), `node --check`, and `node scripts/audit-gate.js` (logged to `Logs/audit-gate.log`).
- Capture headless Chrome screenshots of the real `sidecars/dashboard/` rendered with realistic mock telemetry at `540px` and `720px` widths into `Logs/`, and inspect via `read_file`.

### Phase 5 — Summary, Release & Local Sync (`@team-planner`)
- Write `.artifacts/2026-12-09_compact-card-layout-summary.md`.
- Commit changes, tag `v1.4.0`, run `node bin/cli.js install` to sync to local plugin directory, and push commits + tags.

## Edge Cases
- **Narrow Antigravity Sidecar Panes (~500-540px):** Ensure 1/2-width subagent cards (~250px each) never clip or overlap text across columns, and collapse to 1 column below ~460px.
- **Empty Skills or Tools:** Display graceful `None` placeholder in the `Skills` / `Tools` column or footer without collapsing column alignment.
- **Zero Legacy Code:** Remove obsolete ring/two-row footer CSS and JS builders replaced by the new layout rather than leaving dead fallback paths.
- **500-Line Ceiling:** Keep all modified JS/CSS files strictly under 500 lines.

## Verification Strategy
1. `node scripts/audit-gate.js` -> `GATE VERDICT: PASS` (0 errors, 0 warnings).
2. `node --check` on all modified `.js`/`.mjs` files -> exit code 0.
3. `npm test` -> 100% pass, 0 failed, 0 skipped, output in `Logs/test-results.log`.
4. Visual scrutiny of rendered `sidecars/dashboard/` captures via `read_file`.
5. `node bin/cli.js install` -> local plugin directory synced cleanly.
