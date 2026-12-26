/**
 * Agent History Window Configuration & Candidate Collection Helpers.
 * Resolves clickable idle-window presets ("2m" Active Agents and "5m"-"1h" history filters)
 * and collects prioritized candidate conversation IDs for Agent Tree discovery.
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  validateSafeConversationId,
  validatePositiveInt,
  validateNonNegativeNumber,
  verifyConfinedRegularFile,
  listCascadeEntries,
  getWalMtimeMs,
  isWithinIdleGrace,
  isCascadeSubagentEntry
} from "./active-status.js";

const CORTEX_STEP_STATUS_RUNNING = 2;
const CORTEX_STEP_STATUS_WAITING = 9;
const WAITING_STEP_LOOKBACK = 8;
const MAX_WAITING_DB_PROBE = 20;

function isScheduleTimerMetadata(rawMeta) {
  if (!rawMeta) return false;
  const text = typeof rawMeta === "string"
    ? rawMeta
    : Buffer.from(rawMeta).toString("latin1");
  return /\bschedule\b/i.test(text) && /(?:DurationSeconds|CronExpression)/.test(text);
}

function isAskQuestionMetadata(rawMeta) {
  if (!rawMeta) return false;
  const text = typeof rawMeta === "string"
    ? rawMeta
    : Buffer.from(rawMeta).toString("latin1");
  return /\bask_question\b/i.test(text);
}

/**
 * Probes a conversation SQLite database for trailing waiting-for-user / `ask_question` steps
 * (`status = 9` or trailing running `ask_question` with `status = 2`) and active running
 * `schedule` timer steps (`status = 2` with non-empty `task_details`).
 * Returns `{ isWaitingForUser: false, hasActiveTimer: false }` gracefully when unavailable.
 * @param {string} dbPath
 * @returns {{ isWaitingForUser: boolean, hasActiveTimer: boolean }}
 */
export function probeWaitingStepState(dbPath) {
  const empty = { isWaitingForUser: false, hasActiveTimer: false };
  if (typeof dbPath !== "string" || !dbPath.trim()) {
    return empty;
  }

  let db = null;
  let isWaitingForUser = false;
  let hasActiveTimer = false;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const waitRow = db
      .prepare(
        `SELECT 1 AS waiting FROM (SELECT status FROM steps ORDER BY idx DESC LIMIT ${WAITING_STEP_LOOKBACK}) WHERE status = ? LIMIT 1`
      )
      .get(CORTEX_STEP_STATUS_WAITING);
    isWaitingForUser = Boolean(waitRow);

    try {
      if (!isWaitingForUser) {
        const trailingRunning = db
          .prepare(
            `SELECT status, metadata FROM (SELECT idx, status, metadata FROM steps ORDER BY idx DESC LIMIT ${WAITING_STEP_LOOKBACK}) WHERE status = ?`
          )
          .all(CORTEX_STEP_STATUS_RUNNING);
        for (const row of trailingRunning) {
          if (isAskQuestionMetadata(row?.metadata)) {
            isWaitingForUser = true;
            break;
          }
        }
      }

      const runningRows = db
        .prepare(
          "SELECT metadata FROM steps WHERE status = ? AND task_details IS NOT NULL AND length(task_details) > 0 ORDER BY idx DESC LIMIT 8"
        )
        .all(CORTEX_STEP_STATUS_RUNNING);
      for (const row of runningRows) {
        if (isScheduleTimerMetadata(row?.metadata)) {
          hasActiveTimer = true;
          break;
        }
      }
    } catch (timerErr) {
      const msg = typeof timerErr?.message === "string" ? timerErr.message : "";
      if (!msg.includes("no such column") && !msg.includes("no such table")) {
        console.error(`[TokenTracker AgentTree] Non-fatal error probing timer steps (${dbPath}): ${msg}`);
      }
    }

    return { isWaitingForUser, hasActiveTimer };
  } catch (err) {
    const msg = typeof err?.message === "string" ? err.message : "";
    if (
      err?.code !== "ENOENT" &&
      !msg.includes("unable to open database file") &&
      !msg.includes("no such table") &&
      !msg.includes("no such column")
    ) {
      console.error(`[TokenTracker AgentTree] Non-fatal error probing waiting steps (${dbPath}): ${msg}`);
    }
    return empty;
  } finally {
    if (db) {
      try {
        db.close();
      } catch (closeErr) {
        console.error(`[TokenTracker AgentTree] Non-fatal error closing database (${dbPath}): ${closeErr.message}`);
      }
    }
  }
}

