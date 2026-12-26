/**
 * Sidecar Telemetry Payload Builder.
 * Collects live conversation metrics, Connect-RPC usage & quota telemetry,
 * and enriched active agent trees for the Native Aux Pane dashboard.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { buildCompactionMetrics } from "../../lib/conversation-tracker.js";
import {
  applyModelUsageMetrics,
  applyModelUsageToTreeNode,
  applyActivityStatsToTreeNode
} from "../../lib/compaction.js";
import { readDashboardPrefs } from "../../lib/dashboard-prefs.js";
import { DEFAULT_CONTEXT_WINDOW, getModelCompactionThreshold } from "../../lib/models.js";
import { findActiveAgentTree } from "../../lib/agent-tree.js";
import { resolveIdleWindowConfig } from "../../lib/agent-history.js";
import { getCascadeEntry } from "../../lib/active-status.js";
import { RunTimerTracker } from "../../lib/run-timer.js";

const defaultRunTimerTracker = new RunTimerTracker();

/**
 * Normalizes an optional conversation ID string.
 * @param {*} value
 * @returns {string|null}
 */
export function normalizeConversationId(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Parses the includeAgents boolean/query flag safely (defaults to true).
 * @param {*} value
 * @returns {boolean}
 */
export function parseIncludeAgentsFlag(value) {
  if (value === undefined || value === null || value === "") return true;
  if (value === false || value === 0) return false;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "0" || normalized === "false") {
      return false;
    }
  }
  return true;
}

function readPersistedActiveConversationId() {
  try {
    const activeFile = path.join(os.homedir(), ".gemini", "antigravity", "plugin_data", "token-tracker", "active_conversation.json");
    if (fs.existsSync(activeFile)) {
      const parsed = JSON.parse(fs.readFileSync(activeFile, "utf8"));
      return normalizeConversationId(parsed.conversationId);
    }
  } catch {
    // Non-fatal state read
  }
  return null;
}

function findMatchingTreeNode(agentTree, resolvedConvId) {
  if (!agentTree?.roots) return null;
  for (const root of agentTree.roots) {
    if (root.conversationId === resolvedConvId) {
      return root;
    }
    if (Array.isArray(root.children)) {
      const childMatch = root.children.find((child) => child?.conversationId === resolvedConvId);
      if (childMatch) {
        return childMatch;
      }
    }
  }
  return null;
}

async function fetchCascadeStepTelemetry(quotaService, conversationId, stepCount = null, forceRefresh = false) {
  if (typeof quotaService?.getCascadeStepTelemetry === "function") {
    return quotaService.getCascadeStepTelemetry(conversationId, stepCount, forceRefresh);
  }
  if (typeof quotaService?.getCascadeUsage === "function") {
    const usage = await quotaService.getCascadeUsage(conversationId, stepCount, forceRefresh);
    return usage ? { usage, activityStats: null } : null;
  }
  return null;
}

/**
 * Collects metrics, quotas, cascade states, and optional active agent tree into
 * a normalized dashboard API payload.
 * @param {Object} params
 * @param {import("../../lib/conversation-tracker.js").ConversationTracker} params.tracker
 * @param {import("../../lib/quota-service.js").QuotaService} params.quotaService
 * @param {string|null} [params.preferredConvId=null]
 * @param {boolean} [params.forceRefresh=false]
 * @param {boolean} [params.includeAgents=true]
 * @param {string|null} [params.prefsPath=null]
 * @param {string|null} [params.idleWindow=null]
 * @param {RunTimerTracker} [params.runTimerTracker]
 * @param {number} [params.nowMs=Date.now()]
 * @returns {Promise<Object>}
 */
