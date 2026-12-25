const DISPLAY_MODE_STORAGE_KEY = "tt-display-mode";
const POLL_INTERVAL_MS = 3000;

const {
  clampPercent,
  formatPercent,
  formatIdleElapsed,
  buildMainCard,
  buildSubagentCard
} = window.TokenTrackerCards;

let displayMode = readDisplayMode();
let prefRevision = 0;
let idleWindow = "2m";
let idleWindowRevision = 0;
let lastAgentTree = null;
let latestRequestId = 0;
let activePollRequestId = 0;
let isPollInFlight = false;
let pollTimerId = null;
const activeTreePointers = new Set();
const activeTreeKeys = new Set();
let pendingAgentTree = null;
let pendingFlushTimerId = null;

function isValidDisplayMode(value) {
  return value === "simple" || value === "detailed";
}

function readDisplayMode() {
  try {
    return window.localStorage.getItem(DISPLAY_MODE_STORAGE_KEY) === "simple" ? "simple" : "detailed";
  } catch {
    return "detailed";
  }
}

function writeDisplayMode(mode) {
  try {
    window.localStorage.setItem(DISPLAY_MODE_STORAGE_KEY, mode);
  } catch (err) {
    console.debug("Storage restricted for displayMode:", err?.message || String(err));
  }
}

function syncDisplayModeButton() {
  const btn = document.getElementById("tt-detail-mode-btn");
  if (!btn) return;
  const isDetailed = displayMode === "detailed";
  btn.textContent = isDetailed ? "View: Detailed" : "View: Simple";
  btn.classList.toggle("active", isDetailed);
  btn.setAttribute("aria-pressed", String(isDetailed));
}

function applyServerDisplayMode(serverMode, reqPrefRevision) {
  if (reqPrefRevision !== prefRevision) return false;
  if (!isValidDisplayMode(serverMode) || serverMode === displayMode) return false;
  displayMode = serverMode;
  writeDisplayMode(displayMode);
  syncDisplayModeButton();
  return true;
}

function syncIdleWindowButtons() {
  const buttons = document.querySelectorAll("[data-idle-window]");
  for (const btn of buttons) {
    const isSelected = btn.getAttribute("data-idle-window") === idleWindow;
    btn.classList.toggle("active", isSelected);
    btn.setAttribute("aria-pressed", String(isSelected));
  }
}

function isTreeInteractionActive() {
  return activeTreePointers.size > 0 || activeTreeKeys.size > 0 || pendingFlushTimerId !== null;
}

function schedulePendingTreeFlush() {
  if (activeTreePointers.size > 0 || activeTreeKeys.size > 0 || pendingFlushTimerId !== null || pendingAgentTree === null) return;
  pendingFlushTimerId = setTimeout(() => {
    pendingFlushTimerId = null;
    if (activeTreePointers.size > 0 || activeTreeKeys.size > 0 || pendingAgentTree === null) return;
    const nextTree = pendingAgentTree;
    pendingAgentTree = null;
    renderAgentTree(nextTree);
  }, 0);
}

function bindTreeInteractionGuards() {
  const container = document.getElementById("tt-tree-root");
  if (!container) return;
  container.addEventListener("pointerdown", (e) => activeTreePointers.add(e?.pointerId ?? "mouse"));
  const releasePointer = (e) => {
    if (activeTreePointers.delete(e?.pointerId ?? "mouse")) schedulePendingTreeFlush();
  };
  window.addEventListener("pointerup", releasePointer);
  window.addEventListener("pointercancel", releasePointer);
  container.addEventListener("keydown", (e) => {
    if (e?.key === "Enter" || e?.key === " ") activeTreeKeys.add(e.key);
  });
  window.addEventListener("keyup", (e) => {
    if (activeTreeKeys.delete(e?.key)) schedulePendingTreeFlush();
  });
  window.addEventListener("blur", () => {
    if (activeTreePointers.size === 0 && activeTreeKeys.size === 0) return;
    activeTreePointers.clear();
    activeTreeKeys.clear();
    schedulePendingTreeFlush();
  });
}

function resolveUniqueNodeKey(node, index, seenKeys) {
  const base = typeof node?.conversationId === "string" && node.conversationId.trim()
    ? node.conversationId.trim()
    : `__idx_${index}`;
  let key = base;
  for (let suffix = 1; seenKeys.has(key); suffix += 1) key = `${base}#${suffix}`;
  seenKeys.add(key);
  return key;
}

