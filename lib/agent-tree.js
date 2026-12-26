/**
 * Active Agent Tree Discovery.
 * Uses live Language Server cascade run statuses (with recent .db/.db-wal/.lock fallback
 * when offline) to build a condensed root -> active subagent tree with context, cache,
 * and compaction telemetry.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { ConversationTracker } from "./conversation-tracker.js";
import { inspectDatabaseMetadata } from "./subagent-tracker.js";
import { DEFAULT_CONTEXT_WINDOW } from "./models.js";
import {
  DEFAULT_ACTIVE_RECENCY_MS,
  validateSafeConversationId,
  validatePositiveInt,
  validateNonNegativeNumber,
  verifyConfinedRegularFile,
  validateCascadeStatuses,
  getCascadeEntry,
  readPresenceLocks,
  getWalMtimeMs,
  readConversationTitleMap,
  resolveConversationActiveState,
  isWithinIdleGrace,
  compareNodesByCreated
} from "./active-status.js";
import { collectCandidateConversationIds, probeWaitingStepState } from "./agent-history.js";

const DEFAULT_TREE_MAX_SCAN = 50;
const MAX_ANCESTOR_DEPTH = 16;

/**
 * Validates and normalizes an optional conversation ID, returning null if missing or unsafe.
 * @param {*} rawId
 * @param {string} label
 * @returns {string|null}
 */
function normalizeOptionalSafeId(rawId, label) {
  if (typeof rawId !== "string" || !rawId.trim()) {
    return null;
  }
  try {
    return validateSafeConversationId(rawId, label);
  } catch (err) {
    console.error(`[TokenTracker AgentTree] Skipping unsafe ${label} "${rawId}": ${err.message}`);
    return null;
  }
}

/**
 * Formats a conversation's metrics into a condensed UI tree node.
 * @param {Object} params
 * @returns {Object}
 */
function buildCondensedNode({
  conversationId,
  rootConversationId,
  conversationName,
  subagentType,
  subagentName,
  isCurrent,
  isActive,
  runState,
  createdAt,
  lastActivityAt,
  lastUpdatedAt,
  metrics
}) {
  const shortId = conversationId.length > 8 ? conversationId.slice(0, 8) : conversationId;
  const comp = metrics.compaction || {};
  const cache = metrics.cache || {};
  const resolvedUpdatedAt = lastUpdatedAt || metrics.lastModified || null;
  return {
    conversationId,
    shortId,
    rootConversationId: rootConversationId || null,
    conversationName: conversationName || null,
    subagentType: subagentType || null,
    subagentName: subagentName || null,
    isCurrent: Boolean(isCurrent),
    isActive: Boolean(isActive),
    runState: runState || (isActive ? "running" : "idle"),
    createdAt: createdAt || null,
    lastActivityAt: lastActivityAt || resolvedUpdatedAt || null,
    stepCount: metrics.stepCount || 0,
    lastUpdatedAt: resolvedUpdatedAt,
    modelId: metrics.model?.id || null,
    modelName: metrics.model?.displayName || "Unknown",
    maxTokens: metrics.model?.maxTokens || DEFAULT_CONTEXT_WINDOW,
    compactionTokens: metrics.model?.compactionTokens ?? null,
    cumulativeHistoryBytes: comp.cumulativeHistoryBytes ?? 0,
    currentTokensFormatted: metrics.contextWindow?.currentTokensFormatted || "0",
    maxTokensFormatted: metrics.contextWindow?.maxTokensFormatted || "1.05M",
    percentUsed: metrics.contextWindow?.percentUsed ?? 0,
    cachedTokensFormatted: cache.cachedTokensFormatted || "0",
    totalCacheTokensFormatted: cache.totalTokensFormatted || metrics.contextWindow?.currentTokensFormatted || "0",
    hitRatioPercent: cache.hitRatioPercent ?? 0,
    activeTokensFormatted: comp.activeTokensFormatted || null,
    thresholdTokensFormatted: comp.thresholdTokensFormatted || null,
    trajectoryKb: comp.trajectoryKb ?? 0,
    thresholdKb: comp.thresholdKb ?? 0,
    tokensRemainingFormatted: comp.tokensRemainingFormatted || null,
    kbRemaining: comp.kbRemaining ?? 0,
    percentCompacted: comp.percentCompacted ?? 0,
    isNearCompaction: Boolean(comp.isNearCompaction),
    children: []
  };
}

/**
 * Inspects a single conversation ID safely and returns a condensed node or null on error.
 * @param {string} conversationId
 * @param {Object} context
 * @returns {Object|null}
 */
