# Changelog

All notable changes to `antigravity-plugin-token-tracker` will be documented in this file.

## [1.6.3] - 2026-12-26

### Improved
- **Streamlined Native-Only Experience**: Focuses the plugin and CLI entirely on the native Aux Pane dashboard and clean install/uninstall workflows for lighter, simpler operation without modifying the Antigravity app.
- **Clearer, Organized Documentation**: Reorganizes the README into concise, easy-to-scan sections covering features, installation, CLI commands, dashboard controls, and project layout.

## [1.6.2] - 2026-12-26

### Added
- **Live Agent Run-Time Duration**: Displays a continuously ticking run-time counter beside the status icon for active and waiting agents, measuring elapsed time since the agent was last idle (including time spent waiting on timers, background tasks, or subagents) and showing exact seconds under one minute while keeping `<1m` for idle duration.

### Improved
- **Darker Brown Waiting Border with Brighter Indicator**: Deepens the waiting/timer card left border to a richer dark brown so waiting cards stand out clearly from amber question cards, while brightening the clock icon and run-time text for comfortable contrast on both dark and light themes.
- **Marketplace Install Detection in CLI**: Automatically detects existing Marketplace-prefixed plugin folders during `install` (preventing accidental duplicates unless `--force` is passed) and `uninstall` (leaving Marketplace-managed installs untouched and guiding users to the Plugins Manager).

## [1.6.1] - 2026-12-26

### Improved
- **Accurate Waiting & Timer State Detection**: Recognizes agents paused with active timers, running background tasks, or running child subagents as `waiting` (instead of `idle`), keeping them visible under Active Agents with a light-brown left status border while preserving each card's normal background color.
- **Distinct Waiting Clock & Stopped Idle Icons**: Uses the clock icon in light brown for `waiting` / timer states, an amber `?` status solely for prompts awaiting user response (`ask_question` / approvals), and a dedicated stop-circle icon for stopped/idle sessions, and highlights the currently selected card with a thick top border matching its status color.

## [1.6.0] - 2026-12-26

### Improved
- **Universal History Window Preference**: Remembers your chosen agent history timespan (`Active Agents`, `5m`, `10m`, `20m`, `30m`, `1h`) globally across all conversations and newly opened dashboards so switching agents always keeps your selected time filter.
- **Gemini Helium & Expanded Thinking-Level Support**: Adds Gemini Helium and elemental Gemini model variants (including `minimal`, `extra`, `extra-high`, and `orchestrator` tiers) with accurate 1M context windows and compaction limits.
- **Distinct Light-Brown Waiting State**: Refreshes live waiting status promptly even when step counts stay unchanged and highlights agents waiting for a response with a dedicated light-brown border, subtle tint, and icon clearly separating them from idle agents.

## [1.5.1] - 2026-12-25

### Improved
- **Consistent Role-Matched Card Colors**: Aligns every card's background and title color directly with its agent role badge so agents sharing the same role always share a unified color scheme.
- **Crisper Translucent Card Backgrounds**: Replaces heavier opaque surface tints with lighter, more transparent color washes and higher hue saturation so text remains sharp and every card's color stays distinct instead of looking gray.

## [1.5.0] - 2026-12-25

### Improved
- **Deterministic Agent Name Colors, Grounded Palette & Status Borders**: Gives every main session and subagent name a consistent color from a restrained developer palette, matching active card backgrounds to the agent's color and transitioning idle cards to a calmer, less-saturated shade of the same hue. Adds a thick status-colored left border to every card (blue processing, amber waiting, red error, softened translucent gray idle) and a matching thick bottom border to the currently selected card for instant scannability.
- **Responsive Up-to-4-Column Subagent Grid**: Expands the subagent card grid to display 1, 2, 3, or up to 4 cards side by side as available width grows so wide panes fit more active subagents at a glance.

## [1.4.1] - 2026-12-24