/**
 * Checks whether a conversation SQLite database has a trailing `CORTEX_STEP_STATUS_WAITING`
 * step (`status = 9`) or an active running `schedule` timer step (`status = 2`).
 * @param {string} dbPath
 * @returns {boolean}
 */
export function hasWaitingTrailingStep(dbPath) {
  const state = probeWaitingStepState(dbPath);
  return state.isWaitingForUser || state.hasActiveTimer;
}

export const IDLE_WINDOW_OPTIONS = Object.freeze({
  "2m": Object.freeze({ idleGraceMs: 120_000, includeIdleMain: false, label: "Active Agents" }),
  "5m": Object.freeze({ idleGraceMs: 300_000, includeIdleMain: true, label: "5m" }),
  "10m": Object.freeze({ idleGraceMs: 600_000, includeIdleMain: true, label: "10m" }),
  "20m": Object.freeze({ idleGraceMs: 1_200_000, includeIdleMain: true, label: "20m" }),
  "30m": Object.freeze({ idleGraceMs: 1_800_000, includeIdleMain: true, label: "30m" }),
  "1h": Object.freeze({ idleGraceMs: 3_600_000, includeIdleMain: true, label: "1h" })
});

/**
 * Normalizes and resolves a raw idle-window parameter into `{ key, idleGraceMs, includeIdleMain, label }`.
 * Maps `"active"`, `"2m"`, `null`, `undefined`, and `""` to `"2m"` (`Active Agents`).
 * @param {*} rawWindow
 * @returns {{ key: string, idleGraceMs: number, includeIdleMain: boolean, label: string }}
 */
export function resolveIdleWindowConfig(rawWindow) {
  if (rawWindow === null || rawWindow === undefined) {
    return { key: "2m", ...IDLE_WINDOW_OPTIONS["2m"] };
  }
  if (typeof rawWindow !== "string") {
    throw new TypeError("idleWindow must be a string when provided.");
  }

  const normalized = rawWindow.trim().toLowerCase();
  if (!normalized || normalized === "active" || normalized === "2m") {
    return { key: "2m", ...IDLE_WINDOW_OPTIONS["2m"] };
  }
  if (Object.prototype.hasOwnProperty.call(IDLE_WINDOW_OPTIONS, normalized)) {
    return { key: normalized, ...IDLE_WINDOW_OPTIONS[normalized] };
  }

  throw new RangeError(
    `Invalid idleWindow "${rawWindow}": expected "2m", "5m", "10m", "20m", "30m", or "1h".`
  );
}

/**
 * Collects prioritized candidate conversation IDs up to `maxScan` using live cascade
 * statuses when available or presence locks + recent `.db`/`.db-wal` files when offline.
 * @param {Object} options
 * @returns {Set<string>}
 */