function loadConversationNode(conversationId, {
  resolvedDir,
  realResolvedDir,
  lockMap,
  cascadeStatuses,
  titleMap,
  activeRecencyMs,
  nowMs,
  currentId,
  tracker
}) {
  const dbPath = path.join(resolvedDir, `${conversationId}.db`);
  const verified = verifyConfinedRegularFile(dbPath, realResolvedDir);
  if (!verified) {
    return null;
  }

  let metadata;
  try {
    metadata = inspectDatabaseMetadata(verified.realPath, null);
  } catch (err) {
    console.error(`[TokenTracker AgentTree] Non-fatal error inspecting "${conversationId}": ${err.message}`);
    return null;
  }

  let metrics;
  try {
    metrics = tracker.getConversationMetrics(conversationId, { strict: true });
  } catch (err) {
    console.error(`[TokenTracker AgentTree] Non-fatal error reading metrics for "${conversationId}": ${err.message}`);
    return null;
  }

  const cascadeEntry = getCascadeEntry(cascadeStatuses, conversationId);
  const candidateRoots = [
    metadata.rootConversationId,
    cascadeEntry?.rootConversationId,
    cascadeEntry?.parentConversationId
  ];
  let normalizedRoot = null;
  for (const candidate of candidateRoots) {
    const safeCandidate = normalizeOptionalSafeId(candidate, "rootConversationId");
    if (safeCandidate && safeCandidate !== conversationId) {
      normalizedRoot = safeCandidate;
      break;
    }
  }
  const hasLock = lockMap.has(conversationId);
  const lockMtimeMs = hasLock ? lockMap.get(conversationId) : 0;
  const walMtimeMs = getWalMtimeMs(resolvedDir, realResolvedDir, conversationId);
  const latestMtimeMs = Math.max(verified.mtimeMs, walMtimeMs);

  const baseIsActive = resolveConversationActiveState({
    conversationId,
    cascadeStatuses,
    hasLock,
    lockMtimeMs,
    dbMtimeMs: verified.mtimeMs,
    walMtimeMs,
    activeRecencyMs,
    nowMs
  });

  const cascadeTitle = typeof cascadeEntry?.title === "string" && cascadeEntry.title.trim()
    ? cascadeEntry.title.trim()
    : null;
  const dbTitle = titleMap instanceof Map ? (titleMap.get(conversationId) || null) : null;
  const subagentName = typeof cascadeEntry?.subagentRole === "string" && cascadeEntry.subagentRole.trim()
    ? cascadeEntry.subagentRole.trim()
    : null;
  const lastUpdatedAt = latestMtimeMs > 0 ? new Date(latestMtimeMs).toISOString() : null;
  const cascadeCreatedAt = typeof cascadeEntry?.createdTime === "string" && cascadeEntry.createdTime.trim()
    ? cascadeEntry.createdTime.trim()
    : null;
  const hasBirthtime = Number.isFinite(verified.birthtimeMs) && verified.birthtimeMs > 0;
  const hasMtime = Number.isFinite(verified.mtimeMs) && verified.mtimeMs > 0;
  const fallbackCreatedAt = hasBirthtime
    ? new Date(hasMtime ? Math.min(verified.birthtimeMs, verified.mtimeMs) : verified.birthtimeMs).toISOString()
    : lastUpdatedAt;
  const createdAt = cascadeCreatedAt || fallbackCreatedAt;
  const isCascadeRunning = Boolean(cascadeEntry?.isRunning);
  const isError = !isCascadeRunning && cascadeEntry?.latestTerminationReason === "EXECUTOR_TERMINATION_REASON_ERROR";
  const dbWaitState = probeWaitingStepState(verified.realPath);
  const isQuestion = Boolean(cascadeEntry?.isQuestion) || dbWaitState.isWaitingForUser;
  const isWaiting = Boolean(cascadeEntry?.isWaiting) || (!isCascadeRunning && dbWaitState.hasActiveTimer);
  const isRunning = isCascadeRunning || (baseIsActive && !isError);
  const isActive = ((isQuestion || isWaiting) && !isError) ? true : baseIsActive;
  const runState = isError ? "error" : isQuestion ? "question" : isWaiting ? "waiting" : isRunning ? "running" : "idle";
  const lastActivityAt = cascadeEntry?.lastModifiedTime || lastUpdatedAt;

  return buildCondensedNode({
    conversationId,
    rootConversationId: normalizedRoot,
    conversationName: cascadeTitle || dbTitle || null,
    subagentType: metadata.subagentType || cascadeEntry?.subagentType || null,
    subagentName,
    isCurrent: Boolean(currentId && conversationId === currentId),
    isActive,
    runState,
    createdAt,
    lastActivityAt,
    lastUpdatedAt,
    metrics
  });
}