### Improved
- **Reliable Single-Click Conversation Switching**: Smoothly preserves card controls in place across live telemetry refreshes so clicking or activating any session or subagent title switches conversations immediately on the first try.
- **Persistent Parent Context for Viewed Subagents**: Keeps the parent main session visible in the agent tree whenever you are actively viewing one of its subagents, maintaining full hierarchy context regardless of idle timespan filters.

## [1.4.0] - 2026-12-09

### Improved
- **Compact 4-Column Main & Side-by-Side Subagent Cards**: Streamlines main session cards into a crisp 4-column layout pairing Context, Cache, and Compact progress bars with turns, tool calls, vertically stacked Read/Created/Edited file counts, Skills, and Tools, while arranging subagent cards in a responsive 2-column side-by-side grid with compact Skills and Tools footer strips.
- **Uniform Card Typography & Crisp Progress Bars**: Aligns all metric labels and numeric values across main and subagent cards for faster scanning, places model names directly beside agent role pills in clickable card headers, and pairs square health-colored progress bars with a unified `View: Detailed` / `View: Simple` toggle for skills and top tools.

## [1.3.1] - 2026-12-06

### Improved
- **Streamlined Lifecycle Hooks**: Focuses lifecycle hooks on proactive turn-time compaction advisories for cleaner session startup.

## [1.3.0] - 2026-12-06

### Improved
- **Ultra-Brief Status Output with Automatic Quota**: Automatically includes live 5-hour and weekly quota details in an ultra-compact Markdown summary by default, keeping prompt overhead minimal while supporting on-demand JSON output and graceful backward-compatible parameter handling.
- **Status-Colored Card Borders & Subtle Selection Highlight**: Colors each agent card border by its live status (gold when awaiting response, blue when active, red on error, and neutral gray when idle) and gives the selected card a slightly brighter border with a mild background tint.

## [1.2.2] - 2026-12-05

### Improved
- **Newest-First Agent & Subagent Ordering**: Orders main session and subagent cards newest-first by creation time so newly launched subagents and sessions appear immediately at the top.

## [1.2.1] - 2026-12-05

### Added
- **Built-In Subagent Quota Awareness**: Added plugin-level agent guidelines so primary agents automatically check remaining 5-hour quota on an adaptive schedule before launching subagents and prompt for confirmation when quota is critically low.

## [1.2.0] - 2026-12-05

### Added
- **Clickable History Timespan Filters**: Added clickable `Active Agents` (2-minute idle window) and clock-icon history timespan filters (`5m`, `10m`, `20m`, `30m`, `1h`) in the Native Aux Pane dashboard so you can seamlessly explore recently completed main and subagent sessions alongside live agents.
- **Per-Agent Activity Statistics & Active Step Badges**: Always displays core activity stats (turns, tool calls, skills used, and files read, created, and edited) on main agent cards alongside full-width top 3 tool footers, subagent activity stats in Detailed view, deterministic color-coded role, skill, and tool badges for instant visual grouping, and live active step badges in card headers with full step-list tooltips on hover.
- **Sticky Simple / Detailed View Toggle**: Added a persistent header view toggle (`View: Detailed` / `View: Simple`) that keeps core stats visible on main cards while toggling top-tool footers on main cards and full activity details on subagent cards.

### Improved
- **Responsive Two-Column Detailed Card Layout**: Automatically arranges detailed main and subagent cards into a clean two-column layout—pairing progress bars alongside activity statistics—when sufficient horizontal space is available, while stacking vertically in narrower panes.
- **Inline Health Color-Coded Progress Bars**: Added full-width, health color-coded progress bars beneath every Context, Cache, and Compaction metric on both main and subagent cards for fast visual scanning.
- **Active Card Highlighting**: Highlights the currently active main or subagent card with an accent border and subtle tinted surface so your active conversation stands out at a glance.
- **Creation-Order Session Stability**: Keeps both main sessions and subagents ordered strictly by original creation time for predictable, stable navigation across active and concurrent sessions.
- **Full Two-Row Clickable Card Headers**: Makes both top header rows (status, title, role, and model) clickable on main and subagent cards with subtle neutral hover feedback and switch tooltips for effortless one-click conversation navigation.