export function collectCandidateConversationIds(options) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError("collectCandidateConversationIds options must be a plain object.");
  }

  const {
    resolvedDir,
    realResolvedDir,
    normalizedCascadeStatuses = null,
    lockEntries = [],
    currentId = null,
    maxScan,
    nowMs,
    idleGraceMs,
    includeIdleMain = false
  } = options;

  if (typeof resolvedDir !== "string" || !resolvedDir.trim()) {
    throw new TypeError("resolvedDir must be a non-empty string.");
  }
  if (typeof realResolvedDir !== "string" || !realResolvedDir.trim()) {
    throw new TypeError("realResolvedDir must be a non-empty string.");
  }
  if (!Array.isArray(lockEntries)) {
    throw new TypeError("lockEntries must be an array.");
  }
  if (typeof includeIdleMain !== "boolean") {
    throw new TypeError("includeIdleMain must be a boolean.");
  }

  const safeMaxScan = validatePositiveInt(maxScan, "maxScan");
  const safeNowMs = validateNonNegativeNumber(nowMs, "nowMs");
  const safeIdleGraceMs = validatePositiveInt(idleGraceMs, "idleGraceMs");

  const candidateIds = new Set();
  if (currentId) {
    candidateIds.add(currentId);
  }
  if (candidateIds.size >= safeMaxScan) {
    return candidateIds;
  }

  if (normalizedCascadeStatuses !== null) {
    const activeEntries = [];
    const idleProbeEntries = [];
    const recentIdleEntries = [];
    for (const [rawId, entry] of listCascadeEntries(normalizedCascadeStatuses)) {
      if (!entry) continue;
      let safeId;
      try {
        safeId = validateSafeConversationId(rawId, "cascadeConversationId");
      } catch (err) {
        console.error(`[TokenTracker AgentTree] Skipping unsafe cascade ID "${rawId}": ${err.message}`);
        continue;
      }
      if (entry.isIdle === false || entry.isQuestion === true || entry.isWaiting === true) {
        activeEntries.push(safeId);
        continue;
      }
      if (candidateIds.has(safeId)) continue;

      const modMs = Date.parse(entry.lastModifiedTime);
      const safeModMs = Number.isFinite(modMs) ? modMs : 0;
      idleProbeEntries.push({ id: safeId, modMs: safeModMs });

      if (
        (includeIdleMain || isCascadeSubagentEntry(entry, safeId)) &&
        isWithinIdleGrace({ lastActivityAt: entry.lastModifiedTime }, safeNowMs, safeIdleGraceMs)
      ) {
        recentIdleEntries.push({ id: safeId, modMs: safeModMs });
      }
    }

    for (const activeId of activeEntries) {
      if (candidateIds.size >= safeMaxScan) break;
      candidateIds.add(activeId);
    }

    if (candidateIds.size < safeMaxScan && idleProbeEntries.length > 0) {
      idleProbeEntries.sort((a, b) => b.modMs - a.modMs || a.id.localeCompare(b.id));
      for (const item of idleProbeEntries.slice(0, MAX_WAITING_DB_PROBE)) {
        if (candidateIds.size >= safeMaxScan) break;
        if (candidateIds.has(item.id)) continue;
        const verified = verifyConfinedRegularFile(path.join(resolvedDir, `${item.id}.db`), realResolvedDir);
        if (verified && hasWaitingTrailingStep(verified.realPath)) {
          candidateIds.add(item.id);
        }
      }
    }

    if (candidateIds.size < safeMaxScan && recentIdleEntries.length > 0) {
      recentIdleEntries.sort((a, b) => b.modMs - a.modMs || a.id.localeCompare(b.id));
      for (const item of recentIdleEntries) {
        if (candidateIds.size >= safeMaxScan) break;
        candidateIds.add(item.id);
      }
    }
    return candidateIds;
  }

  for (const lock of lockEntries) {
    if (candidateIds.size >= safeMaxScan) break;
    if (lock?.id) {
      candidateIds.add(lock.id);
    }
  }

  if (candidateIds.size < safeMaxScan) {
    let files = [];
    try {
      files = fs.readdirSync(realResolvedDir);
    } catch (err) {
      console.error(`[TokenTracker AgentTree] Failed reading conversations directory (${realResolvedDir}): ${err.message}`);
    }
    const dbEntries = [];
    for (const file of files) {
      if (!file.endsWith(".db")) continue;
      const rawId = file.slice(0, -3);
      let safeId;
      try {
        safeId = validateSafeConversationId(rawId, "conversationId");
      } catch (err) {
        console.error(`[TokenTracker AgentTree] Skipping unsafe database ID "${rawId}": ${err.message}`);
        continue;
      }
      if (candidateIds.has(safeId)) continue;
      const verified = verifyConfinedRegularFile(path.join(resolvedDir, file), realResolvedDir);
      if (!verified) continue;
      const walMtimeMs = getWalMtimeMs(resolvedDir, realResolvedDir, safeId);
      const latestMtimeMs = Math.max(verified.mtimeMs, walMtimeMs);
      dbEntries.push({ id: safeId, realPath: verified.realPath, latestMtimeMs });
    }
    dbEntries.sort((a, b) => b.latestMtimeMs - a.latestMtimeMs || a.id.localeCompare(b.id));

    for (const item of dbEntries.slice(0, MAX_WAITING_DB_PROBE)) {
      if (candidateIds.size >= safeMaxScan) break;
      if (hasWaitingTrailingStep(item.realPath)) {
        candidateIds.add(item.id);
      }
    }

    if (includeIdleMain && candidateIds.size < safeMaxScan) {
      for (const item of dbEntries) {
        if (candidateIds.size >= safeMaxScan) break;
        if (
          item.latestMtimeMs > 0 &&
          isWithinIdleGrace({ lastUpdatedAt: new Date(item.latestMtimeMs).toISOString() }, safeNowMs, safeIdleGraceMs)
        ) {
          candidateIds.add(item.id);
        }
      }
    }
  }

  return candidateIds;
}
