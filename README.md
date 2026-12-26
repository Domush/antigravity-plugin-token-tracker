# Antigravity Token Tracker

Real-time context window usage, prompt cache efficiency, compaction headroom, and 5-hour/weekly quota telemetry for Google Antigravity—right in the native Aux Pane.

<img width="823" height="938" alt="Token Tracker dashboard preview" src="https://github.com/user-attachments/assets/92169136-608d-400e-8486-f6272dfaecbf" />

## Features

- **Context Window Tracking**: Live token usage, capacity, and percentage utilization across Gemini, Claude, OpenAI, DeepSeek, and Grok models.
- **Prompt Cache Efficiency**: Shows cached vs. newly computed prompt tokens and your live cache hit ratio.
- **Compaction Headroom**: Tracks remaining tokens and KB before automatic context compaction, with proactive turn-time warnings as you approach each model's limit.
- **Quota Monitoring**: Live 5-hour and weekly limits with reset countdowns for both Gemini and Claude/GPT models.
- **Native Aux Pane Dashboard**: Clean, theme-aware sidecar view that tracks your active conversations and subagents without modifying the Antigravity app.

## Installation

Install globally into Antigravity using `npx`:

> **Note:** Antigravity requires a copied plugin directory rather than a symlink or junction. The `npx` command below installs a clean copy automatically.

```bash
npx antigravity-plugin-token-tracker install
```

### CLI Commands

| Command | Description |
| :--- | :--- |
| `npx antigravity-plugin-token-tracker install` | Installs globally to `~/.gemini/config/plugins/token-tracker/` (checks for existing Marketplace installs first; pass `--force` to install alongside) |
| `npx antigravity-plugin-token-tracker install --workspace` | Installs into the current workspace (`.gemini/plugins/token-tracker/`) |
| `npx antigravity-plugin-token-tracker uninstall` | Removes the standalone global install (leaves Marketplace-managed copies untouched) |
| `npx antigravity-plugin-token-tracker uninstall --workspace` | Removes the workspace install |
| `npx antigravity-plugin-token-tracker --version` | Prints the current CLI version |
| `npx antigravity-plugin-token-tracker --help` | Shows usage and options |

## Dashboard Overview

- **Quota Strip**: Four color-coded bars across the top showing remaining `Gemini 5-Hour`, `Gemini Weekly`, `Claude/GPT 5-Hour`, and `Claude/GPT Weekly` limits with reset countdowns.
- **Active Agents Tree**: Groups main sessions with their child subagents, newest first, with one-click card headers to switch conversations.
- **Live Status & Timing**: Clear visual states for processing, awaiting user response, waiting on background tasks or timers, error, and idle—with live run-time and idle durations.
- **Card Metrics**: Progress bars for Context, Cache, and Compaction paired with turns, tool calls, file counts (`Read`, `Created`, `Edited`), active step badges, and `Skills` / `Tools` strips.
- **Persistent Filters & View Modes**: Choose `Active Agents` or a recent history window (`5m`, `10m`, `20m`, `30m`, `1h`), and toggle between `Detailed` and `Simple` views. Both settings persist across conversations.
- **Responsive Theme Support**: Automatically matches Antigravity's light and dark themes and scales subagent cards across multiple columns on wide panes.

## Agent Status Tool & Quota Guardrails

Token Tracker registers the `token_tracker_status` tool automatically so agents can inspect telemetry on demand without bloating every prompt:

- Returns a compact Markdown summary (or optional JSON) of active context usage, cache efficiency, compaction headroom, subagents, and live 5-hour/weekly quotas.
- Includes built-in guidelines that check remaining 5-hour quota before launching subagents and prompt for confirmation when quota runs critically low.

## Project Structure

```
antigravity-plugin-token-tracker/
├── assets/         # Plugin icon
├── bin/            # npx CLI (install / uninstall)
├── hooks/          # Turn-time compaction advisory hook
├── lib/            # Model catalog, compaction math, quota RPC, and telemetry
├── mcp/            # On-demand token_tracker_status tool server
├── rules/          # Built-in subagent quota awareness guidelines
├── sidecars/       # Native Aux Pane dashboard UI and server
├── scripts/        # Static audit gate
└── tests/          # Unit and integration test suite
```

## Development

```bash
# Run the test suite
npm test

# Run the static audit gate
npm run audit-gate
```
