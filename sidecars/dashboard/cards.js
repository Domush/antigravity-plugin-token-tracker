(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";

  function clampPercent(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return Math.max(0, Math.min(100, num));
  }

  function formatPercent(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return "0%";
    const rounded = Math.round(num * 10) / 10;
    return `${rounded}%`;
  }

  function healthClassUsage(pct) {
    const value = clampPercent(pct);
    if (value >= 85) return "danger";
    if (value >= 60) return "warn";
    return "ok";
  }

  function healthClassCache(pct) {
    const value = clampPercent(pct);
    if (value >= 50) return "ok";
    if (value >= 20) return "warn";
    return "danger";
  }

  function formatIdleElapsed(timestampValue) {
    if (!timestampValue) return "";
    const ms = new Date(timestampValue).getTime();
    if (!Number.isFinite(ms) || ms <= 0) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return "<1m";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    const diffDay = Math.floor(diffHr / 24);
    return `${diffDay}d`;
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      el.setAttribute(key, String(value));
    }
    return el;
  }

  function resolveCardState(node) {
    const raw = node?.runState || (node?.isActive ? "running" : "idle");
    if (raw === "running" || raw === "waiting" || raw === "error") return raw;
    return "idle";
  }

  function buildStatusIndicator(node) {
    const state = resolveCardState(node);
    const wrap = document.createElement("span");

    if (state === "running") {
      wrap.className = "status-ind status-running";
      wrap.title = "Processing";
      const svg = createSvgEl("svg", { viewBox: "0 0 16 16", class: "status-svg status-spin", "aria-hidden": "true" });
      svg.style.animationDelay = `-${Date.now() % 900}ms`;
      svg.append(
        createSvgEl("circle", { cx: 8, cy: 8, r: 5.5, fill: "none", stroke: "currentColor", "stroke-opacity": "0.24", "stroke-width": 2 }),
        createSvgEl("path", { d: "M 8 2.5 A 5.5 5.5 0 0 1 13.5 8", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" })
      );
      wrap.appendChild(svg);
      return wrap;
    }

    if (state === "waiting") {
      wrap.className = "status-ind status-waiting";
      wrap.title = "Waiting for response";
      const svg = createSvgEl("svg", { viewBox: "0 0 16 16", class: "status-svg", "aria-hidden": "true" });
      svg.append(
        createSvgEl("circle", { cx: 8, cy: 8, r: 6, fill: "none", stroke: "currentColor", "stroke-width": 1.6 }),
        createSvgEl("path", { d: "M6.2 6.2a1.8 1.8 0 0 1 3.5.6c0 1.1-1.7 1.4-1.7 2.4", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round" }),
        createSvgEl("circle", { cx: 8, cy: 11.5, r: 0.85, fill: "currentColor" })
      );
      wrap.appendChild(svg);
      return wrap;
    }

    if (state === "error") {
      wrap.className = "status-ind status-error";
      wrap.title = "Ended with error";
      const svg = createSvgEl("svg", { viewBox: "0 0 16 16", class: "status-svg", "aria-hidden": "true" });
      svg.append(
        createSvgEl("circle", { cx: 8, cy: 8, r: 6, fill: "none", stroke: "currentColor", "stroke-width": 1.6 }),
        createSvgEl("path", { d: "M8 4.6v4.1", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round" }),
        createSvgEl("circle", { cx: 8, cy: 11.3, r: 0.85, fill: "currentColor" })
      );
      wrap.appendChild(svg);
      return wrap;
    }

    const elapsed = formatIdleElapsed(node?.lastActivityAt || node?.lastUpdatedAt);
    wrap.className = "status-ind status-idle";
    wrap.title = elapsed ? `Idle (${elapsed})` : "Idle";
    const svg = createSvgEl("svg", { viewBox: "0 0 16 16", class: "status-svg", "aria-hidden": "true" });
    svg.append(
      createSvgEl("circle", { cx: 8, cy: 8, r: 5.8, fill: "none", stroke: "currentColor", "stroke-width": 1.5 }),
      createSvgEl("path", { d: "M8 4.8v3.4l2.2 1.3", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" })
    );
    wrap.appendChild(svg);
    if (elapsed) {
      const timeEl = document.createElement("span");
      timeEl.className = "status-idle-time";
      timeEl.textContent = elapsed;
      wrap.appendChild(timeEl);
    }
    return wrap;
  }

  function onSelectConversation(conversationId) {
    const id = typeof conversationId === "string" ? conversationId.trim() : "";
    if (!id || id === "--") return;
    if (typeof window.sidecar?.ui?.toggleConversation === "function") {
      window.sidecar.ui.toggleConversation(id);
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set("conversationId", id);
    window.location.href = url.toString();
  }

  function makeMetricLine(label, valueText, pctText, healthClass, pct) {
    const item = createEl("div", "metric-item");
    const row = createEl("div", "metric-line");
    row.append(
      createEl("span", "metric-k", label),
      createEl("span", "metric-v", valueText),
      createEl("span", healthClass ? `metric-tag ${healthClass}` : "metric-tag", pctText)
    );

    const clampedPct = clampPercent(pct);
    const bar = createEl("div", "metric-bar");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", label);
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(Math.round(clampedPct * 10) / 10));

    const fill = createEl("div", healthClass ? `metric-fill ${healthClass}` : "metric-fill");
    fill.style.width = `${clampedPct}%`;
    bar.appendChild(fill);

    item.append(row, bar);
    return item;
  }

  function toNonNegativeCount(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return 0;
    return Math.floor(num);
  }

  function normalizeActivityStats(rawStats) {
    const stats = rawStats && typeof rawStats === "object" ? rawStats : {};
    const skillsUsed = Array.isArray(stats.skillsUsed)
      ? stats.skillsUsed
          .filter((item) => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
      : [];
    const topTools = Array.isArray(stats.topTools)
      ? stats.topTools
          .filter((item) => item && typeof item.name === "string" && item.name.trim().length > 0)
          .slice(0, 3)
          .map((item) => ({
            name: item.name.trim(),
            count: toNonNegativeCount(item.count)
          }))
      : [];
    const rawSkillsCount = stats.skillsUsedCount;
    const skillsUsedCount = rawSkillsCount !== undefined && rawSkillsCount !== null
      ? toNonNegativeCount(rawSkillsCount)
      : skillsUsed.length;

    return {
      skillsUsedCount,
      skillsUsed,
      toolCallsCount: toNonNegativeCount(stats.toolCallsCount),
      turnsCount: toNonNegativeCount(stats.turnsCount),
      topTools,
      filesReadCount: toNonNegativeCount(stats.filesReadCount),
      filesCreatedCount: toNonNegativeCount(stats.filesCreatedCount),
      filesEditedCount: toNonNegativeCount(stats.filesEditedCount)
    };
  }

  function computeBadgeAccentColor(labelKey) {
    const normalized = typeof labelKey === "string" ? labelKey.trim().toLowerCase() : "";
    let h = 2166136261;
    for (let i = 0; i < normalized.length; i += 1) {
      h ^= normalized.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    const hue = (h >>> 0) % 360;
    return `hsl(${hue}, 82%, 58%)`;
  }

  function applyBadgeTint(el, labelKey) {
    const key = typeof labelKey === "string" ? labelKey.trim() : "";
    if (!el || !key) return;
    if (el.classList && typeof el.classList.add === "function") {
      el.classList.add("badge-tinted");
    } else {
      el.className = el.className ? `${el.className} badge-tinted` : "badge-tinted";
    }
    el.style.setProperty("--badge-accent", computeBadgeAccentColor(key));
  }

  function appendMixedParts(parentEl, parts) {
    if (!parentEl || !Array.isArray(parts)) {
      throw new TypeError("appendMixedParts requires a target element and a parts array");
    }
    let text = "";
    for (const part of parts) {
      if (part && typeof part === "object" && "num" in part) {
        const str = String(part.num);
        const strong = document.createElement("strong");
        strong.className = "stat-num";
        strong.textContent = str;
        parentEl.appendChild(strong);
        text += str;
      } else {
        const str = String(part ?? "");
        parentEl.appendChild(document.createTextNode(str));
        text += str;
      }
    }
    return text;
  }

  function setMixedContent(el, value) {
    if (Array.isArray(value)) return appendMixedParts(el, value);
    const text = String(value ?? "");
    el.textContent = text;
    return text;
  }

  function makeStatsRowShell(label) {
    const row = createEl("div", "stats-row");
    const kEl = createEl("span", "stats-k");
    kEl.title = setMixedContent(kEl, label);
    row.appendChild(kEl);
    return row;
  }

  function makeChipListRow(label, items, emptyText) {
    const row = makeStatsRowShell(label);
    const chipsWrap = createEl("div", "stats-chips");

    if (items.length === 0) {
      const noneEl = createEl("span", "stat-none");
      setMixedContent(noneEl, emptyText);
      chipsWrap.appendChild(noneEl);
    } else {
      for (const entry of items) {
        const isObj = entry && typeof entry === "object";
        const hasParts = isObj && Array.isArray(entry.parts);
        const chip = createEl("span", "stat-chip");
        const rendered = setMixedContent(chip, hasParts ? entry.parts : (isObj ? entry.text : entry));
        const itemText = isObj && entry.text !== undefined ? String(entry.text) : rendered;
        chip.title = itemText;
        applyBadgeTint(chip, isObj ? entry.key : itemText);
        chipsWrap.appendChild(chip);
      }
    }

    row.appendChild(chipsWrap);
    return row;
  }

  function makeStatsTextRow(label, valueOrParts) {
    const row = makeStatsRowShell(label);
    const vEl = createEl("span", "stats-v");
    vEl.title = setMixedContent(vEl, valueOrParts);
    row.appendChild(vEl);
    return row;
  }

  function makeTopToolsFooter(node, isSubagent) {
    const stats = normalizeActivityStats(node?.activityStats);
    const footer = createEl("div", isSubagent ? "card-footer-tools card-footer-tools-sub" : "card-footer-tools");
    const toolItems = stats.topTools.map((tool) => ({
      text: `${tool.name} (${tool.count})`,
      parts: [`${tool.name} (`, { num: tool.count }, ")"],
      key: tool.name
    }));
    footer.appendChild(makeChipListRow("Top Tools", toolItems, "None"));
    return footer;
  }

  function makeStatsSection(node, isSubagent) {
    const stats = normalizeActivityStats(node?.activityStats);
    const section = createEl("div", isSubagent ? "agent-stats agent-stats-sub" : "agent-stats");
    const skillItems = stats.skillsUsed.map((name) => ({ text: name, key: name }));
    const skillsEmpty = stats.skillsUsedCount > 0 ? [{ num: stats.skillsUsedCount }, " used"] : "None";

    section.append(
      makeStatsTextRow("Activity", ["Turns: ", { num: stats.turnsCount }, " · Tools: ", { num: stats.toolCallsCount }]),
      makeStatsTextRow("Files", [{ num: stats.filesReadCount }, " read · ", { num: stats.filesCreatedCount }, " created · ", { num: stats.filesEditedCount }, " edited"]),
      makeChipListRow(["Skills (", { num: stats.skillsUsedCount }, ")"], skillItems, skillsEmpty)
    );
    return section;
  }

  function makeMetricsStack(node, className) {
    const ctxPct = clampPercent(node.percentUsed ?? 0);
    const cachePct = clampPercent(node.hitRatioPercent ?? 0);
    const compPct = clampPercent(node.percentCompacted ?? 0);

    const ctxText = `${node.currentTokensFormatted || "0"} / ${node.maxTokensFormatted || "1.05M"}`;
    const cacheTotal = node.totalCacheTokensFormatted || node.currentTokensFormatted || "0";
    const cacheText = `${node.cachedTokensFormatted || "0"} / ${cacheTotal}`;
    const compText = (node.activeTokensFormatted && node.thresholdTokensFormatted)
      ? `${node.activeTokensFormatted} / ${node.thresholdTokensFormatted}`
      : `${node.trajectoryKb ?? 0} / ${node.thresholdKb ?? 0} KB`;

    const stack = document.createElement("div");
    stack.className = className;
    stack.append(
      makeMetricLine("Context", ctxText, formatPercent(ctxPct), healthClassUsage(ctxPct), ctxPct),
      makeMetricLine("Cache", cacheText, formatPercent(cachePct), healthClassCache(cachePct), cachePct),
      makeMetricLine("Compaction", compText, formatPercent(compPct), healthClassUsage(compPct), compPct)
    );
    return stack;
  }

  const STEP_STATUS_ICONS = { done: "✓", in_progress: "▶", failed: "✕", skipped: "–", pending: "○" };

  function buildStepBadge(activeTask) {
    const currentTitle = typeof activeTask?.currentTitle === "string" ? activeTask.currentTitle.trim() : "";
    if (!activeTask || !currentTitle) return null;

    const currentIndex = toNonNegativeCount(activeTask.currentIndex);
    const totalCount = toNonNegativeCount(activeTask.totalCount);
    const badgeText = `${currentIndex}/${totalCount}: ${currentTitle}`;

    const badge = document.createElement("span");
    badge.className = "step-badge";
    badge.textContent = badgeText;

    const steps = Array.isArray(activeTask.steps) ? activeTask.steps : [];
    const lines = steps
      .filter((step) => step && typeof step.title === "string" && step.title.trim().length > 0)
      .map((step) => {
        const icon = STEP_STATUS_ICONS[step.status] || STEP_STATUS_ICONS.pending;
        return `${icon} ${step.title.trim()}`;
      });
    badge.title = lines.length > 0 ? lines.join("\n") : badgeText;
    return badge;
  }

  function makeCardHeadRow({ rowClass, displayText, titleClass, statusNode, activeTask }) {
    const headRow = createEl("div", rowClass);
    headRow.append(statusNode, createEl("span", titleClass, displayText));
    const stepBadge = buildStepBadge(activeTask);
    if (stepBadge) headRow.appendChild(stepBadge);
    return headRow;
  }

  function buildClickableCardHeader({ headRow, metaRow, displayText, conversationId }) {
    const headerBtn = document.createElement("button");
    headerBtn.type = "button";
    headerBtn.className = "card-header-btn";
    headerBtn.append(headRow, metaRow);

    const rawId = typeof conversationId === "string" ? conversationId.trim() : "";
    if (!rawId || rawId === "--") {
      headerBtn.disabled = true;
      headerBtn.title = "No conversation available";
      headerBtn.setAttribute("aria-label", `${displayText} (no conversation available)`);
      return headerBtn;
    }

    const label = `switch to ${displayText}`;
    headerBtn.title = label;
    headerBtn.setAttribute("aria-label", label);
    headerBtn.addEventListener("click", () => onSelectConversation(rawId));
    return headerBtn;
  }

  function buildMetaRow(node, fallbackRole, rowClass, roleClass, modelClass) {
    const row = createEl("div", rowClass);
    const roleText = typeof node.subagentType === "string" && node.subagentType.trim()
      ? node.subagentType.trim()
      : fallbackRole;
    const roleEl = createEl("span", roleClass, roleText);
    roleEl.title = roleText;
    applyBadgeTint(roleEl, roleText);

    const modelText = node.modelName || "Unknown";
    const modelEl = createEl("span", modelClass, modelText);
    modelEl.title = modelText;

    row.append(roleEl, modelEl);
    return row;
  }

  function buildMainCard(root, displayMode = "detailed") {
    const card = document.createElement("article");
    const state = resolveCardState(root);
    card.className = root.isCurrent ? `main-card state-${state} is-current` : `main-card state-${state}`;

    const convName = typeof root.conversationName === "string" ? root.conversationName.trim() : "";
    const shortId = typeof root.shortId === "string" && root.shortId.trim() ? root.shortId.trim() : "--";
    const convId = typeof root.conversationId === "string" ? root.conversationId.trim() : "";
    const displayText = convName || shortId;

    const headRow = makeCardHeadRow({
      rowClass: "card-head", displayText, titleClass: convName ? "conv-name" : "short-id",
      statusNode: buildStatusIndicator(root), activeTask: root?.activityStats?.activeTask || root?.activeTask || null
    });
    const metaRow = buildMetaRow(root, "main", "main-meta-row", "main-role", "main-model-name");
    const header = buildClickableCardHeader({ headRow, metaRow, displayText, conversationId: convId });

    const body = document.createElement("div");
    body.className = "main-body has-stats";
    body.append(
      makeMetricsStack(root, "metrics-stack"),
      makeStatsSection(root, false)
    );

    card.append(header, body);
    if (displayMode !== "simple") {
      card.appendChild(makeTopToolsFooter(root, false));
    }
    return card;
  }

  function buildSubagentCard(sub, displayMode = "detailed") {
    const card = document.createElement("article");
    const state = resolveCardState(sub);
    card.className = sub.isCurrent ? `sub-card state-${state} is-current` : `sub-card state-${state}`;

    const subName = typeof sub.subagentName === "string" ? sub.subagentName.trim() : "";
    const shortId = typeof sub.shortId === "string" && sub.shortId.trim() ? sub.shortId.trim() : "--";
    const convId = typeof sub.conversationId === "string" ? sub.conversationId.trim() : "";
    const displayText = subName || shortId;

    const headRow = makeCardHeadRow({
      rowClass: "sub-head", displayText, titleClass: subName ? "sub-name" : "short-id sub-name-fallback",
      statusNode: buildStatusIndicator(sub), activeTask: sub?.activityStats?.activeTask || sub?.activeTask || null
    });
    const metaRow = buildMetaRow(sub, "subagent", "sub-meta-row", "sub-role", "sub-model-name");
    const header = buildClickableCardHeader({ headRow, metaRow, displayText, conversationId: convId });

    const showDetails = displayMode !== "simple";
    const body = document.createElement("div");
    body.className = showDetails ? "sub-body has-stats" : "sub-body";
    body.appendChild(makeMetricsStack(sub, "sub-stack"));

    if (showDetails) {
      body.appendChild(makeStatsSection(sub, true));
    }

    card.append(header, body);
    if (showDetails) {
      card.appendChild(makeTopToolsFooter(sub, true));
    }

    return card;
  }

  window.TokenTrackerCards = {
    clampPercent, formatPercent, formatIdleElapsed, buildStatusIndicator,
    onSelectConversation, normalizeActivityStats, computeBadgeAccentColor, buildMainCard, buildSubagentCard
  };
})();
