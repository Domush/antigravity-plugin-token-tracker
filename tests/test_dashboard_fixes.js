/**
 * Antigravity Token Tracker — Regression Tests for Dashboard Click Stability &
 * Viewed Subagent Parent Retention.
 */

import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { findActiveAgentTree } from "../lib/agent-tree.js";
import { parseCascadeStatuses } from "../lib/ls-cascade.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DASHBOARD_DIR = path.join(REPO_ROOT, "sidecars", "dashboard");

function createAgentDb(convDir, convId, mtimeMs) {
  const dbPath = path.join(convDir, `${convId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_id TEXT, metadata TEXT, step_payload TEXT, render_info TEXT, task_details TEXT, status INTEGER);
    `);
    db.prepare("INSERT INTO gen_metadata (idx, data) VALUES (1, ?)").run(Buffer.alloc(2048, 0x61));
  } finally {
    db.close();
  }
  const ts = new Date(mtimeMs);
  fs.utimesSync(dbPath, ts, ts);
}

class MockClassList {
  constructor(el) { this.el = el; }
  _parts() { return this.el.className ? this.el.className.split(/\s+/).filter(Boolean) : []; }
  contains(cls) { return this._parts().includes(cls); }
  add(...names) {
    const set = new Set(this._parts());
    for (const n of names) if (n) set.add(n);
    this.el.className = Array.from(set).join(" ");
  }
  remove(...names) {
    const drop = new Set(names);
    this.el.className = this._parts().filter((n) => !drop.has(n)).join(" ");
  }
  toggle(cls, force) {
    const has = this.contains(cls);
    const shouldAdd = force === undefined ? !has : Boolean(force);
    if (shouldAdd) this.add(cls);
    else this.remove(cls);
    return shouldAdd;
  }
}

