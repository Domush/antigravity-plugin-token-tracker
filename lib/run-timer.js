/**
 * Agent Run-Time Resolution & State Transition Tracking.
 * Derives when an active conversation began running since it was last idle
 * (counting `waiting` / timer / background-task states continuously as running).
 */

import {
  extractStepsArray,
  isRecord,
  pickFirstNonEmptyString
} from "./cascade-activity.js";

const DEFAULT_MAX_ENTRIES = 500;
const MAX_FUTURE_SKEW_MS = 5000;

/**
 * Parses a timestamp input (ISO string, Date, or epoch ms) into a positive finite epoch ms value.
 * @param {*} value
 * @returns {number|null}
 */
export function parseValidTimestampMs(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : null;
  }
  return null;
}

/**
 * Returns true when a runState counts toward active run-time.
 * Both `running` and `waiting` (timer/background task/subagent wait) count as running.
 * @param {*} runState
 * @returns {boolean}
 */
export function isActiveRunState(runState) {
  return runState === "running" || runState === "waiting";
}

function getStepTimestampMs(step) {
  const meta = isRecord(step?.metadata) ? step.metadata : null;
  const candidate = pickFirstNonEmptyString(
    meta?.startedAt,
    meta?.createdAt,
    meta?.viewableAt,
    meta?.completedAt
  );
  return parseValidTimestampMs(candidate);
}

function getStepExecutionId(step) {
  return isRecord(step?.metadata) ? pickFirstNonEmptyString(step.metadata.executionId) : null;
}

function isUserInputStep(step) {
  const type = typeof step?.type === "string" ? step.type.trim() : "";
  return type === "CORTEX_STEP_TYPE_USER_INPUT" || type === "USER_INPUT";
}

function isCompletedTurnBoundary(step) {
  if (!isRecord(step)) return false;
  const type = typeof step.type === "string" ? step.type.trim() : "";
  const status = step.status;
  const toolName = isRecord(step.metadata)
    ? pickFirstNonEmptyString(step.metadata?.toolCall?.name, step.metadata?.toolName)
    : pickFirstNonEmptyString(step?.toolCall?.name);

  if (
    type === "CORTEX_STEP_TYPE_ASK_QUESTION" ||
    type === "ASK_QUESTION" ||
    (toolName !== null && toolName.toLowerCase() === "ask_question")
  ) {
    return true;
  }

  if (type === "CORTEX_STEP_TYPE_PLANNER_RESPONSE" || type === "PLANNER_RESPONSE") {
    const isDone = status === "CORTEX_STEP_STATUS_DONE" || status === 3;
    const hasCompletedAt = parseValidTimestampMs(step?.metadata?.completedAt) !== null;
    return isDone || hasCompletedAt;
  }

  return false;
}

/**
 * Walks a GetCascadeTrajectorySteps payload backwards to find the ISO start timestamp
 * of the current active run since the last idle turn boundary.
 * System-message wakeups (timer fires, background tasks, subagent completions) and
 * mid-run user inputs do not reset the start time.
 * @param {Object} rawData
 * @returns {string|null}
 */
export function extractActiveRunStartAt(rawData) {
  const steps = extractStepsArray(rawData);
  if (steps.length === 0) return null;

  let earliestMs = null;

  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (!isRecord(step)) continue;

    const stepMs = getStepTimestampMs(step);
    if (stepMs !== null && (earliestMs === null || stepMs < earliestMs)) {
      earliestMs = stepMs;
    }

    if (!isUserInputStep(step) || i === 0) continue;

    let prev = null;
    for (let j = i - 1; j >= 0; j -= 1) {
      if (isRecord(steps[j])) {
        prev = steps[j];
        break;
      }
    }
    if (!prev || !isCompletedTurnBoundary(prev)) continue;

    const curExecId = getStepExecutionId(step);
    const prevExecId = getStepExecutionId(prev);
    if (curExecId && prevExecId && curExecId === prevExecId) continue;

    const startMs = stepMs ?? earliestMs;
    return startMs !== null ? new Date(startMs).toISOString() : null;
  }

  return earliestMs !== null ? new Date(earliestMs).toISOString() : null;
}

/**
 * Tracks per-conversation active run start timestamps across live telemetry polls.
 * Preserves `runningSinceAt` across `running <-> waiting` transitions and clears it
 * whenever an agent enters `idle`, `error`, or `question`.
 */
export class RunTimerTracker {
  /**
   * @param {Object} [options]
   * @param {number} [options.maxEntries=500]
   */
  constructor({ maxEntries = DEFAULT_MAX_ENTRIES } = {}) {
    if (typeof maxEntries !== "number" || !Number.isSafeInteger(maxEntries) || maxEntries <= 0) {
      throw new RangeError(`maxEntries must be a positive safe integer (received ${maxEntries}).`);
    }
    this.maxEntries = maxEntries;
    this.entries = new Map();
  }

