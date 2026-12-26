/**
 * Language Server Cascade Status & Step Usage Parsers.
 * Extracts normalized cascade status metadata from GetAllCascadeTrajectories
 * and exact prompt/cache token usage from GetCascadeTrajectorySteps.
 */

import {
  pickFirstNonEmptyString,
  isRecord,
  extractStepsArray,
  extractActivityStats,
  extractActiveTaskSteps
} from "./cascade-activity.js";

export { extractActivityStats, extractActiveTaskSteps };

/**
 * Parses an optional non-negative finite token count from a number or numeric string.
 * Returns null if the field is present and invalid; returns 0 when omitted.
 * @param {*} value
 * @returns {{ valid: boolean, present: boolean, value: number }}
 */
function parseTokenField(value) {
  if (value === undefined || value === null) {
    return { valid: true, present: false, value: 0 };
  }
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0
      ? { valid: true, present: true, value }
      : { valid: false, present: true, value: 0 };
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
      return { valid: false, present: true, value: 0 };
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0
      ? { valid: true, present: true, value: parsed }
      : { valid: false, present: true, value: 0 };
  }
  return { valid: false, present: true, value: 0 };
}

/**
 * Parses raw GetAllCascadeTrajectories payload into a Map keyed by conversationId.
 * @param {Object} rawData
 * @returns {Map<string, Object>}
 */
export function parseCascadeStatuses(rawData) {
  const summaries = rawData?.trajectorySummaries ?? rawData?.response?.trajectorySummaries;
  if (!isRecord(summaries)) {
    return new Map();
  }

  const statusMap = new Map();
  for (const [rawId, summary] of Object.entries(summaries)) {
    const conversationId = typeof rawId === "string" ? rawId.trim() : "";
    if (!conversationId || !isRecord(summary)) {
      continue;
    }

    const status = typeof summary.status === "string" ? summary.status.trim() : "";
    const isWaiting = status.includes("WAITING");
    const isIdle =
      !isWaiting &&
      (!status ||
        status === "CASCADE_RUN_STATUS_IDLE" ||
        status === "CASCADE_RUN_STATUS_UNSPECIFIED");

    const primaryMeta = isRecord(summary.metadata) ? summary.metadata : null;
    const fallbackMeta = isRecord(summary.trajectoryMetadata) ? summary.trajectoryMetadata : null;

    const rootConversationId = pickFirstNonEmptyString(
      primaryMeta?.rootConversationId,
      fallbackMeta?.rootConversationId,
      summary.rootConversationId
    );
    const parentConversationId = pickFirstNonEmptyString(
      primaryMeta?.parentConversationId,
      fallbackMeta?.parentConversationId,
      summary.parentConversationId
    );
    const subagentType = pickFirstNonEmptyString(
      primaryMeta?.subagentSpec?.typeName,
      fallbackMeta?.subagentSpec?.typeName,
      primaryMeta?.agentScript?.name,
      fallbackMeta?.agentScript?.name,
      summary.subagentSpec?.typeName,
      summary.agentScript?.name
    );
    const subagentRole = pickFirstNonEmptyString(
      primaryMeta?.subagentSpec?.role,
      fallbackMeta?.subagentSpec?.role,
      summary.subagentSpec?.role
    );
    const hasNonSelfRoot = Boolean(rootConversationId && rootConversationId !== conversationId);
    const hasNonSelfParent = Boolean(parentConversationId && parentConversationId !== conversationId);
    const hasSubagentSpec = Boolean(
      pickFirstNonEmptyString(
        primaryMeta?.subagentSpec?.typeName,
        fallbackMeta?.subagentSpec?.typeName,
        summary.subagentSpec?.typeName,
        subagentRole
      )
    );
    const isSubagent = hasNonSelfRoot || hasNonSelfParent || hasSubagentSpec;
    const title = pickFirstNonEmptyString(summary.summary);
    const latestTerminationReason = pickFirstNonEmptyString(summary.latestExecutorTerminationReason);

    statusMap.set(conversationId, {
      status,
      isIdle,
      isWaiting,
      isRunning:
        !isWaiting &&
        (status === "CASCADE_RUN_STATUS_RUNNING" ||
          status === "CASCADE_RUN_STATUS_BUSY" ||
          status === "CASCADE_RUN_STATUS_CANCELING"),
      isSubagent,
      rootConversationId,
      parentConversationId,
      subagentType,
      title,
      subagentRole,
      latestTerminationReason,
      createdTime: pickFirstNonEmptyString(summary.createdTime),
      lastModifiedTime: pickFirstNonEmptyString(summary.lastModifiedTime)
    });
  }

  return statusMap;
}

