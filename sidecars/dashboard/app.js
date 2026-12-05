const DISPLAY_MODE_STORAGE_KEY = "tt-display-mode";
const POLL_INTERVAL_MS = 3000;

const {
  clampPercent,
  formatPercent,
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

function renderAgentTree(agentTree) {
  syncDisplayModeButton();
  syncIdleWindowButtons();
  const container = document.getElementById("tt-tree-root");
  const countsEl = document.getElementById("tt-agents-counts");
  if (!container || !countsEl) return;

  const roots = Array.isArray(agentTree?.roots) ? agentTree.roots : [];
  const mainCount = typeof agentTree?.mainCount === "number" ? agentTree.mainCount : roots.length;
  const subCount = typeof agentTree?.subagentCount === "number"
    ? agentTree.subagentCount
    : roots.reduce((sum, root) => {
        const visibleKids = Array.isArray(root.children)
          ? root.children.filter(Boolean)
          : [];
        return sum + visibleKids.length;
      }, 0);

  countsEl.textContent = `${mainCount} Main · ${subCount} Subagents`;
  container.replaceChildren();

  if (roots.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = idleWindow === "2m"
      ? "No active agents detected."
      : `No agents active within the last ${idleWindow}.`;
    container.appendChild(empty);
    return;
  }

  for (const root of roots) {
    const group = document.createElement("div");
    group.className = "tree-group";
    group.appendChild(buildMainCard(root, displayMode));

    const visibleChildren = Array.isArray(root.children)
      ? root.children.filter(Boolean)
      : [];

    if (visibleChildren.length > 0) {
      const branch = document.createElement("div");
      branch.className = "sub-branch";
      for (const sub of visibleChildren) {
        branch.appendChild(buildSubagentCard(sub, displayMode));
      }
      group.appendChild(branch);
    }

    container.appendChild(group);
  }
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

syncDisplayModeButton();
syncIdleWindowButtons();
hydrateDisplayModePreference();
updateDashboard(false).finally(scheduleNextPoll);
