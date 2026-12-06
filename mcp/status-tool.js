/**
 * `token_tracker_status` Tool Schema, Validation, and Execution Handler.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ConversationTracker } from "../lib/conversation-tracker.js";
import { applyModelUsageMetrics } from "../lib/compaction.js";
import { QuotaService } from "../lib/quota-service.js";
import {
  findSubagentConversations,
  validateSafeConversationId,
  verifyConfinedRegularFile
} from "../lib/subagent-tracker.js";
import { formatStatusReport } from "./format.js";

export const DEPRECATED_PARAMS_NOTE =
  'Note: "includeQuota" and "format" are no longer needed; call {} for brief Markdown+quota or {"json":true} for JSON.';

export const TOOL_DEFINITIONS = [
  {
    name: "token_tracker_status",
    description: "Brief context, cache, compaction, and quota status (Markdown by default).",
    inputSchema: {
      type: "object",
      properties: {
        conversationId: {
          type: "string",
          description: "Target conversation ID (defaults to current)."
        },
        includeSubagents: {
          type: "boolean",
          description: "Include child subagents (default: false)."
        },
        activeOnly: {
          type: "boolean",
          description: "Filter subagents to active locks (default: false)."
        },
        json: {
          type: "boolean",
          description: "Return JSON instead of Markdown (default: false)."
        }
      }
    }
  }
];

/**
 * Checks whether a value is a non-null, non-array plain object.
 * @param {*} value
 * @returns {boolean}
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Reads an optional boolean property from an object, throwing TypeError on invalid types.
 * @param {Object} obj
 * @param {string} key
 * @param {boolean} defaultValue
 * @returns {boolean}
 */
function readOptionalBoolean(obj, key, defaultValue) {
  if (obj[key] === undefined) {
    return defaultValue;
  }
  if (typeof obj[key] !== "boolean") {
    throw new TypeError(`${key} must be a boolean.`);
  }
  return obj[key];
}

/**
 * Reads the last recorded active conversation ID from active_conversation.json.
 * @param {string} pluginDataDir
 * @returns {string|null}
 */
export function readActiveConversationId(pluginDataDir) {
  const resolvedDir = path.resolve(pluginDataDir);
  if (!fs.existsSync(resolvedDir)) {
    return null;
  }

  let realDir;
  try {
    realDir = fs.realpathSync(resolvedDir);
  } catch (err) {
    console.error(`[TokenTracker MCP] Failed resolving pluginDataDir: ${err.message}`);
    return null;
  }

  const stateFile = path.join(resolvedDir, "active_conversation.json");
  const verified = verifyConfinedRegularFile(stateFile, realDir);
  if (!verified) {
    return null;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(verified.realPath, "utf8"));
    if (typeof parsed?.conversationId === "string" && parsed.conversationId.trim().length > 0) {
      return validateSafeConversationId(parsed.conversationId, "activeConversationId");
    }
  } catch (err) {
    console.error(`[TokenTracker MCP] Failed to parse active_conversation.json: ${err.message}`);
  }
  return null;
}

/**
 * Resolves the target conversation ID using strict precedence:
 * args.conversationId -> params._meta.conversationId -> params._meta.sessionId ->
 * initialize sessionId -> ANTIGRAVITY_CONVERSATION_ID -> CONVERSATION_ID ->
 * active_conversation.json -> null.
 * @param {Object} [options]
 * @returns {string|null}
 */
export function resolveTargetConversationId({
  args = {},
  params = {},
  initSessionId = null,
  env = process.env,
  pluginDataDir = path.join(os.homedir(), ".gemini", "antigravity", "plugin_data", "token-tracker")
} = {}) {
  const candidates = [
    args?.conversationId,
    params?._meta?.conversationId,
    params?._meta?.sessionId,
    initSessionId,
    env?.ANTIGRAVITY_CONVERSATION_ID,
    env?.CONVERSATION_ID
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }

  return readActiveConversationId(pluginDataDir);
}

/**
 * Strictly validates and normalizes arguments for `token_tracker_status`.
 * @param {*} rawArgs
 * @returns {{ conversationId: string|undefined, includeSubagents: boolean, activeOnly: boolean, json: boolean, deprecatedParams: Array<string> }}
 */