class MockElement {
  constructor(tagName, namespaceURI = null) {
    this.tagName = String(tagName).toLowerCase();
    this.namespaceURI = namespaceURI;
    this.className = "";
    this.classList = new MockClassList(this);
    this._textContent = "";
    this.title = "";
    this.type = "";
    this.disabled = false;
    this.parentNode = null;
    this.attributes = new Map();
    this.children = [];
    this.listeners = new Map();
    this.style = {
      _props: new Map(),
      setProperty(k, v) { this._props.set(k, String(v)); },
      getPropertyValue(k) { return this._props.get(k) || ""; }
    };
  }
  get lastElementChild() { return this.children.length > 0 ? this.children[this.children.length - 1] : null; }
  get textContent() { return this.children.length === 0 ? this._textContent : this._textContent + this.children.map((c) => c.textContent).join(""); }
  set textContent(value) { this._textContent = String(value ?? ""); this.children = []; }
  setAttribute(key, value) { const s = String(value); this.attributes.set(key, s); if (key === "class") this.className = s; }
  getAttribute(key) { return this.attributes.has(key) ? this.attributes.get(key) : null; }
  _detach(child) {
    if (child && child.parentNode && child.parentNode !== this) {
      const idx = child.parentNode.children.indexOf(child);
      if (idx !== -1) child.parentNode.children.splice(idx, 1);
    } else if (child && child.parentNode === this) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) this.children.splice(idx, 1);
    }
  }
  appendChild(child) {
    this._detach(child);
    if (child && typeof child === "object" && child.nodeType !== 3) child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(newChild, refChild) {
    this._detach(newChild);
    if (newChild && typeof newChild === "object" && newChild.nodeType !== 3) newChild.parentNode = this;
    if (!refChild) {
      this.children.push(newChild);
      return newChild;
    }
    const idx = this.children.indexOf(refChild);
    if (idx === -1) this.children.push(newChild);
    else this.children.splice(idx, 0, newChild);
    return newChild;
  }
  append(...nodes) { for (const n of nodes) this.appendChild(typeof n === "string" ? { nodeType: 3, textContent: n } : n); }
  replaceChildren(...nodes) {
    for (const c of this.children) if (c && typeof c === "object") c.parentNode = null;
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }
  remove() {
    if (this.parentNode) {
      const idx = this.parentNode.children.indexOf(this);
      if (idx !== -1) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
  }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  dispatchEvent(type, event = {}) {
    const payload = { currentTarget: this, target: this, ...event };
    for (const fn of this.listeners.get(type) || []) fn(payload);
  }
  click() {
    if (!this.disabled) this.dispatchEvent("click");
  }
}

function findElements(root, predicate, out = []) {
  if (!root || typeof root !== "object") return out;
  if (predicate(root)) out.push(root);
  for (const child of root.children || []) findElements(child, predicate, out);
  return out;
}

function makeNode(id, overrides = {}) {
  return {
    conversationId: id,
    shortId: id.slice(0, 8),
    conversationName: `Title ${id}`,
    subagentName: id.startsWith("sub") ? `Role ${id}` : null,
    subagentType: id.startsWith("sub") ? "coder" : null,
    isCurrent: false,
    isActive: true,
    runState: "running",
    lastActivityAt: "2026-12-24T12:00:00.000Z",
    modelName: "Gemini 3.8 Flash (High)",
    currentTokensFormatted: "12K",
    maxTokensFormatted: "1.05M",
    percentUsed: 1.2,
    cachedTokensFormatted: "8K",
    totalCacheTokensFormatted: "12K",
    hitRatioPercent: 66.7,
    activeTokensFormatted: "12K",
    thresholdTokensFormatted: "200K",
    percentCompacted: 6,
    activityStats: { turnsCount: 2, toolCallsCount: 4, filesReadCount: 1, filesCreatedCount: 0, filesEditedCount: 1, skillsUsed: [], topTools: [] },
    children: [],
    ...overrides
  };
}

function createDashboardHarness(initialPayload) {
  const byId = new Map();
  for (const id of [
    "tt-detail-mode-btn", "tt-refresh-btn", "tt-live-dot", "tt-agents-counts", "tt-tree-root",
    "tt-g5h-pct", "tt-g5h-reset", "tt-g5h-bar", "tt-gwk-pct", "tt-gwk-reset", "tt-gwk-bar",
    "tt-3p5h-pct", "tt-3p5h-reset", "tt-3p5h-bar", "tt-3pwk-pct", "tt-3pwk-reset", "tt-3pwk-bar"
  ]) {
    byId.set(id, new MockElement(id === "tt-detail-mode-btn" || id === "tt-refresh-btn" ? "button" : "div"));
  }
  const idleButtons = ["2m", "5m"].map((win) => {
    const b = new MockElement("button");
    b.setAttribute("data-idle-window", win);
    return b;
  });

  const windowListeners = new Map();
  const toggledIds = [];
  const pendingTimers = [];
  let nextTimerId = 1;
  let currentPayload = initialPayload;

  const storage = new Map();
  const windowObj = {
    location: { href: "http://127.0.0.1:8979/", search: "" },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    sidecar: {
      ui: { toggleConversation: (id) => toggledIds.push(id) },
      fetch: async (url) => ({
        ok: true,
        status: 200,
        json: async () => (url.startsWith("/api/preferences") ? { ok: true, displayMode: "detailed" } : currentPayload)
      })
    },
    addEventListener(type, fn) {
      const list = windowListeners.get(type) || [];
      list.push(fn);
      windowListeners.set(type, list);
    },
    dispatchEvent(type, event = {}) {
      for (const fn of windowListeners.get(type) || []) fn(event);
    }
  };
  const documentObj = {
    createElement: (tag) => new MockElement(tag),
    createElementNS: (ns, tag) => new MockElement(tag, ns),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    getElementById: (id) => byId.get(id) || null,
    querySelectorAll: (sel) => (sel === "[data-idle-window]" ? idleButtons : [])
  };

  const context = vm.createContext({
    window: windowObj, document: documentObj, URL, URLSearchParams, Date, Math, Number, String, Array, Object, JSON, Set, Map, console,
    setTimeout: (fn, delay) => {
      const entry = { id: nextTimerId++, fn, delay, cleared: false };
      pendingTimers.push(entry);
      return entry.id;
    },
    clearTimeout: (id) => {
      for (const t of pendingTimers) if (t.id === id) t.cleared = true;
    }
  });

  vm.runInContext(fs.readFileSync(path.join(DASHBOARD_DIR, "cards.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(DASHBOARD_DIR, "app.js"), "utf8"), context);

  async function flushMicrotasks(count = 6) {
    for (let i = 0; i < count; i += 1) await Promise.resolve();
  }

  function flushZeroDelayTimers() {
    for (const t of pendingTimers.filter((entry) => !entry.cleared && entry.delay === 0)) {
      t.cleared = true;
      t.fn();
    }
  }

  return {
    byId,
    treeRoot: byId.get("tt-tree-root"),
    detailBtn: byId.get("tt-detail-mode-btn"),
    toggledIds,
    windowObj,
    context,
    setPayload: (payload) => { currentPayload = payload; },
    triggerRender: (payload) => vm.runInContext(`renderAgentTree(${JSON.stringify(payload.agentTree)})`, context),
    flushMicrotasks,
    flushZeroDelayTimers
  };
}

/**
 * Runs regression tests for viewed subagent parent retention and click-safe tree reconciliation.
 * @returns {Promise<{ passed: number, failed: number }>}
 */
export async function runDashboardFixesTests() {
  console.log("--- Running test_dashboard_fixes.js ---");
  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try { fn(); console.log(`  [PASS] ${name}`); passed++; }
    catch (err) { console.error(`  [FAIL] ${name}: ${err.message}`); failed++; }
  }
  async function testAsync(name, fn) {
    try { await fn(); console.log(`  [PASS] ${name}`); passed++; }
    catch (err) { console.error(`  [FAIL] ${name}: ${err.message}`); failed++; }
  }

  const NOW = 1_700_000_000_000;
  const STALE_10M = NOW - 600_000;

  test("agent-tree: retains idle-past-timeout main parent when viewing its idle-past-timeout subagent", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-parent-retain-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      createAgentDb(convDir, "main-idle", STALE_10M);
      createAgentDb(convDir, "sub-viewed", STALE_10M);
      createAgentDb(convDir, "sub-unviewed", STALE_10M);

      const cascadeStatuses = parseCascadeStatuses({
        trajectorySummaries: {
          "main-idle": { status: "CASCADE_RUN_STATUS_IDLE", summary: "Parent Main", lastModifiedTime: new Date(STALE_10M).toISOString() },
          "sub-viewed": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(STALE_10M).toISOString(), metadata: { rootConversationId: "main-idle", subagentSpec: { role: "Viewed Sub", typeName: "coder" } } },
          "sub-unviewed": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(STALE_10M).toISOString(), metadata: { rootConversationId: "main-idle", subagentSpec: { role: "Old Sibling", typeName: "coder" } } }
        }
      });

      const tree = findActiveAgentTree({
        conversationsDir: convDir,
        currentConversationId: "sub-viewed",
        cascadeStatuses,
        includeIdleMain: false,
        nowMs: NOW
      });

      assert.strictEqual(tree.mainCount, 1);
      assert.strictEqual(tree.subagentCount, 1);
      assert.strictEqual(tree.roots[0].conversationId, "main-idle");
      assert.strictEqual(tree.roots[0].isCurrent, false);
      assert.deepStrictEqual(tree.roots[0].children.map((c) => c.conversationId), ["sub-viewed"]);
      assert.strictEqual(tree.roots[0].children[0].isCurrent, true);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  test("agent-tree: retains idle main across multi-level subagent chain while pruning idle intermediate", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-parent-chain-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      createAgentDb(convDir, "main-top", STALE_10M);
      createAgentDb(convDir, "sub-mid", STALE_10M);
      createAgentDb(convDir, "sub-leaf", STALE_10M);

      const cascadeStatuses = parseCascadeStatuses({
        trajectorySummaries: {
          "main-top": { status: "CASCADE_RUN_STATUS_IDLE", summary: "Top Main", lastModifiedTime: new Date(STALE_10M).toISOString() },
          "sub-mid": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(STALE_10M).toISOString(), metadata: { parentConversationId: "main-top", subagentSpec: { role: "Mid", typeName: "planner" } } },
          "sub-leaf": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(STALE_10M).toISOString(), metadata: { parentConversationId: "sub-mid", subagentSpec: { role: "Leaf", typeName: "coder" } } }
        }
      });

      const tree = findActiveAgentTree({
        conversationsDir: convDir,
        currentConversationId: "sub-leaf",
        cascadeStatuses,
        includeIdleMain: false,
        nowMs: NOW
      });

      assert.strictEqual(tree.mainCount, 1);
      assert.strictEqual(tree.subagentCount, 1);
      assert.strictEqual(tree.roots[0].conversationId, "main-top");
      assert.deepStrictEqual(tree.roots[0].children.map((c) => c.conversationId), ["sub-leaf"]);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  test("agent-tree: promotes viewed idle subagent to standalone root when parent DB is missing", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-parent-missing-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      createAgentDb(convDir, "sub-orphan", STALE_10M);

      const cascadeStatuses = parseCascadeStatuses({
        trajectorySummaries: {
          "sub-orphan": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(STALE_10M).toISOString(), metadata: { rootConversationId: "missing-parent", subagentSpec: { role: "Orphan", typeName: "coder" } } }
        }
      });

      const tree = findActiveAgentTree({
        conversationsDir: convDir,
        currentConversationId: "sub-orphan",
        cascadeStatuses,
        includeIdleMain: false,
        nowMs: NOW
      });

      assert.strictEqual(tree.mainCount, 1);
      assert.strictEqual(tree.subagentCount, 0);
      assert.strictEqual(tree.roots[0].conversationId, "sub-orphan");
      assert.strictEqual(tree.roots[0].isCurrent, true);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  await testAsync("app.js: preserves unchanged card-header-btn DOM identity across identical renders", async () => {
    const payload = {
      ok: true,
      agentTree: { roots: [makeNode("main-a", { children: [makeNode("sub-1")] })], mainCount: 1, subagentCount: 1 }
    };
    const harness = createDashboardHarness(payload);
    await harness.flushMicrotasks();

    const firstMainBtn = findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"))[0];
    const firstSubBtn = findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"))[1];
    assert.ok(firstMainBtn && firstSubBtn);

    harness.triggerRender(payload);
    const secondBtns = findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"));
    assert.strictEqual(secondBtns[0], firstMainBtn);
    assert.strictEqual(secondBtns[1], firstSubBtn);

    firstMainBtn.click();
    assert.deepStrictEqual(harness.toggledIds, ["main-a"]);
  });

  await testAsync("app.js: defers DOM replacement during pointer press so first click switches conversation", async () => {
    const initial = { ok: true, agentTree: { roots: [makeNode("main-a", { currentTokensFormatted: "10K" })], mainCount: 1, subagentCount: 0 } };
    const updated = { ok: true, agentTree: { roots: [makeNode("main-b", { currentTokensFormatted: "99K" }), makeNode("main-a", { currentTokensFormatted: "25K" })], mainCount: 2, subagentCount: 0 } };
    const harness = createDashboardHarness(initial);
    await harness.flushMicrotasks();

    const originalBtn = findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"))[0];
    harness.treeRoot.dispatchEvent("pointerdown", { pointerId: 1 });
    harness.triggerRender(updated);

    // Button stays intact while pointer is pressed even though new payload arrived
    const duringBtns = findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"));
    assert.strictEqual(duringBtns.length, 1);
    assert.strictEqual(duringBtns[0], originalBtn);

    harness.windowObj.dispatchEvent("pointerup", { pointerId: 1 });
    originalBtn.click();
    assert.deepStrictEqual(harness.toggledIds, ["main-a"]);

    harness.flushZeroDelayTimers();
    const afterGroups = harness.treeRoot.children.map((g) => g.getAttribute("data-conv-id"));
    assert.deepStrictEqual(afterGroups, ["main-b", "main-a"]);
  });

  await testAsync("app.js: defers DOM replacement during Enter key press and releases guard on window blur", async () => {
    const initial = { ok: true, agentTree: { roots: [makeNode("main-a")], mainCount: 1, subagentCount: 0 } };
    const updated = { ok: true, agentTree: { roots: [makeNode("main-a", { currentTokensFormatted: "88K" })], mainCount: 1, subagentCount: 0 } };
    const harness = createDashboardHarness(initial);
    await harness.flushMicrotasks();

    const originalBtn = findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"))[0];
    harness.treeRoot.dispatchEvent("keydown", { key: "Enter" });
    harness.triggerRender(updated);
    assert.strictEqual(findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"))[0], originalBtn);

    harness.windowObj.dispatchEvent("blur");
    harness.flushZeroDelayTimers();
    const nextBtn = findElements(harness.treeRoot, (el) => el.classList?.contains("card-header-btn"))[0];
    assert.notStrictEqual(nextBtn, originalBtn);
    assert.ok(harness.treeRoot.textContent.includes("88K"));
  });

  await testAsync("app.js: updates only changed sibling, reuses empty state, and toggles view mode immediately", async () => {
    const initial = {
      ok: true,
      agentTree: { roots: [makeNode("main-a"), makeNode("main-b")], mainCount: 2, subagentCount: 0 }
    };
    const changedOne = {
      ok: true,
      agentTree: { roots: [makeNode("main-a", { currentTokensFormatted: "44K" }), makeNode("main-b")], mainCount: 2, subagentCount: 0 }
    };
    const harness = createDashboardHarness(initial);
    await harness.flushMicrotasks();

    const btnA1 = findElements(harness.treeRoot.children[0], (el) => el.classList?.contains("card-header-btn"))[0];
    const btnB1 = findElements(harness.treeRoot.children[1], (el) => el.classList?.contains("card-header-btn"))[0];

    harness.triggerRender(changedOne);
    const btnA2 = findElements(harness.treeRoot.children[0], (el) => el.classList?.contains("card-header-btn"))[0];
    const btnB2 = findElements(harness.treeRoot.children[1], (el) => el.classList?.contains("card-header-btn"))[0];
    assert.notStrictEqual(btnA2, btnA1);
    assert.strictEqual(btnB2, btnB1);

    harness.setPayload(changedOne);
    harness.detailBtn.click();
    assert.ok(harness.treeRoot.children[0].children[0].children[1].classList.contains("is-simple"));

    harness.triggerRender({ ok: true, agentTree: { roots: [], mainCount: 0, subagentCount: 0 } });
    const emptyEl1 = harness.treeRoot.children[0];
    assert.strictEqual(emptyEl1.classList.contains("empty-state"), true);
    harness.triggerRender({ ok: true, agentTree: { roots: [], mainCount: 0, subagentCount: 0 } });
    assert.strictEqual(harness.treeRoot.children[0], emptyEl1);
  });

  return { passed, failed };
}

const isMain = Boolean(process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase());
if (isMain) {
  runDashboardFixesTests()
    .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
    .catch((err) => { console.error("[FATAL] Dashboard fixes test runner failed:", err); process.exit(1); });
}