function computeCardSignature(node, mode) {
  const idleElapsed = typeof formatIdleElapsed === "function"
    ? formatIdleElapsed(node?.lastActivityAt || node?.lastUpdatedAt)
    : "";
  const { children: _children, ...cardData } = node || {};
  return JSON.stringify({ mode, idleElapsed, cardData });
}

function reconcileCard(prevCard, node, mode, builderFn, key) {
  const sig = computeCardSignature(node, mode);
  if (prevCard && prevCard.getAttribute("data-render-sig") === sig) return prevCard;
  const card = builderFn(node, mode);
  card.setAttribute("data-conv-id", key);
  card.setAttribute("data-render-sig", sig);
  return card;
}

function indexChildrenByKey(parent, className) {
  const map = new Map();
  for (const child of Array.from(parent.children)) {
    if (className && !child.classList?.contains(className)) continue;
    const key = child.getAttribute?.("data-conv-id");
    if (key && !map.has(key)) map.set(key, child);
  }
  return map;
}

function reconcileChildOrder(parent, desired) {
  for (let i = 0; i < desired.length; i += 1) {
    const current = parent.children[i] || null;
    if (current !== desired[i]) parent.insertBefore(desired[i], current);
  }
  while (parent.children.length > desired.length) parent.lastElementChild?.remove();
}

function renderAgentTree(agentTree) {
  syncDisplayModeButton();
  syncIdleWindowButtons();
  const container = document.getElementById("tt-tree-root");
  const countsEl = document.getElementById("tt-agents-counts");
  if (!container || !countsEl) return;

  if (isTreeInteractionActive()) {
    pendingAgentTree = agentTree;
    return;
  }
  pendingAgentTree = null;

  const roots = Array.isArray(agentTree?.roots) ? agentTree.roots : [];
  const mainCount = typeof agentTree?.mainCount === "number" ? agentTree.mainCount : roots.length;
  const subCount = typeof agentTree?.subagentCount === "number"
    ? agentTree.subagentCount
    : roots.reduce((sum, root) => sum + (Array.isArray(root.children) ? root.children.filter(Boolean).length : 0), 0);
  countsEl.textContent = `${mainCount} Main · ${subCount} Subagents`;

  if (roots.length === 0) {
    const emptyText = idleWindow === "2m" ? "No active agents detected." : `No agents active within the last ${idleWindow}.`;
    const prevEmpty = container.children.length === 1 && container.children[0].classList?.contains("empty-state") ? container.children[0] : null;
    if (prevEmpty) {
      if (prevEmpty.textContent !== emptyText) prevEmpty.textContent = emptyText;
      return;
    }
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = emptyText;
    container.replaceChildren(empty);
    return;
  }

  const existingGroups = indexChildrenByKey(container, "tree-group");
  const seenRootKeys = new Set();
  const desiredGroups = roots.map((root, i) => {
    const rootKey = resolveUniqueNodeKey(root, i, seenRootKeys);
    let group = existingGroups.get(rootKey);
    if (!group) {
      group = document.createElement("div");
      group.className = "tree-group";
      group.setAttribute("data-conv-id", rootKey);
    }

    const prevMain = group.children[0]?.classList?.contains("main-card") ? group.children[0] : null;
    const groupChildren = [reconcileCard(prevMain, root, displayMode, buildMainCard, rootKey)];
    const visibleChildren = Array.isArray(root.children) ? root.children.filter(Boolean) : [];
    if (visibleChildren.length > 0) {
      let branch = Array.from(group.children).find((el) => el.classList?.contains("sub-branch"));
      if (!branch) {
        branch = document.createElement("div");
        branch.className = "sub-branch";
      }
      const existingSubs = indexChildrenByKey(branch, "sub-card");
      const seenSubKeys = new Set();
      const desiredSubs = visibleChildren.map((sub, j) => {
        const subKey = resolveUniqueNodeKey(sub, j, seenSubKeys);
        return reconcileCard(existingSubs.get(subKey), sub, displayMode, buildSubagentCard, subKey);
      });
      reconcileChildOrder(branch, desiredSubs);
      groupChildren.push(branch);
    }
    reconcileChildOrder(group, groupChildren);
    return group;
  });
  reconcileChildOrder(container, desiredGroups);
}

