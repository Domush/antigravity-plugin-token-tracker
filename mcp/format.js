/**
 * Output Formatting Utilities for `token_tracker_status`.
 * Formats conversation telemetry, quota summaries, and subagent status into
 * ultra-brief Markdown by default or compact JSON when explicitly requested.
 */

/**
 * Normalizes an optional display string, trimming whitespace and returning null when blank.
 * @param {*} value
 * @returns {string|null}
 */
function normalizeDisplayText(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Strips internal whitespace from countdown labels (e.g., "3h 46m" -> "3h46m").
 * @param {*} countdown
 * @returns {string}
 */
function compactCountdown(countdown) {
  if (typeof countdown !== "string" || !countdown.trim()) return "N/A";
  return countdown.trim().replace(/\s+/g, "");
}

/**
 * Checks whether a quota group has non-default usage or an active reset timer.
 * @param {Object|null|undefined} group
 * @returns {boolean}
 */
function isQuotaGroupActive(group) {
  if (!group?.fiveHour || !group?.weekly) return false;
  const isWindowActive = (bucket) =>
    bucket.remainingPercent < 100 ||
    (typeof bucket.countdown === "string" &&
      bucket.countdown !== "Ready" &&
      bucket.countdown !== "N/A");
  return isWindowActive(group.fiveHour) || isWindowActive(group.weekly);
}

/**
 * Formats a single quota group concisely.
 * @param {string} label
 * @param {Object} group
 * @returns {string|null}
 */
function formatQuotaGroup(label, group) {
  if (!group?.fiveHour || !group?.weekly) return null;
  const fiveHourCd = compactCountdown(group.fiveHour.countdown);
  const weeklyCd = compactCountdown(group.weekly.countdown);
  return `${label} 5h ${group.fiveHour.remainingPercent}% (${fiveHourCd}), Wk ${group.weekly.remainingPercent}% (${weeklyCd})`;
}

/**
 * Formats the compact quota segment for the main status line.
 * @param {Object} report
 * @returns {string}
 */
function formatQuotaSegment({ metrics, quota, quotaError }) {
  if (quota) {
    const modelGroup = metrics?.model?.group;
    const hasGemini = Boolean(quota.gemini?.fiveHour && quota.gemini?.weekly);
    const hasThirdParty = Boolean(quota.thirdParty?.fiveHour && quota.thirdParty?.weekly);
    const parts = [];

    if (hasGemini && (modelGroup !== "thirdParty" || isQuotaGroupActive(quota.gemini) || !hasThirdParty)) {
      parts.push(formatQuotaGroup("G", quota.gemini));
    }
    if (hasThirdParty && (modelGroup === "thirdParty" || isQuotaGroupActive(quota.thirdParty) || !hasGemini)) {
      parts.push(formatQuotaGroup("3P", quota.thirdParty));
    }

    if (parts.length > 0) {
      return `Q: ${parts.join(" | ")}`;
    }
  }

  if (quotaError) {
    return `Q: err (${quotaError})`;
  }
  return "Q: n/a";
}

/**
 * Formats compaction headroom concisely.
 * @param {Object} comp
 * @returns {string}
 */
function formatCompactionSegment(comp) {
  const alert = comp.isNearCompaction ? " ⚠️" : "";
  if (comp.tokensRemainingFormatted) {
    return `Comp ${comp.tokensRemainingFormatted} left (${comp.percentCompacted}%)${alert}`;
  }
  return `Comp ~${comp.kbRemaining}KB left (${comp.percentCompacted}%)${alert}`;
}

/**
 * Formats an ultra-brief pipe-delimited Markdown summary for `token_tracker_status`.
 * @param {Object} report
 * @returns {string}
 */
export function formatStatusMarkdown(report) {
  const { metrics, subagentReport, activeOnly, deprecationNote } = report;
  const mainLine = [
    metrics.model.displayName,
    `Ctx ${metrics.contextWindow.currentTokensFormatted}/${metrics.contextWindow.maxTokensFormatted} (${metrics.contextWindow.percentUsed}%)`,
    `Cache ${metrics.cache.hitRatioPercent}%`,
    formatCompactionSegment(metrics.compaction),
    formatQuotaSegment(report)
  ].join(" | ");

  const lines = [mainLine];

  if (subagentReport) {
    const { subagents, scannedCount, activeCount } = subagentReport;
    if (subagents.length === 0) {
      lines.push(`Subagents: none${activeOnly ? " active" : ""} (${scannedCount} scanned)`);
    } else {
      lines.push(`Subagents (${subagents.length}/${scannedCount}, ${activeCount} active):`);
      for (const sub of subagents) {
        const m = sub.metrics;
        const roleBase = normalizeDisplayText(sub.subagentType) || "subagent";
        const roleName = normalizeDisplayText(sub.subagentName) || normalizeDisplayText(sub.subagentRole);
        const role = roleName ? `${roleBase}: ${roleName}` : roleBase;
        const stateLabel = sub.runState === "question" ? "question" : sub.runState === "waiting" ? "waiting" : sub.isActive ? "active" : "idle";
        const compLeft = m.compaction.tokensRemainingFormatted
          ? `${m.compaction.tokensRemainingFormatted} left`
          : `~${m.compaction.kbRemaining ?? 0}KB left`;
        const alert = m.compaction.isNearCompaction ? " ⚠️" : "";
        lines.push(
          `- \`${sub.conversationId}\` (${role}, ${stateLabel}): ${m.model.displayName} | Ctx ${m.contextWindow.currentTokensFormatted}/${m.contextWindow.maxTokensFormatted} (${m.contextWindow.percentUsed}%) | Cache ${m.cache.hitRatioPercent}% | Comp ${compLeft} (${m.compaction.percentCompacted}%)${alert}`
        );
      }
    }
  }

  if (deprecationNote) {
    lines.push(deprecationNote);
  }

  return lines.join("\n");
}

/**
 * Formats the status report as ultra-brief Markdown by default, or compact JSON when requested.
 * @param {Object} report
 * @param {boolean} [returnJson=false]
 * @returns {string}
 */
export function formatStatusReport(report, returnJson = false) {
  if (returnJson === true) {
    const { metrics, quota, quotaError, includeSubagents, subagentReport, deprecationNote } = report;
    const convName = normalizeDisplayText(metrics.conversationName);
    const payload = {
      conversationId: metrics.conversationId,
      ...(convName ? { conversationName: convName } : {}),
      lastModified: metrics.lastModified,
      stepCount: metrics.stepCount,
      model: metrics.model,
      contextWindow: metrics.contextWindow,
      cache: metrics.cache,
      compaction: metrics.compaction,
      quota: quota
        ? {
            gemini: quota.gemini,
            thirdParty: quota.thirdParty,
            timestamp: quota.timestamp,
            ...(quota.isStale !== undefined ? { isStale: quota.isStale } : {}),
            ...(quota.error !== undefined ? { error: quota.error } : {})
          }
        : null,
      ...(quotaError ? { quotaError } : {}),
      ...(deprecationNote ? { note: deprecationNote } : {})
    };

    if (includeSubagents && subagentReport) {
      payload.subagents = {
        items: subagentReport.subagents,
        scannedCount: subagentReport.scannedCount,
        activeCount: subagentReport.activeCount
      };
    }

    return JSON.stringify(payload);
  }

  return formatStatusMarkdown(report);
}