/**
 * Inspects the trailing steps of a GetCascadeTrajectorySteps payload for waiting state.
 * @param {Object} rawData
 * @returns {{ isWaitingForUser: boolean, waitingToolName: string|null }}
 */
export function extractStepExecutionState(rawData) {
  const steps = extractStepsArray(rawData);

  const start = Math.max(0, steps.length - 8);
  for (let i = steps.length - 1; i >= start; i -= 1) {
    const step = steps[i];
    if (step?.status === "CORTEX_STEP_STATUS_WAITING" || step?.status === 9) {
      return {
        isWaitingForUser: true,
        waitingToolName: pickFirstNonEmptyString(
          step?.metadata?.toolCall?.name,
          step?.metadata?.toolName,
          step?.toolCall?.name
        )
      };
    }
  }
  return { isWaitingForUser: false, waitingToolName: null };
}

/**
 * Scans GetCascadeTrajectorySteps response backwards for the latest valid `metadata.modelUsage`
 * and trailing waiting-for-user status.
 * @param {Object} rawData
 * @returns {{ inputTokens: number, cacheReadTokens: number, cacheCreationTokens: number, outputTokens: number, totalPromptTokens: number, model: string|null, isWaitingForUser: boolean, waitingToolName: string|null }|null}
 */
export function extractLatestModelUsage(rawData) {
  const steps = extractStepsArray(rawData);
  const { isWaitingForUser, waitingToolName } = extractStepExecutionState(rawData);

  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    const usage = step?.metadata?.modelUsage;
    if (!isRecord(usage)) continue;

    const input = parseTokenField(usage.inputTokens);
    const cacheRead = parseTokenField(usage.cacheReadTokens);
    const cacheCreation = parseTokenField(usage.cacheCreationTokens);
    const output = parseTokenField(usage.outputTokens);

    if (!input.valid || !cacheRead.valid || !cacheCreation.valid || !output.valid) continue;
    if (!input.present && !cacheRead.present && !cacheCreation.present && !output.present) continue;

    const totalPromptTokens = cacheRead.value + cacheCreation.value + input.value;
    const model = pickFirstNonEmptyString(
      usage.model,
      step?.metadata?.model,
      step?.metadata?.generatorMetadata?.model
    );

    return {
      inputTokens: input.value,
      cacheReadTokens: cacheRead.value,
      cacheCreationTokens: cacheCreation.value,
      outputTokens: output.value,
      totalPromptTokens,
      model,
      isWaitingForUser,
      waitingToolName
    };
  }

  if (isWaitingForUser) {
    return {
      inputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      outputTokens: 0,
      totalPromptTokens: 0,
      model: null,
      isWaitingForUser: true,
      waitingToolName
    };
  }

  return null;
}

/**
 * Extracts both latest model usage and activity statistics from a single
 * GetCascadeTrajectorySteps response payload.
 * @param {Object} rawData
 * @returns {{ usage: ReturnType<typeof extractLatestModelUsage>, activityStats: ReturnType<typeof extractActivityStats> }}
 */
export function extractCascadeStepTelemetry(rawData) {
  return {
    usage: extractLatestModelUsage(rawData),
    activityStats: extractActivityStats(rawData)
  };
}
