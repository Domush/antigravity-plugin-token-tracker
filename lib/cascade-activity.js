/**
 * Language Server Cascade Activity & Active Task Parsers.
 * Extracts normalized activity statistics (turns, tool calls, top tools, skills,
 * file touch counts, and active task/step checklists) from GetCascadeTrajectorySteps.
 */

const IGNORED_NON_TOOL_STEP_TYPES = new Set([
  "CORTEX_STEP_TYPE_USER_INPUT",
  "CORTEX_STEP_TYPE_SYSTEM_MESSAGE",
  "CORTEX_STEP_TYPE_PLANNER_RESPONSE",
  "USER_INPUT",
  "SYSTEM_MESSAGE",
  "PLANNER_RESPONSE"
]);

const STEP_TYPE_TOOL_MAP = {
  CORTEX_STEP_TYPE_VIEW_FILE: "read_file",
  CORTEX_STEP_TYPE_RUN_COMMAND: "run_command",
  CORTEX_STEP_TYPE_SEARCH_WEB: "search_web",
  CORTEX_STEP_TYPE_ASK_QUESTION: "ask_question"
};

const READ_TOOL_NAMES = new Set(["read_file", "view_file"]);
const CODE_ACTION_TOOL_NAMES = new Set([
  "write_file",
  "write_to_file",
  "edit_file",
  "replace_file_content",
  "multi_replace_file_content"
]);
const SKILL_PATH_REGEX = /(?:^|\/)skills\/([^/]+)\/SKILL\.md$/i;

/**
 * Returns a trimmed non-empty string for the first valid string candidate, or null.
 * @param {...*} values
 * @returns {string|null}
 */