function renderQuotaCard(prefix, bucket) {
  const pctEl = document.getElementById(`${prefix}-pct`);
  const resetEl = document.getElementById(`${prefix}-reset`);
  const barEl = document.getElementById(`${prefix}-bar`);
  if (!pctEl || !resetEl || !barEl) return;

  const pct = clampPercent(bucket?.remainingPercent ?? 100);
  pctEl.textContent = formatPercent(pct);
  resetEl.textContent = bucket?.countdown || "--";
  barEl.style.width = `${pct}%`;

  if (pct < 20) {
    barEl.style.background = "var(--tt-danger)";
  } else if (pct < 50) {
    barEl.style.background = "var(--tt-warning)";
  } else {
    barEl.style.background = "var(--tt-success)";
  }
}

function renderQuotas(quota) {
  renderQuotaCard("tt-g5h", quota?.gemini?.fiveHour);
  renderQuotaCard("tt-gwk", quota?.gemini?.weekly);
  renderQuotaCard("tt-3p5h", quota?.thirdParty?.fiveHour);
  renderQuotaCard("tt-3pwk", quota?.thirdParty?.weekly);
}

function buildFallbackTreeFromTelemetry(data) {
  if (!data || !data.conversationId || data.conversationId === "unknown") {
    return { roots: [], mainCount: 0, subagentCount: 0, totalActiveCount: 0 };
  }
  const convId = String(data.conversationId);
  const convName = typeof data.conversationName === "string" && data.conversationName.trim()
    ? data.conversationName.trim()
    : null;
  const subagentType = typeof data.subagentType === "string" && data.subagentType.trim()
    ? data.subagentType.trim()
    : null;
  const runState = data.runState || "idle";
  return {
    roots: [
      {
        conversationId: convId,
        shortId: convId.length > 8 ? convId.slice(0, 8) : convId,
        conversationName: convName,
        subagentType,
        isCurrent: true,
        isActive: runState === "running" || runState === "waiting",
        runState,
        lastActivityAt: data.lastActivityAt || null,
        modelName: data.model?.displayName || "Unknown",
        currentTokensFormatted: data.contextWindow?.currentTokensFormatted || "0",
        maxTokensFormatted: data.contextWindow?.maxTokensFormatted || "1.05M",
        percentUsed: data.contextWindow?.percentUsed ?? 0,
        cachedTokensFormatted: data.cache?.cachedTokensFormatted || "0",
        totalCacheTokensFormatted: data.cache?.totalTokensFormatted || data.contextWindow?.currentTokensFormatted || "0",
        hitRatioPercent: data.cache?.hitRatioPercent ?? 0,
        activeTokensFormatted: data.compaction?.activeTokensFormatted || null,
        thresholdTokensFormatted: data.compaction?.thresholdTokensFormatted || null,
        trajectoryKb: data.compaction?.trajectoryKb ?? 0,
        thresholdKb: data.compaction?.thresholdKb ?? 0,
        tokensRemainingFormatted: data.compaction?.tokensRemainingFormatted || null,
        kbRemaining: data.compaction?.kbRemaining ?? 0,
        percentCompacted: data.compaction?.percentCompacted ?? 0,
        isNearCompaction: Boolean(data.compaction?.isNearCompaction),
        activityStats: data.activityStats || null,
        children: []
      }
    ],
    mainCount: 1,
    subagentCount: 0,
    totalActiveCount: 1
  };
}

function getPinnedConversationId() {
  const fromSidecar = typeof window.sidecar?.conversationId === "string"
    ? window.sidecar.conversationId.trim()
    : "";
  if (fromSidecar) return fromSidecar;
  const fromQuery = new URLSearchParams(window.location.search).get("conversationId");
  const trimmedQuery = typeof fromQuery === "string" ? fromQuery.trim() : "";
  return trimmedQuery || null;
}

async function requestApi(url, options = {}) {
  const init = { cache: "no-store", ...options };
  return window.sidecar?.fetch
    ? window.sidecar.fetch(url, init)
    : fetch(url, init);
}

async function persistDisplayModePreference(mode, targetRevision) {
  try {
    const res = await requestApi("/api/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayMode: mode })
    });
    if (!res?.ok) {
      console.debug("Failed to persist displayMode preference:", res?.status);
      return;
    }
    const body = await res.json().catch(() => null);
    if (applyServerDisplayMode(body?.displayMode, targetRevision) && lastAgentTree) {
      renderAgentTree(lastAgentTree);
    }
  } catch (err) {
    console.debug("Failed to persist displayMode preference:", err?.message || String(err));
  }
}