export function validateStatusArguments(rawArgs = {}) {
  if (!isPlainObject(rawArgs)) {
    throw new TypeError("arguments must be a plain object.");
  }

  const conversationId = rawArgs.conversationId !== undefined
    ? validateSafeConversationId(rawArgs.conversationId, "conversationId")
    : undefined;

  const includeSubagents = readOptionalBoolean(rawArgs, "includeSubagents", false);
  const activeOnly = readOptionalBoolean(rawArgs, "activeOnly", false);

  const deprecatedParams = [];
  if (Object.hasOwn(rawArgs, "includeQuota") && rawArgs.includeQuota !== undefined) {
    deprecatedParams.push("includeQuota");
  }
  if (Object.hasOwn(rawArgs, "format") && rawArgs.format !== undefined) {
    deprecatedParams.push("format");
  }

  const json = rawArgs.json !== undefined
    ? readOptionalBoolean(rawArgs, "json", false)
    : typeof rawArgs.format === "string" && rawArgs.format.trim().toLowerCase() === "json";

  return {
    conversationId,
    includeSubagents,
    activeOnly,
    json,
    deprecatedParams
  };
}

/**
 * Executes `token_tracker_status` and returns formatted text and raw report data.
 * @param {Object} validatedArgs
 * @param {Object} [context]
 * @returns {Promise<{ text: string, report: Object }>}
 */
export async function executeTokenTrackerStatus(validatedArgs, {
  params = {},
  initSessionId = null,
  env = process.env,
  tracker = new ConversationTracker(),
  quotaService = new QuotaService(),
  pluginDataDir = path.join(os.homedir(), ".gemini", "antigravity", "plugin_data", "token-tracker")
} = {}) {
  const resolvedConvId = resolveTargetConversationId({
    args: validatedArgs,
    params,
    initSessionId,
    env,
    pluginDataDir
  });

  const safeConvId = resolvedConvId !== null
    ? validateSafeConversationId(resolvedConvId, "conversationId")
    : null;

  let metrics = tracker.getConversationMetrics(safeConvId, { strict: Boolean(safeConvId) });

  let subagentReport = null;
  if (validatedArgs.includeSubagents) {
    subagentReport = findSubagentConversations({
      rootConversationId: metrics.conversationId,
      conversationsDir: tracker.conversationsDir,
      activeOnly: validatedArgs.activeOnly,
      tracker
    });
  }

  const canFetchUsage = typeof quotaService?.getCascadeUsage === "function";
  const mainUsagePromise = metrics?.conversationId && canFetchUsage
    ? quotaService.getCascadeUsage(metrics.conversationId, metrics.stepCount, false).catch(() => null)
    : Promise.resolve(null);

  const canFetchQuota = typeof quotaService?.getQuotaSummary === "function";
  let quota = null;
  let quotaError = null;
  const quotaPromise = canFetchQuota
    ? quotaService.getQuotaSummary(false).catch((err) => {
        quotaError = err?.message || String(err);
        console.error(`[TokenTracker MCP] Quota retrieval non-fatal error: ${quotaError}`);
        return null;
      })
    : Promise.resolve(null);

  let mainUsage = null;
  [quota, mainUsage] = await Promise.all([quotaPromise, mainUsagePromise]);
  if (metrics && mainUsage) {
    metrics = applyModelUsageMetrics(metrics, mainUsage, tracker?.compactionThresholdBytes ?? null);
  }

  if (canFetchUsage && subagentReport?.subagents?.length > 0) {
    await Promise.all(
      subagentReport.subagents.map(async (sub) => {
        if (!sub?.conversationId || !sub?.metrics) return;
        const subUsage = await quotaService
          .getCascadeUsage(sub.conversationId, sub.metrics.stepCount, false)
          .catch(() => null);
        if (subUsage) {
          sub.metrics = applyModelUsageMetrics(sub.metrics, subUsage, tracker?.compactionThresholdBytes ?? null);
        }
      })
    );
  }

  const deprecationNote = Array.isArray(validatedArgs.deprecatedParams) && validatedArgs.deprecatedParams.length > 0
    ? DEPRECATED_PARAMS_NOTE
    : null;

  const report = {
    metrics,
    quota,
    quotaError,
    includeSubagents: validatedArgs.includeSubagents,
    subagentReport,
    activeOnly: validatedArgs.activeOnly,
    deprecationNote
  };

  return {
    text: formatStatusReport(report, validatedArgs.json),
    report
  };
}