## [1.1.3] - 2026-11-27

### Improved
- **Automated Release Notes**: Updated the GitHub Actions release workflow to automatically extract and publish the matching `CHANGELOG.md` entry for each tagged release.

## [1.1.2] - 2026-11-27

### Added
- **Package Provenance & Runtime Alignment**: Aligned package and plugin manifest metadata with repository provenance, issue tracker, homepage links, and Node.js 22+ runtime compatibility.

## [1.1.1] - 2026-11-27

### Added
- **Live Lifecycle Hook Telemetry**: Synchronizes session startup summaries and proactive pre-turn compaction advisories with live Language Server token usage, displaying total context window utilization alongside cached-to-total prompt cache efficiency.
- **Resilient Model & Offline Cache Estimation**: Automatically enriches missing model metadata from live session telemetry when available and scans deeper into conversation history for accurate prompt cache ratios during offline operation.
- **Stable Subagent Ordering & Idle Grace Window**: Keeps subagent cards in consistent alphabetical order during concurrent activity and retains recently completed subagents in an idle state for two minutes before clearing them from the active agents tree.

## [1.1.0] - 2026-11-26

### Added
- **Streamlined Plugin Identity & Automatic Directory Migration**: Shortened the plugin identifier to `token-tracker` so global installs target `~/.gemini/config/plugins/token-tracker` (and workspace installs target `.gemini/plugins/token-tracker`) while automatically cleaning up any prior installation directory during install or uninstall.
- **Native Aux Pane Active Agents Tree Dashboard**: Redesigned the sidecar dashboard into an organized hierarchy grouping main sessions alongside their active subagents, with two-row main agent headers showing conversation titles, agent role badges (`main` or specialized roles), and model names cleanly without crowding.
- **Circular Progress Rings Default View**: Subagent cards now default to the circular SVG progress rings view for instant visual scanning across Context, Cache, and Compaction, with a header toggle (`Subagents: Rings` / `Subagents: Text`) to switch between rings and compact metrics.
- **Health Color-Coded Rings & Quota Bars**: Applied consistent green, amber, and red health thresholds across all quota bars and circular progress rings, anchored at the 6 o'clock orientation for clean visual alignment.
- **Mirrored Live Conversation Status & Clickable Navigation**: Displays live status indicators matching Antigravity's native states (processing spinner, waiting for response, error, and idle duration) alongside clickable conversation and subagent titles for one-click navigation.
- **Accurate Per-Model Compaction Thresholds**: Tailored automatic compaction countdowns to Antigravity's per-model checkpointer trigger limits (`512k` for Gemini 4, `256k` for Gemini 3.x Flash, `128k` for Gemini 2.5, `160k` for 200k Claude models, `512k` for 1M Claude models, and `80k` for GPT-OSS 120B).
- **Live Prompt Cache Accuracy & Auto-Refreshing Quotas**: Synchronizes exact prompt cache hits and auto-refreshes 5-hour and weekly quotas every poll cycle without requiring manual refreshes.
- **On-Demand Status Tool (`token_tracker_status`)**: Registered status tool allowing agents to inspect active context usage, prompt cache efficiency, subagent activity, and optional quota summaries on demand in Markdown or JSON.

## [1.0.0] - 2026-11-25

### Added
- **Hybrid Telemetry Architecture**: Initial release combining read-only conversation database monitoring, Language Server Connect-RPC quota telemetry, and a loopback telemetry server.
- **Comprehensive Model Catalog**: Context window sizing, display names, and quota group classification across Gemini, Claude, OpenAI, DeepSeek, and Grok models.
- **Native Aux Pane Sidecar UI**: Real-time dashboard with 4-across Gemini and 3P quota telemetry cards and Antigravity light/dark theme synchronization.
- **Lifecycle Hooks & Unified CLI**: Automated session tracking, proactive compaction advisory warnings, and 1-click `npx` install/uninstall commands.