async function hydrateDisplayModePreference() {
  const reqPrefRevision = prefRevision;
  try {
    const res = await requestApi("/api/preferences");
    if (!res?.ok) return;
    const body = await res.json().catch(() => null);
    if (applyServerDisplayMode(body?.displayMode, reqPrefRevision) && lastAgentTree) {
      renderAgentTree(lastAgentTree);
    }
  } catch (err) {
    console.debug("Unable to hydrate displayMode preference:", err?.message || String(err));
  }
}

async function updateDashboard(forceRefresh = false, { bypassInFlight = false } = {}) {
  if (!forceRefresh && !bypassInFlight && isPollInFlight) {
    return;
  }
  const requestId = ++latestRequestId;
  const reqPrefRevision = prefRevision;
  const reqIdleWindow = idleWindow;
  const reqIdleWindowRevision = idleWindowRevision;
  if (!forceRefresh) {
    activePollRequestId = requestId;
    isPollInFlight = true;
  }
  const liveDot = document.getElementById("tt-live-dot");
  try {
    const endpoint = forceRefresh ? "/api/refresh" : "/api/telemetry";
    const pinnedConvId = getPinnedConversationId();
    const params = new URLSearchParams();
    if (pinnedConvId) params.set("conversationId", pinnedConvId);
    params.set("idleWindow", reqIdleWindow);
    const query = params.toString();
    const url = query ? `${endpoint}?${query}` : endpoint;

    const res = await requestApi(url);
    if (requestId !== latestRequestId || reqIdleWindowRevision !== idleWindowRevision || reqIdleWindow !== idleWindow) return;
    if (!res.ok) {
      if (liveDot) liveDot.classList.add("offline");
      return;
    }

    const data = await res.json();
    if (requestId !== latestRequestId || reqIdleWindowRevision !== idleWindowRevision || reqIdleWindow !== idleWindow) return;
    if (liveDot) liveDot.classList.toggle("offline", !data?.ok);

    applyServerDisplayMode(data?.preferences?.displayMode, reqPrefRevision);
    renderQuotas(data?.quota);
    lastAgentTree = data?.agentTree || buildFallbackTreeFromTelemetry(data);
    renderAgentTree(lastAgentTree);
  } catch (err) {
    if (requestId !== latestRequestId || reqIdleWindowRevision !== idleWindowRevision || reqIdleWindow !== idleWindow) return;
    if (liveDot) liveDot.classList.add("offline");
    console.error("Dashboard update failed:", err);
  } finally {
    if (!forceRefresh && activePollRequestId === requestId) {
      isPollInFlight = false;
    }
  }
}

function scheduleNextPoll() {
  if (pollTimerId !== null) {
    clearTimeout(pollTimerId);
  }
  pollTimerId = setTimeout(async () => {
    pollTimerId = null;
    await updateDashboard(false);
    scheduleNextPoll();
  }, POLL_INTERVAL_MS);
}

document.getElementById("tt-detail-mode-btn")?.addEventListener("click", () => {
  prefRevision += 1;
  const targetRevision = prefRevision;
  displayMode = displayMode === "simple" ? "detailed" : "simple";
  writeDisplayMode(displayMode);
  syncDisplayModeButton();
  if (lastAgentTree) {
    renderAgentTree(lastAgentTree);
  }
  persistDisplayModePreference(displayMode, targetRevision);
});

document.getElementById("tt-refresh-btn")?.addEventListener("click", () => {
  if (pollTimerId !== null) {
    clearTimeout(pollTimerId);
    pollTimerId = null;
  }
  updateDashboard(true).finally(scheduleNextPoll);
});

for (const btn of document.querySelectorAll("[data-idle-window]")) {
  btn.addEventListener("click", () => {
    const nextWindow = btn.getAttribute("data-idle-window");
    if (!nextWindow) return;
    if (nextWindow !== idleWindow) {
      idleWindow = nextWindow;
      idleWindowRevision += 1;
      syncIdleWindowButtons();
    }
    if (pollTimerId !== null) {
      clearTimeout(pollTimerId);
      pollTimerId = null;
    }
    updateDashboard(false, { bypassInFlight: true }).finally(scheduleNextPoll);
  });
}

bindTreeInteractionGuards();
syncDisplayModeButton();
syncIdleWindowButtons();
hydrateDisplayModePreference();
updateDashboard(false).finally(scheduleNextPoll);
