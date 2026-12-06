# Token Tracker Agent Guidelines

## 5-Hour Usage Checks Before Subagent Invocation

Main (primary) agents MUST monitor remaining 5-hour quota via the `token_tracker_status` MCP tool before invoking subagents to ensure sufficient usage remains for the task. Always pass `{"format": "markdown", "includeQuota": true}` to `token_tracker_status`, as by default it only returns agent stats without quota:

- **Check Cadence (based on last known remaining 5-hour usage):**
  - **Above 70%:** Check every 4th subagent call.
  - **Above 50% (up to 70%):** Check every 3rd subagent call.
  - **Above 30% (up to 50%):** Check every other (2nd) subagent call.
  - **At or below 30%:** Check before every subagent call.
- **User Confirmation Thresholds:** Call the `ask_question` tool to verify with the user whether to continue or pause if remaining 5-hour usage is:
  - **Below 5%**, OR
  - **Below 10%** and about to begin a large subagent task.