/**
 * Builds a condensed tree of active main and subagent conversations.
 * @param {Object} [options]
 * @param {string} [options.conversationsDir]
 * @param {string|null} [options.currentConversationId=null]
 * @param {number} [options.maxScan=50]
 * @param {ConversationTracker|null} [options.tracker=null]
 * @param {Map<string, Object>|Object|null} [options.cascadeStatuses=null]
 * @param {number} [options.activeRecencyMs=120000]
 * @param {number} [options.idleGraceMs=120000]
 * @param {boolean} [options.includeIdleMain=false]
 * @param {number} [options.nowMs=Date.now()]
 * @returns {{ roots: Array<Object>, totalActiveCount: number, mainCount: number, subagentCount: number }}
 */
export function findActiveAgentTree(options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError("findActiveAgentTree options must be a plain object.");
  }

  const {
    conversationsDir,
    currentConversationId = null,
    maxScan = DEFAULT_TREE_MAX_SCAN,
    tracker = null,
    cascadeStatuses = null,
    activeRecencyMs = DEFAULT_ACTIVE_RECENCY_MS,
    idleGraceMs = DEFAULT_ACTIVE_RECENCY_MS,
    includeIdleMain = false,
    nowMs = Date.now()
  } = options;

  if (typeof includeIdleMain !== "boolean") {
    throw new TypeError("includeIdleMain must be a boolean.");
  }
  const safeMaxScan = validatePositiveInt(maxScan, "maxScan");
  const safeActiveRecencyMs = validatePositiveInt(activeRecencyMs, "activeRecencyMs");
  const safeIdleGraceMs = validatePositiveInt(idleGraceMs, "idleGraceMs");
  const safeNowMs = validateNonNegativeNumber(nowMs, "nowMs");
  const normalizedCascadeStatuses = validateCascadeStatuses(cascadeStatuses);

  let currentId = null;
  if (currentConversationId !== null && currentConversationId !== undefined) {
    if (typeof currentConversationId !== "string") {
      throw new TypeError("currentConversationId must be a string or null.");
    }
    if (currentConversationId.trim().length > 0) {
      currentId = validateSafeConversationId(currentConversationId, "currentConversationId");
    }
  }

  if (tracker !== null && tracker !== undefined) {
    if (typeof tracker !== "object" || typeof tracker.getConversationMetrics !== "function") {
      throw new TypeError("tracker must be a ConversationTracker instance with getConversationMetrics().");
    }
  }

  let resolvedDir;
  if (conversationsDir !== undefined && conversationsDir !== null) {
    if (typeof conversationsDir !== "string" || !conversationsDir.trim()) {
      throw new TypeError("conversationsDir must be a non-empty string when provided.");
    }
    resolvedDir = path.resolve(conversationsDir);
  } else {
    const defaultDir = tracker?.conversationsDir || path.join(os.homedir(), ".gemini", "antigravity", "conversations");
    resolvedDir = path.resolve(defaultDir);
  }

  if (!fs.existsSync(resolvedDir)) {
    return { roots: [], totalActiveCount: 0, mainCount: 0, subagentCount: 0 };
  }
  if (!fs.statSync(resolvedDir).isDirectory()) {
    throw new Error(`conversationsDir is not a directory: ${resolvedDir}`);
  }

  const realResolvedDir = fs.realpathSync(resolvedDir);
  const effectiveTracker = tracker || new ConversationTracker({ conversationsDir: resolvedDir });
  const { entries: lockEntries, lockMap } = readPresenceLocks(resolvedDir, "TokenTracker AgentTree");

  const candidateIds = collectCandidateConversationIds({
    resolvedDir,
    realResolvedDir,
    normalizedCascadeStatuses,
    lockEntries,
    currentId,
    maxScan: safeMaxScan,
    nowMs: safeNowMs,
    idleGraceMs: safeIdleGraceMs,
    includeIdleMain
  });

  const antigravityRootDir = path.dirname(resolvedDir);
  const idsNeedingTitle = [];
  for (const id of candidateIds) {
    const entry = getCascadeEntry(normalizedCascadeStatuses, id);
    const hasCascadeTitle = typeof entry?.title === "string" && entry.title.trim().length > 0;
    if (!hasCascadeTitle) {
      idsNeedingTitle.push(id);
    }
  }
  const titleMap = idsNeedingTitle.length > 0
    ? readConversationTitleMap(antigravityRootDir, idsNeedingTitle)
    : new Map();

  const loadCtx = {
    resolvedDir,
    realResolvedDir,
    lockMap,
    cascadeStatuses: normalizedCascadeStatuses,
    titleMap,
    activeRecencyMs: safeActiveRecencyMs,
    nowMs: safeNowMs,
    currentId,
    tracker: effectiveTracker
  };

  const nodeMap = new Map();
  for (const id of candidateIds) {
    const node = loadConversationNode(id, loadCtx);
    if (node) {
      nodeMap.set(id, node);
    }
  }

  const shouldRetainSubagent = (node) =>
    Boolean(node && (node.isCurrent || node.isActive || node.runState === "question" || node.runState === "waiting" || isWithinIdleGrace(node, safeNowMs, safeIdleGraceMs)));

  // Retain currently viewed, active, waiting, and recently-idle subagents within the grace window
  const retainedSubagents = [];
  for (const [id, node] of nodeMap.entries()) {
    if (node.rootConversationId) {
      if (!shouldRetainSubagent(node)) {
        nodeMap.delete(id);
      } else {
        retainedSubagents.push(node);
      }
    }
  }

  // Walk ancestor chains for retained subagents up to the true main root (avoiding idle intermediate promotion)
  const activeParentIds = new Set();
  for (const subNode of retainedSubagents) {
    const visited = new Set([subNode.conversationId]);
    let curParentId = subNode.rootConversationId;
    let topMainId = null;
    let nearestActiveAncestorId = null;

    for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && curParentId; depth += 1) {
      const safeParentId = normalizeOptionalSafeId(curParentId, "rootConversationId");
      if (!safeParentId || visited.has(safeParentId)) break;
      visited.add(safeParentId);

      if (!nodeMap.has(safeParentId)) {
        const parentNode = loadConversationNode(safeParentId, loadCtx);
        if (parentNode) {
          nodeMap.set(parentNode.conversationId, parentNode);
        }
      }

      const parentNode = nodeMap.get(safeParentId);
      if (!parentNode) break;

      if (!parentNode.rootConversationId) {
        topMainId = parentNode.conversationId;
        break;
      }
      if (shouldRetainSubagent(parentNode) && !nearestActiveAncestorId) {
        nearestActiveAncestorId = parentNode.conversationId;
      }
      curParentId = parentNode.rootConversationId;
    }

    const resolvedParentId = topMainId || nearestActiveAncestorId;
    if (resolvedParentId) {
      subNode.rootConversationId = resolvedParentId;
      activeParentIds.add(resolvedParentId);
    } else {
      subNode.rootConversationId = null;
    }
  }

  // Prune any out-of-grace idle intermediate subagents pulled in during ancestor traversal, plus inactive unowned main agents
  for (const [id, node] of nodeMap.entries()) {
    if (node.rootConversationId) {
      if (!shouldRetainSubagent(node)) {
        nodeMap.delete(id);
      }
    } else {
      const keepMain =
        node.isCurrent ||
        node.isActive ||
        node.runState === "question" ||
        node.runState === "waiting" ||
        activeParentIds.has(id) ||
        (includeIdleMain && isWithinIdleGrace(node, safeNowMs, safeIdleGraceMs));
      if (!keepMain) {
        nodeMap.delete(id);
      }
    }
  }

  const missingTitleIds = [...nodeMap.values()]
    .filter((n) => !n.rootConversationId && !n.conversationName)
    .map((n) => n.conversationId);
  if (missingTitleIds.length > 0) {
    const extraTitles = readConversationTitleMap(antigravityRootDir, missingTitleIds);
    for (const [id, title] of extraTitles.entries()) {
      const node = nodeMap.get(id);
      if (node) node.conversationName = title;
    }
  }

  const roots = [];
  for (const node of nodeMap.values()) {
    if (node.rootConversationId && nodeMap.has(node.rootConversationId)) {
      nodeMap.get(node.rootConversationId).children.push(node);
    } else {
      roots.push(node);
    }
  }

  for (const root of roots) {
    root.children.sort(compareNodesByCreated);
  }

  roots.sort(compareNodesByCreated);

  let totalActiveCount = 0;
  let subagentCount = 0;
  for (const root of roots) {
    if (root.isActive) totalActiveCount += 1;
    for (const child of root.children) {
      subagentCount += 1;
      if (child.isActive) totalActiveCount += 1;
    }
  }

  return {
    roots,
    totalActiveCount,
    mainCount: roots.length,
    subagentCount
  };
}