export async function buildTelemetryPayload({
  tracker,
  quotaService,
  preferredConvId = null,
  forceRefresh = false,
  includeAgents = true,
  prefsPath = null,
  idleWindow = null,
  runTimerTracker = defaultRunTimerTracker,
  nowMs = Date.now()
}) {
  const preferences = readDashboardPrefs(prefsPath);
  const requestedIdleWindow =
    idleWindow === null || idleWindow === undefined || (typeof idleWindow === "string" && !idleWindow.trim())
      ? preferences.idleWindow
      : idleWindow;
  const { key: resolvedIdleWindow, idleGraceMs, includeIdleMain } = resolveIdleWindowConfig(requestedIdleWindow);
  const explicitConvId = normalizeConversationId(preferredConvId);
  const convId = explicitConvId || readPersistedActiveConversationId();

  let metrics = null;
  let quota = null;
  let cascadeStatuses = null;
  let mainStepTelemetry = null;
  let trackerError = null;
  let quotaError = null;

  try {
    metrics = tracker.getConversationMetrics(convId, { strict: Boolean(explicitConvId) });
  } catch (err) {
    trackerError = err.message;
  }

  const quotaPromise = quotaService.getQuotaSummary(forceRefresh).catch((err) => {
    quotaError = err.message;
    return null;
  });
  const cascadePromise = includeAgents
    ? quotaService.getCascadeStatuses(forceRefresh).catch(() => null)
    : Promise.resolve(null);
  const mainStepCount = metrics?.stepCount > 0 ? metrics.stepCount : null;
  const mainStepPromise = metrics?.conversationId
    ? fetchCascadeStepTelemetry(quotaService, metrics.conversationId, mainStepCount, forceRefresh).catch(() => null)
    : Promise.resolve(null);

  [quota, cascadeStatuses, mainStepTelemetry] = await Promise.all([quotaPromise, cascadePromise, mainStepPromise]);

  const mainUsage = mainStepTelemetry?.usage ?? null;
  if (metrics && mainUsage) {
    metrics = applyModelUsageMetrics(metrics, mainUsage, tracker.compactionThresholdBytes);
  }

  let agentTree = null;
  if (includeAgents) {
    try {
      const currentConvId = metrics?.conversationId || convId || null;
      agentTree = findActiveAgentTree({
        conversationsDir: tracker.conversationsDir,
        currentConversationId: currentConvId,
        tracker,
        cascadeStatuses,
        idleGraceMs,
        includeIdleMain
      });

      if (agentTree?.roots?.length > 0) {
        const treeNodes = [];
        for (const root of agentTree.roots) {
          treeNodes.push(root);
          if (Array.isArray(root.children)) {
            treeNodes.push(...root.children);
          }
        }
        await Promise.all(
          treeNodes.map(async (node) => {
            if (!node?.conversationId) return;
            const nodeStepCount = node.stepCount > 0 ? node.stepCount : null;
            const stepTelemetry = node.conversationId === metrics?.conversationId
              ? mainStepTelemetry
              : await fetchCascadeStepTelemetry(quotaService, node.conversationId, nodeStepCount, forceRefresh).catch(() => null);
            const usage = stepTelemetry?.usage ?? null;
            if (usage) {
              applyModelUsageToTreeNode(node, usage, tracker.compactionThresholdBytes);
              const nodeCascadeEntry = getCascadeEntry(cascadeStatuses, node.conversationId);
              const isNodeRunning = Boolean(nodeCascadeEntry?.isRunning);
              const isLiveQuestion = Boolean(usage.isWaitingForUser) || Boolean(nodeCascadeEntry?.isQuestion);
              const isLiveWaiting =
                Boolean(nodeCascadeEntry?.isWaiting) ||
                (!isNodeRunning && Boolean(usage.hasActiveTimer));

              if ((isLiveQuestion || isLiveWaiting) && node.runState !== "error") {
                node.runState = isLiveQuestion ? "question" : "waiting";
                if (!node.isActive) {
                  node.isActive = true;
                  if (typeof agentTree.totalActiveCount === "number") {
                    agentTree.totalActiveCount += 1;
                  }
                }
              } else if (
                usage.isWaitingForUser === false &&
                usage.hasActiveTimer !== true &&
                (node.runState === "question" || node.runState === "waiting") &&
                !nodeCascadeEntry?.isQuestion &&
                !nodeCascadeEntry?.isWaiting
              ) {
                node.runState = isNodeRunning ? "running" : "idle";
                if (!isNodeRunning && node.isActive) {
                  node.isActive = false;
                  if (typeof agentTree.totalActiveCount === "number" && agentTree.totalActiveCount > 0) {
                    agentTree.totalActiveCount -= 1;
                  }
                }
              }
            }
            if (stepTelemetry?.activityStats) {
              applyActivityStatsToTreeNode(node, stepTelemetry.activityStats);
            }
            const nodeCascadeEntry = getCascadeEntry(cascadeStatuses, node.conversationId);
            node.runningSinceAt = runTimerTracker.resolveRunningSinceAt(node.conversationId, node.runState, {
              stepRunStartAt: stepTelemetry?.activeRunStartAt || null,
              fallbackStartAt: node.rootConversationId ? (node.createdAt || node.lastActivityAt || null) : (node.lastActivityAt || null),
              lastActivityAt: node.lastActivityAt || nodeCascadeEntry?.lastModifiedTime || null,
              nowMs
            });
          })
        );
      }
    } catch (err) {
      console.error(`[TokenTracker Sidecar] Agent tree scan non-fatal error: ${err.message}`);
    }
  }

  const resolvedConvId = metrics?.conversationId || convId || "unknown";
  const matchingNode = findMatchingTreeNode(agentTree, resolvedConvId);
  const conversationName = matchingNode?.conversationName || null;
  const cascadeEntry = resolvedConvId !== "unknown"
    ? getCascadeEntry(cascadeStatuses, resolvedConvId)
    : null;
  const subagentType = matchingNode?.subagentType || cascadeEntry?.subagentType || null;
  let resolvedRunState;
  if (matchingNode?.runState) {
    resolvedRunState = matchingNode.runState;
  } else {
    const isError = cascadeEntry?.latestTerminationReason === "EXECUTOR_TERMINATION_REASON_ERROR";
    const isQuestion = Boolean(mainUsage?.isWaitingForUser || cascadeEntry?.isQuestion);
    const isWaiting = Boolean(
      cascadeEntry?.isWaiting ||
      (!cascadeEntry?.isRunning && mainUsage?.hasActiveTimer)
    );
    const isRunning = Boolean(cascadeEntry?.isRunning);
    resolvedRunState = isError ? "error" : isQuestion ? "question" : isWaiting ? "waiting" : isRunning ? "running" : "idle";
  }
  const lastActivityAt = matchingNode?.lastActivityAt || cascadeEntry?.lastModifiedTime || metrics?.lastModified || null;
  const runningSinceAt = matchingNode
    ? (matchingNode.runningSinceAt || null)
    : runTimerTracker.resolveRunningSinceAt(resolvedConvId, resolvedRunState, {
      stepRunStartAt: mainStepTelemetry?.activeRunStartAt || null,
      fallbackStartAt: cascadeEntry?.parentConversationId || cascadeEntry?.rootConversationId
        ? (cascadeEntry?.createdTime || lastActivityAt || null)
        : (lastActivityAt || null),
      lastActivityAt,
      nowMs
    });

  return {
    ok: Boolean(metrics || quota),
    timestamp: nowMs,
    conversationId: resolvedConvId,
    ...(conversationName ? { conversationName } : {}),
    ...(subagentType ? { subagentType } : {}),
    runState: resolvedRunState,
    ...(lastActivityAt ? { lastActivityAt } : {}),
    runningSinceAt,
    stepCount: metrics?.stepCount || 0,
    model: metrics?.model || {
      id: "gemini-3.8-flash-high",
      displayName: "Gemini 3.8 Flash (High)",
      maxTokens: DEFAULT_CONTEXT_WINDOW,
      compactionTokens: getModelCompactionThreshold("gemini-3.8-flash-high"),
      group: "gemini"
    },
    contextWindow: metrics?.contextWindow || {
      currentTokens: 0,
      maxTokens: DEFAULT_CONTEXT_WINDOW,
      percentUsed: 0,
      contextBytes: 0,
      currentTokensFormatted: "0",
      maxTokensFormatted: "1.05M"
    },
    cache: metrics?.cache || {
      cachedTokens: 0,
      uncachedTokens: 0,
      totalTokens: 0,
      hitRatio: 0,
      hitRatioPercent: 0,
      cachedTokensFormatted: "0",
      uncachedTokensFormatted: "0"
    },
    compaction: metrics?.compaction || buildCompactionMetrics(0, DEFAULT_CONTEXT_WINDOW, tracker.compactionThresholdBytes, 0, "gemini-3.8-flash-high"),
    quota: quota || {
      gemini: {
        weekly: { remainingFraction: 1, remainingPercent: 100, usedPercent: 0, countdown: "Ready" },
        fiveHour: { remainingFraction: 1, remainingPercent: 100, usedPercent: 0, countdown: "Ready" }
      },
      thirdParty: {
        weekly: { remainingFraction: 1, remainingPercent: 100, usedPercent: 0, countdown: "Ready" },
        fiveHour: { remainingFraction: 1, remainingPercent: 100, usedPercent: 0, countdown: "Ready" }
      }
    },
    errors: {
      tracker: trackerError,
      quota: quotaError
    },
    activityStats: mainStepTelemetry?.activityStats ?? null,
    preferences,
    idleWindow: resolvedIdleWindow,
    ...(includeAgents ? { agentTree } : {})
  };
}
