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

  function formatElapsed(timestampValue, showSeconds = false) {
    if (!timestampValue) return "";
    const ms = new Date(timestampValue).getTime();
    if (!Number.isFinite(ms) || ms <= 0) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return showSeconds ? `${diffSec}s` : "<1m";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    return diffHr < 24 ? `${diffHr}h` : `${Math.floor(diffHr / 24)}d`;
  }
  const formatIdleElapsed = (ts) => formatElapsed(ts, false);
  const formatRunElapsed = (ts) => formatElapsed(ts, true);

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
    if (raw === "running" || raw === "question" || raw === "waiting" || raw === "error") return raw;
    return "idle";
  }

  function makeStatusWrap(cls, title, spin, shapes) {
    const wrap = createEl("span", `status-ind ${cls}`);
    wrap.title = title;
    const svg = createSvgEl("svg", { viewBox: "0 0 16 16", class: spin ? "status-svg status-spin" : "status-svg", "aria-hidden": "true" });
    if (spin) svg.style.animationDelay = `-${Date.now() % 900}ms`;
    svg.append(...shapes.map(([tag, attrs]) => createSvgEl(tag, attrs)));
    wrap.appendChild(svg);
    return wrap;
  }

  function appendRunTime(wrap, baseTitle, runningSinceAt) {
    const elapsed = formatRunElapsed(runningSinceAt);
    if (!elapsed) return wrap;
    wrap.title = `${baseTitle} (${elapsed})`;
    wrap.setAttribute("data-title-base", baseTitle);
    const timeEl = createEl("span", "status-run-time", elapsed);
    timeEl.setAttribute("data-running-since", String(runningSinceAt));
    wrap.appendChild(timeEl);
    return wrap;
  }

  function buildStatusIndicator(node) {
    const state = resolveCardState(node);
    if (state === "running") {
      return appendRunTime(makeStatusWrap("status-running", "Processing", true, [
        ["circle", { cx: 8, cy: 8, r: 5.5, fill: "none", stroke: "currentColor", "stroke-opacity": "0.24", "stroke-width": 2 }],
        ["path", { d: "M 8 2.5 A 5.5 5.5 0 0 1 13.5 8", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }]
      ]), "Processing", node?.runningSinceAt);
    }
    if (state === "question") {
      return makeStatusWrap("status-question", "Waiting for response", false, [
        ["circle", { cx: 8, cy: 8, r: 6, fill: "none", stroke: "currentColor", "stroke-width": 1.6 }],
        ["path", { d: "M6.2 6.2a1.8 1.8 0 0 1 3.5.6c0 1.1-1.7 1.4-1.7 2.4", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round" }],
        ["circle", { cx: 8, cy: 11.5, r: 0.85, fill: "currentColor" }]
      ]);
    }
    if (state === "waiting") {
      return appendRunTime(makeStatusWrap("status-waiting", "Waiting on timer or background task", false, [
        ["circle", { cx: 8, cy: 8, r: 5.8, fill: "none", stroke: "currentColor", "stroke-width": 1.6 }],
        ["path", { d: "M8 4.8v3.4l2.2 1.3", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" }]
      ]), "Waiting on timer or background task", node?.runningSinceAt);
    }
    if (state === "error") {
      return makeStatusWrap("status-error", "Ended with error", false, [
        ["circle", { cx: 8, cy: 8, r: 6, fill: "none", stroke: "currentColor", "stroke-width": 1.6 }],
        ["path", { d: "M8 4.6v4.1", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round" }],
        ["circle", { cx: 8, cy: 11.3, r: 0.85, fill: "currentColor" }]
      ]);
    }
    const elapsed = formatIdleElapsed(node?.lastActivityAt || node?.lastUpdatedAt);
    const wrap = makeStatusWrap("status-idle", elapsed ? `Idle (${elapsed})` : "Idle", false, [
      ["circle", { cx: 8, cy: 8, r: 5.8, fill: "none", stroke: "currentColor", "stroke-width": 1.5 }],
      ["rect", { x: 5.7, y: 5.7, width: 4.6, height: 4.6, rx: 0.9, fill: "currentColor" }]
    ]);
    if (elapsed) wrap.appendChild(createEl("span", "status-idle-time", elapsed));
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

  function computeLabelHue(labelKey) {
    const normalized = typeof labelKey === "string" ? labelKey.trim().toLowerCase() : "";
    let h = 2166136261;
    for (let i = 0; i < normalized.length; i += 1) {
      h ^= normalized.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return 12 + ((h >>> 0) % 218);
  }

  function computeBadgeAccentColor(labelKey) {
    return `hsl(${computeLabelHue(labelKey)}, 76%, 52%)`;
  }

  function computeAgentIdleAccentColor(labelKey) {
    return `hsl(${computeLabelHue(labelKey)}, 46%, 48%)`;
  }

  function addClass(el, className) {
    if (el.classList && typeof el.classList.add === "function") el.classList.add(className);
    else el.className = el.className ? `${el.className} ${className}` : className;
  }

  function applyAgentTint(cardEl, labelKey) {
    const key = typeof labelKey === "string" ? labelKey.trim() : "";
    if (!cardEl || !key || key === "--") return;
    addClass(cardEl, "agent-tinted");
    cardEl.style.setProperty("--agent-accent", computeBadgeAccentColor(key));
    cardEl.style.setProperty("--agent-accent-idle", computeAgentIdleAccentColor(key));
  }

  function applyBadgeTint(el, labelKey) {
    const key = typeof labelKey === "string" ? labelKey.trim() : "";
    if (!el || !key) return;
    addClass(el, "badge-tinted");
    el.style.setProperty("--badge-accent", computeBadgeAccentColor(key));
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

  function makeTurnsItem(label, count) {
    const wrap = createEl("span", "turns-item");
    wrap.append(
      createEl("span", "metric-lbl", label),
      createEl("strong", "metric-val stat-num", String(count))
    );
    return wrap;
  }

  function makeMetricsColumn(node, stats) {
    const ctxPct = clampPercent(node.percentUsed ?? 0);
    const cachePct = clampPercent(node.hitRatioPercent ?? 0);
    const compPct = clampPercent(node.percentCompacted ?? 0);

    const ctxText = `${node.currentTokensFormatted || "0"} / ${node.maxTokensFormatted || "1.05M"}`;
    const cacheTotal = node.totalCacheTokensFormatted || node.currentTokensFormatted || "0";
    const cacheText = `${node.cachedTokensFormatted || "0"} / ${cacheTotal}`;
    const compText = (node.activeTokensFormatted && node.thresholdTokensFormatted)
      ? `${node.activeTokensFormatted} / ${node.thresholdTokensFormatted}`
      : `${node.trajectoryKb ?? 0} / ${node.thresholdKb ?? 0} KB`;

    const turnsRow = createEl("div", "turns-row");
    turnsRow.append(
      makeTurnsItem("Turns", stats.turnsCount),
      makeTurnsItem("Tool calls", stats.toolCallsCount)
    );

    const stack = createEl("div", "rows-stack metrics-stack");
    stack.append(
      makeMetricLine("Context", ctxText, formatPercent(ctxPct), healthClassUsage(ctxPct), ctxPct),
      makeMetricLine("Cache", cacheText, formatPercent(cachePct), healthClassCache(cachePct), cachePct),
      makeMetricLine("Compact", compText, formatPercent(compPct), healthClassUsage(compPct), compPct),
      turnsRow
    );
    return stack;
  }

  function makeFilesColumn(stats) {
    const col = createEl("div", "files-vert");
    const entries = [
      ["Read", stats.filesReadCount],
      ["Created", stats.filesCreatedCount],
      ["Edited", stats.filesEditedCount]
    ];
    for (const [label, count] of entries) {
      const item = createEl("div", "file-stat");
      item.append(
        createEl("span", "metric-lbl", label),
        createEl("strong", "metric-val stat-num", String(count))
      );
      col.appendChild(item);
    }
    return col;
  }

  function buildSkillEntries(stats) {
    return stats.skillsUsed.map((name) => ({ key: name, text: name }));
  }

  function buildToolEntries(stats) {
    return stats.topTools.map((tool) => ({
      key: tool.name,
      name: tool.name,
      count: tool.count,
      text: `${tool.name} (${tool.count})`
    }));
  }

  function makeTagChip(entry) {
    const chip = createEl("span", "stat-chip");
    if (entry.count !== undefined) {
      chip.append(
        document.createTextNode(`${entry.name} (`),
        createEl("strong", "stat-num", String(entry.count)),
        document.createTextNode(")")
      );
    } else {
      chip.textContent = entry.text;
    }
    chip.title = entry.text;
    applyBadgeTint(chip, entry.key || entry.text);
    return chip;
  }

  function appendTagItems(container, entries) {
    if (entries.length === 0) {
      container.appendChild(createEl("span", "stat-none", "None"));
      return;
    }
    for (const entry of entries) {
      container.appendChild(makeTagChip(entry));
    }
  }

  function makeTagColumn(label, entries) {
    const col = createEl("div", "tag-col");
    const lbl = createEl("span", "metric-lbl", label);
    lbl.title = label;
    const stack = createEl("div", "tag-stack");
    appendTagItems(stack, entries);
    col.append(lbl, stack);
    return col;
  }

  function makeSubagentTagsFooter(stats) {
    const footer = createEl("div", "sub-tags-footer");

    const skillsGroup = createEl("div", "tag-group");
    skillsGroup.appendChild(createEl("span", "metric-lbl", "Skills"));
    appendTagItems(skillsGroup, buildSkillEntries(stats));

    const toolsGroup = createEl("div", "tag-group");
    toolsGroup.appendChild(createEl("span", "metric-lbl", "Tools"));
    appendTagItems(toolsGroup, buildToolEntries(stats));

    footer.append(skillsGroup, toolsGroup);
    return footer;
  }

  const STEP_STATUS_ICONS = { done: "✓", in_progress: "▶", failed: "✕", skipped: "–", pending: "○" };

  function buildStepBadge(activeTask) {
    const currentTitle = typeof activeTask?.currentTitle === "string" ? activeTask.currentTitle.trim() : "";
    if (!activeTask || !currentTitle) return null;

    const currentIndex = toNonNegativeCount(activeTask.currentIndex);
    const totalCount = toNonNegativeCount(activeTask.totalCount);
    const badgeText = `${currentIndex}/${totalCount}: ${currentTitle}`;

    const badge = createEl("span", "step-badge", badgeText);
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

  function resolveRoleText(node, fallbackRole) {
    return typeof node?.subagentType === "string" && node.subagentType.trim() ? node.subagentType.trim() : fallbackRole;
  }

  function buildMetaRow(node, roleText, rowClass, roleClass, modelClass) {
    const row = createEl("div", rowClass);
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
    const roleText = resolveRoleText(root, "main");
    applyAgentTint(card, roleText);

    const headRow = makeCardHeadRow({
      rowClass: "card-head", displayText, titleClass: convName ? "conv-name" : "short-id",
      statusNode: buildStatusIndicator(root), activeTask: root?.activityStats?.activeTask || root?.activeTask || null
    });
    const metaRow = buildMetaRow(root, roleText, "main-meta-row", "main-role", "main-model-name");
    const header = buildClickableCardHeader({ headRow, metaRow, displayText, conversationId: convId });

    const stats = normalizeActivityStats(root?.activityStats);
    const showDetails = displayMode !== "simple";
    const body = createEl("div", showDetails ? "main-body is-detailed" : "main-body is-simple");
    body.append(makeMetricsColumn(root, stats), makeFilesColumn(stats));
    if (showDetails) {
      body.append(
        makeTagColumn("Skills", buildSkillEntries(stats)),
        makeTagColumn("Tools", buildToolEntries(stats))
      );
    }

    card.append(header, body);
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
    const roleText = resolveRoleText(sub, "subagent");
    applyAgentTint(card, roleText);

    const headRow = makeCardHeadRow({
      rowClass: "sub-head", displayText, titleClass: subName ? "sub-name" : "short-id sub-name-fallback",
      statusNode: buildStatusIndicator(sub), activeTask: sub?.activityStats?.activeTask || sub?.activeTask || null
    });
    const metaRow = buildMetaRow(sub, roleText, "sub-meta-row", "sub-role", "sub-model-name");
    const header = buildClickableCardHeader({ headRow, metaRow, displayText, conversationId: convId });

    const stats = normalizeActivityStats(sub?.activityStats);
    const body = createEl("div", "sub-body");
    body.append(makeMetricsColumn(sub, stats), makeFilesColumn(stats));

    card.append(header, body);
    if (displayMode !== "simple") {
      card.appendChild(makeSubagentTagsFooter(stats));
    }
    return card;
  }

  window.TokenTrackerCards = {
    clampPercent, formatPercent, formatIdleElapsed, formatRunElapsed, buildStatusIndicator,
    onSelectConversation, normalizeActivityStats, computeBadgeAccentColor,
    computeAgentIdleAccentColor, buildMainCard, buildSubagentCard
  };
})();