  #pruneIfNeeded() {
    if (this.entries.size <= this.maxEntries) return;
    const idleKeys = [];
    for (const [id, entry] of this.entries.entries()) {
      if (entry.activeSinceMs === null) {
        idleKeys.push({ id, lastSeenMs: entry.lastSeenMs });
      }
    }
    idleKeys.sort((a, b) => a.lastSeenMs - b.lastSeenMs);
    for (const item of idleKeys) {
      if (this.entries.size <= this.maxEntries) break;
      this.entries.delete(item.id);
    }
    if (this.entries.size > this.maxEntries) {
      const oldest = Array.from(this.entries.entries()).sort((a, b) => a[1].lastSeenMs - b[1].lastSeenMs);
      for (const [id] of oldest) {
        if (this.entries.size <= this.maxEntries) break;
        this.entries.delete(id);
      }
    }
  }

  #isAfterLastIdle(candidateMs, entry) {
    if (candidateMs === null || !entry) return candidateMs !== null;
    if (entry.lastIdleActivityMs !== null) {
      return candidateMs > entry.lastIdleActivityMs;
    }
    if (entry.lastIdleMs !== null) {
      return candidateMs >= entry.lastIdleMs;
    }
    return true;
  }

  /**
   * Resolves the ISO `runningSinceAt` timestamp for a conversation given its latest state.
   * Returns `null` when the conversation is not in an active running/waiting state.
   * @param {string|null|undefined} conversationId
   * @param {string|null|undefined} runState
   * @param {Object} [options]
   * @param {string|number|Date|null} [options.stepRunStartAt=null]
   * @param {string|number|Date|null} [options.fallbackStartAt=null]
   * @param {string|number|Date|null} [options.lastActivityAt=null]
   * @param {number} [options.nowMs=Date.now()]
   * @returns {string|null}
   */
  resolveRunningSinceAt(
    conversationId,
    runState,
    {
      stepRunStartAt = null,
      fallbackStartAt = null,
      lastActivityAt = null,
      nowMs = Date.now()
    } = {}
  ) {
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0) {
      throw new RangeError(`nowMs must be a finite non-negative number (received ${nowMs}).`);
    }

    const id = typeof conversationId === "string" ? conversationId.trim() : "";
    if (!id || id === "unknown") return null;

    const prev = this.entries.get(id) || null;
    const rawActivityMs = parseValidTimestampMs(lastActivityAt);

    if (!isActiveRunState(runState)) {
      const nextIdleActivityMs = rawActivityMs !== null
        ? (prev?.lastIdleActivityMs !== null && prev?.lastIdleActivityMs !== undefined
          ? Math.max(prev.lastIdleActivityMs, rawActivityMs)
          : rawActivityMs)
        : (prev?.lastIdleActivityMs ?? null);
      this.entries.set(id, {
        activeSinceMs: null,
        lastIdleMs: Math.floor(nowMs),
        lastIdleActivityMs: nextIdleActivityMs,
        lastSeenMs: Math.floor(nowMs)
      });
      this.#pruneIfNeeded();
      return null;
    }

    const stepMs = parseValidTimestampMs(stepRunStartAt);
    const validStepMs =
      stepMs !== null &&
      stepMs <= nowMs + MAX_FUTURE_SKEW_MS &&
      this.#isAfterLastIdle(stepMs, prev)
        ? Math.min(stepMs, Math.floor(nowMs))
        : null;

    let activeSinceMs;
    if (prev && prev.activeSinceMs !== null) {
      activeSinceMs = validStepMs !== null && validStepMs < prev.activeSinceMs
        ? validStepMs
        : prev.activeSinceMs;
    } else if (validStepMs !== null) {
      activeSinceMs = validStepMs;
    } else {
      const fallbackMs = parseValidTimestampMs(fallbackStartAt);
      const validFallbackMs =
        fallbackMs !== null &&
        fallbackMs <= nowMs + MAX_FUTURE_SKEW_MS &&
        this.#isAfterLastIdle(fallbackMs, prev)
          ? Math.min(fallbackMs, Math.floor(nowMs))
          : null;
      activeSinceMs = validFallbackMs !== null ? validFallbackMs : Math.floor(nowMs);
    }

    this.entries.set(id, {
      activeSinceMs,
      lastIdleMs: prev?.lastIdleMs ?? null,
      lastIdleActivityMs: prev?.lastIdleActivityMs ?? null,
      lastSeenMs: Math.floor(nowMs)
    });
    this.#pruneIfNeeded();
    return new Date(activeSinceMs).toISOString();
  }
}