export function pickFirstNonEmptyString(...values) {
  for (const val of values) {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return null;
}

/**
 * Returns true if value is a non-null, non-array object.
 * @param {*} value
 * @returns {boolean}
 */
export function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/**
 * Extracts the steps array from a GetCascadeTrajectorySteps response payload.
 * @param {Object} rawData
 * @returns {Array<Object>}
 */
export function extractStepsArray(rawData) {
  if (Array.isArray(rawData?.steps)) return rawData.steps;
  if (Array.isArray(rawData?.response?.steps)) return rawData.response.steps;
  return [];
}

/**
 * Safely parses `toolCall.argumentsJson` into a plain object, or returns null.
 * @param {Object} step
 * @returns {Object|null}
 */
export function parseStepToolArguments(step) {
  const rawArgs = step?.metadata?.toolCall?.argumentsJson ?? step?.toolCall?.argumentsJson;
  if (isRecord(rawArgs)) return rawArgs;
  if (typeof rawArgs !== "string") return null;
  const trimmed = rawArgs.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Decodes URI components safely, strips `file://` scheme, and converts backslashes to `/`.
 * Preserves case for skill name extraction before Windows path lowercasing.
 * @param {*} rawPath
 * @returns {string|null}
 */
export function toSlashNormalizedPath(rawPath) {
  if (typeof rawPath !== "string") return null;
  let value = rawPath.trim();
  if (!value) return null;
  if (/%[0-9A-Fa-f]{2}/.test(value)) {
    try {
      value = decodeURIComponent(value);
    } catch {
      // Preserve raw value when percent-encoding is malformed
    }
  }
  value = value
    .replace(/^file:\/\/(?:localhost(?=\/))?/i, "")
    .replace(/\\/g, "/")
    .replace(/^\/+([a-zA-Z]:\/)/, "$1");
  return value || null;
}

/**
 * Normalizes an already slash-normalized path for cross-platform deduplication.
 * @param {string|null} slashPath
 * @returns {string|null}
 */
export function dedupeNormalizedSlashPath(slashPath) {
  if (!slashPath) return null;
  return /^[a-zA-Z]:\//.test(slashPath) ? slashPath.toLowerCase() : slashPath;
}

/**
 * Normalizes a raw file path for cross-platform deduplication.
 * @param {*} rawPath
 * @returns {string|null}
 */
export function normalizeFilePathForDedupe(rawPath) {
  return dedupeNormalizedSlashPath(toSlashNormalizedPath(rawPath));
}

/**
 * Resolves the canonical tool name for a trajectory step, or null for non-tool steps.
 * @param {Object} step
 * @returns {string|null}
 */
export function resolveStepToolName(step) {
  const stepType = typeof step?.type === "string" ? step.type.trim() : "";
  if (IGNORED_NON_TOOL_STEP_TYPES.has(stepType)) return null;

  const rawToolName = pickFirstNonEmptyString(
    step?.metadata?.toolCall?.name,
    step?.toolCall?.name
  );
  if (rawToolName) {
    return rawToolName === "call_mcp_tool"
      ? (pickFirstNonEmptyString(step?.mcpTool?.toolCall?.name) || rawToolName)
      : rawToolName;
  }
  if (STEP_TYPE_TOOL_MAP[stepType]) return STEP_TYPE_TOOL_MAP[stepType];
  if (stepType === "CORTEX_STEP_TYPE_MCP_TOOL") {
    return pickFirstNonEmptyString(step?.mcpTool?.toolCall?.name) || "mcp_tool";
  }
  if (stepType === "CORTEX_STEP_TYPE_CODE_ACTION") {
    return step?.codeAction?.actionSpec?.createFile ? "write_file" : "edit_file";
  }
  return null;
}

/**
 * Extracts the latest active task/step checklist from `update_steps` tool calls.
 * Returns null if no non-error/non-canceled `update_steps` call is found, if the
 * step list is empty, or if no `in_progress` or `pending` step remains.
 * @param {Object} rawData
 * @returns {{ currentIndex: number, totalCount: number, currentTitle: string, steps: Array<{ status: string, title: string }> }|null}
 */
export function extractActiveTaskSteps(rawData) {
  const steps = extractStepsArray(rawData);
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (!isRecord(step)) continue;
    if (
      step.status === "CORTEX_STEP_STATUS_ERROR" ||
      step.status === "CORTEX_STEP_STATUS_CANCELED"
    ) {
      continue;
    }
    if (resolveStepToolName(step) !== "update_steps") continue;

    const args = parseStepToolArguments(step);
    if (!Array.isArray(args?.steps)) return null;

    const validSteps = [];
    for (const entry of args.steps) {
      if (!isRecord(entry)) continue;
      const title = typeof entry.title === "string" ? entry.title.trim() : "";
      if (!title) continue;
      const status =
        typeof entry.status === "string" && entry.status.trim()
          ? entry.status.trim().toLowerCase()
          : "pending";
      validSteps.push({ status, title });
    }
    if (validSteps.length === 0) return null;

    let activeIdx = validSteps.findIndex((entry) => entry.status === "in_progress");
    if (activeIdx === -1) {
      activeIdx = validSteps.findIndex((entry) => entry.status === "pending");
    }
    if (activeIdx === -1) return null;

    return {
      currentIndex: activeIdx + 1,
      totalCount: validSteps.length,
      currentTitle: validSteps[activeIdx].title,
      steps: validSteps
    };
  }
  return null;
}

/**
 * Extracts normalized activity statistics (turns, tool calls, top tools, skills,
 * file counts, and active task checklist) from a GetCascadeTrajectorySteps payload.
 * @param {Object} rawData
 * @returns {{ skillsUsedCount: number, skillsUsed: string[], toolCallsCount: number, turnsCount: number, topTools: Array<{ name: string, count: number }>, filesReadCount: number, filesCreatedCount: number, filesEditedCount: number, activeTask: ReturnType<typeof extractActiveTaskSteps> }}
 */
export function extractActivityStats(rawData) {
  const steps = extractStepsArray(rawData);
  const skillsUsed = [];
  const skillsSet = new Set();
  const toolCounts = new Map();
  const filesRead = new Set();
  const filesCreated = new Set();
  const filesEdited = new Set();
  let toolCallsCount = 0;
  let turnsCount = 0;

  const recordSkill = (skillName) => {
    const clean = typeof skillName === "string" ? skillName.trim() : "";
    if (!clean || skillsSet.has(clean)) return;
    skillsSet.add(clean);
    skillsUsed.push(clean);
  };

  for (const step of steps) {
    if (!isRecord(step)) continue;
    if (step.type === "CORTEX_STEP_TYPE_PLANNER_RESPONSE") turnsCount += 1;

    const toolName = resolveStepToolName(step);
    if (toolName) {
      toolCallsCount += 1;
      toolCounts.set(toolName, (toolCounts.get(toolName) || 0) + 1);
    }

    const isFailedOrCanceled =
      step.status === "CORTEX_STEP_STATUS_ERROR" || step.status === "CORTEX_STEP_STATUS_CANCELED";
    if (isFailedOrCanceled) continue;

    const args = parseStepToolArguments(step);
    if (toolName === "load_skill" || toolName === "use_skill") {
      recordSkill(pickFirstNonEmptyString(args?.skill, args?.name));
    }

    const isReadStep =
      step.type === "CORTEX_STEP_TYPE_VIEW_FILE" ||
      (toolName !== null && READ_TOOL_NAMES.has(toolName));
    if (isReadStep) {
      const rawReadPath = pickFirstNonEmptyString(
        step?.viewFile?.absolutePathUri,
        args?.Path,
        args?.AbsolutePath,
        args?.path
      );
      const slashPath = toSlashNormalizedPath(rawReadPath);
      if (slashPath) {
        const skillMatch = SKILL_PATH_REGEX.exec(slashPath);
        if (skillMatch) recordSkill(skillMatch[1]);
        const dedupePath = dedupeNormalizedSlashPath(slashPath);
        if (dedupePath) filesRead.add(dedupePath);
      }
      continue;
    }

    const isCodeActionStep =
      step.type === "CORTEX_STEP_TYPE_CODE_ACTION" ||
      (toolName !== null && CODE_ACTION_TOOL_NAMES.has(toolName));
    if (!isCodeActionStep) continue;

    const editResult = step?.codeAction?.actionResult?.edit;
    const createSpec = step?.codeAction?.actionSpec?.createFile;
    const rawCodePath = pickFirstNonEmptyString(
      editResult?.absoluteUri,
      editResult?.file?.absoluteUri,
      createSpec?.path?.absoluteUri,
      step?.codeAction?.actionSpec?.command?.file?.absoluteUri,
      args?.Path,
      args?.TargetFile,
      args?.AbsolutePath,
      args?.path
    );
    const dedupePath = normalizeFilePathForDedupe(rawCodePath);
    if (!dedupePath) continue;

    const hasEditResult = isRecord(editResult);
    const isCreate =
      editResult?.createFile === true ||
      (!hasEditResult && Boolean(createSpec) && !createSpec?.overwrite && args?.Overwrite !== true) ||
      (!hasEditResult && (toolName === "write_file" || toolName === "write_to_file") && args?.Overwrite !== true);

    if (isCreate) {
      filesCreated.add(dedupePath);
    } else {
      filesEdited.add(dedupePath);
    }
  }

  const topTools = Array.from(toolCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 3);

  return {
    skillsUsedCount: skillsUsed.length,
    skillsUsed,
    toolCallsCount,
    turnsCount,
    topTools,
    filesReadCount: filesRead.size,
    filesCreatedCount: filesCreated.size,
    filesEditedCount: filesEdited.size,
    activeTask: extractActiveTaskSteps(rawData)
  };
}
