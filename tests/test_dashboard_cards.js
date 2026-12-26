/**
 * Antigravity Token Tracker — Adversarial v1.4.0 Dashboard Cards DOM & CSS Contract Suite.
 * Validates sidecars/dashboard/cards.js, base.css, styles.css, index.html, and server.mjs:
 * - 2-row <button class="card-header-btn"> with role pill + model name, .step-badge tooltips, status & .is-current
 * - Shared Col 1 (.rows-stack: Context, Cache, Compact square bars + .turns-row) & Col 2 (.files-vert: Read, Created, Edited)
 * - 1/1 main card (.main-body.is-detailed 4-col vs .main-body.is-simple 2-col, zero footer)
 * - 1/2 side-by-side subagent cards (.sub-branch grid, .sub-body 2-col, .sub-tags-footer in detailed mode only)
 * - Boundary & negative paths: empty skills/tools ("None"), null/malformed activityStats, zero/overflow tokens, missing modelUsage
 */

import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DASHBOARD_DIR = path.join(REPO_ROOT, "sidecars", "dashboard");
const REMOVED_CLASSES = ["has-stats", "agent-stats", "card-footer-tools", "card-footer-tools-sub"];

function createCardsHarness({ withToggleFn = true } = {}) {
  class MockElement {
    constructor(tagName, namespaceURI = null) {
      this.tagName = String(tagName).toLowerCase();
      this.namespaceURI = namespaceURI;
      this.className = "";
      this._textContent = "";
      this.title = "";
      this.type = "";
      this.disabled = false;
      this.attributes = new Map();
      this.children = [];
      this.listeners = new Map();
      this.style = {
        _props: new Map(),
        setProperty(k, v) { const s = String(v); this._props.set(k, s); this[k] = s; },
        getPropertyValue(k) { return this._props.has(k) ? this._props.get(k) : (typeof this[k] === "string" ? this[k] : ""); }
      };
    }
    get textContent() { return this.children.length === 0 ? this._textContent : this._textContent + this.children.map((c) => c.textContent).join(""); }
    set textContent(value) { this._textContent = String(value ?? ""); this.children = []; }
    setAttribute(key, value) { const s = String(value); this.attributes.set(key, s); if (key === "class") this.className = s; }
    getAttribute(key) { return this.attributes.has(key) ? this.attributes.get(key) : null; }
    appendChild(child) { this.children.push(child); return child; }
    append(...nodes) { for (const n of nodes) this.appendChild(typeof n === "string" ? { nodeType: 3, textContent: n } : n); }
    addEventListener(type, fn) { const list = this.listeners.get(type) || []; list.push(fn); this.listeners.set(type, list); }
    click() { if (!this.disabled) for (const fn of this.listeners.get("click") || []) fn({ currentTarget: this }); }
  }

  const toggledIds = [];
  const windowObj = {
    location: { href: "http://127.0.0.1:8979/" },
    sidecar: withToggleFn ? { ui: { toggleConversation: (id) => toggledIds.push(id) } } : {}
  };
  const documentObj = {
    createElement: (tag) => new MockElement(tag),
    createElementNS: (ns, tag) => new MockElement(tag, ns),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) })
  };
  const cardsSource = fs.readFileSync(path.join(DASHBOARD_DIR, "cards.js"), "utf8");
  vm.runInContext(cardsSource, vm.createContext({ window: windowObj, document: documentObj, URL, Date, Math, Number, String, Array, Object }));
  return { cards: windowObj.TokenTrackerCards, toggledIds, windowObj };
}

function findElements(root, predicate, out = []) {
  if (!root || typeof root !== "object") return out;
  if (predicate(root)) out.push(root);
  for (const child of root.children || []) findElements(child, predicate, out);
  return out;
}

const hasClass = (el, name) => String(el?.className || "").split(/\s+/).includes(name);

function collectText(el) {
  if (!el || typeof el !== "object") return "";
  if (el.nodeType === 3) return String(el.textContent ?? "");
  const own = typeof el._textContent === "string" ? el._textContent : String(el.textContent || "");
  const parts = own ? [own] : [];
  let prevIsText = false;
  for (const child of el.children || []) {
    const isText = child?.nodeType === 3;
    const childText = collectText(child);
    if (!childText) continue;
    if (parts.length > 0 && !isText && !prevIsText) parts.push(" ");
    parts.push(childText);
    prevIsText = isText;
  }
  return parts.join("").trim();
}

function assertNoRemovedClasses(root, label) {
  for (const cls of REMOVED_CLASSES) {
    assert.strictEqual(findElements(root, (n) => hasClass(n, cls)).length, 0, `${label} must not contain .${cls}`);
  }
}

/**
 * Runs the v1.4.0 dashboard cards DOM & CSS contract test suite.
 * @returns {Promise<{ passed: number, failed: number }>}
 */
export async function runDashboardCardsTests() {
  console.log("--- Running test_dashboard_cards.js ---");
  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try { fn(); console.log(`  [PASS] ${name}`); passed++; }
    catch (err) { console.error(`  [FAIL] ${name}: ${err.message}`); failed++; }
  }

  const sampleTask = {
    currentIndex: 2,
    totalCount: 3,
    currentTitle: "Fix waiting bug",
    steps: [
      { status: "done", title: "Inspect tree" },
      { status: "in_progress", title: "Fix waiting bug" },
      { status: "pending", title: "Write tests" }
    ]
  };
  const baseStats = {
    skillsUsedCount: 2,
    skillsUsed: ["agent-team", "context-mode"],
    toolCallsCount: 9,
    turnsCount: 4,
    topTools: [{ name: "read_file", count: 4 }, { name: "edit_file", count: 3 }, { name: "run_command", count: 2 }],
    filesReadCount: 3,
    filesCreatedCount: 1,
    filesEditedCount: 2,
    activeTask: sampleTask
  };
  const mainNode = {
    conversationId: "main-conv-123",
    shortId: "main-con",
    conversationName: "Main Session",
    isCurrent: true,
    isActive: true,
    runState: "running",
    modelName: "Gemini 4 Hydrogen (High)",
    currentTokensFormatted: "250k",
    maxTokensFormatted: "1.05M",
    percentUsed: 23.8,
    cachedTokensFormatted: "150k",
    totalCacheTokensFormatted: "250k",
    hitRatioPercent: 60.0,
    activeTokensFormatted: "250k",
    thresholdTokensFormatted: "838k",
    percentCompacted: 29.8,
    activityStats: baseStats
  };
  const subNode = { ...mainNode, conversationId: "sub-conv-456", shortId: "sub-conv", subagentName: "team-test", subagentType: "tester", isCurrent: true };

  test("cards.js: 2-row button.card-header-btn with role pill, model name, click toggle, and disabled fallback", () => {
    const { cards, toggledIds } = createCardsHarness();
    const cases = [
      ["main", cards.buildMainCard(mainNode, "detailed"), "card-head", "main-meta-row", "main-role", "main", "main-model-name", "switch to Main Session"],
      ["sub", cards.buildSubagentCard(subNode, "detailed"), "sub-head", "sub-meta-row", "sub-role", "tester", "sub-model-name", "switch to team-test"]
    ];
    for (const [label, el, headCls, metaCls, roleCls, expectedRole, modelCls, expectedTitle] of cases) {
      const headerBtn = findElements(el, (n) => n.tagName === "button" && hasClass(n, "card-header-btn"))[0];
      assert.strictEqual(Boolean(headerBtn), true, `${label} missing button.card-header-btn`);
      assert.strictEqual(headerBtn.type, "button");
      assert.strictEqual(headerBtn.disabled, false);
      assert.strictEqual(headerBtn.title, expectedTitle);
      assert.strictEqual(headerBtn.getAttribute("aria-label"), expectedTitle);
      assert.strictEqual(headerBtn.children.length, 2);
      assert.strictEqual(hasClass(headerBtn.children[0], headCls), true);
      assert.strictEqual(hasClass(headerBtn.children[1], metaCls), true);
      assert.strictEqual(findElements(headerBtn.children[0], (n) => hasClass(n, "status-ind")).length, 1);

      const metaChildren = headerBtn.children[1].children;
      assert.strictEqual(metaChildren.length, 2);
      assert.strictEqual(hasClass(metaChildren[0], roleCls), true);
      assert.strictEqual(metaChildren[0].textContent, expectedRole);
      assert.strictEqual(metaChildren[0].title, expectedRole);
      assert.strictEqual(hasClass(metaChildren[1], modelCls), true);
      assert.strictEqual(metaChildren[1].textContent, "Gemini 4 Hydrogen (High)");
      assert.strictEqual(metaChildren[1].title, "Gemini 4 Hydrogen (High)");
      headerBtn.click();
    }
    assert.deepStrictEqual(toggledIds, ["main-conv-123", "sub-conv-456"]);

    for (const badId of ["", "   ", "--", null, undefined]) {
      const disabledMain = cards.buildMainCard({ ...mainNode, conversationId: badId, conversationName: "" }, "simple");
      const disabledSub = cards.buildSubagentCard({ ...subNode, conversationId: badId, subagentName: "", subagentType: "" }, "simple");
      assert.strictEqual(findElements(disabledMain, (n) => hasClass(n, "short-id"))[0].textContent, "main-con");
      assert.strictEqual(findElements(disabledSub, (n) => hasClass(n, "short-id") && hasClass(n, "sub-name-fallback"))[0].textContent, "sub-conv");
      assert.strictEqual(findElements(disabledSub, (n) => hasClass(n, "sub-role"))[0].textContent, "subagent");

      for (const btn of [
        findElements(disabledMain, (n) => n.tagName === "button" && hasClass(n, "card-header-btn"))[0],
        findElements(disabledSub, (n) => n.tagName === "button" && hasClass(n, "card-header-btn"))[0]
      ]) {
        assert.strictEqual(btn.disabled, true);
        assert.strictEqual(btn.title, "No conversation available");
        assert.strictEqual(btn.getAttribute("aria-label")?.includes("(no conversation available)"), true);
        btn.click();
      }
    }
    assert.deepStrictEqual(toggledIds, ["main-conv-123", "sub-conv-456"]);
  });

  test("cards.js: shared Col 1 (.rows-stack Context/Cache/Compact + .turns-row) & Col 2 (.files-vert Read/Created/Edited)", () => {
    const { cards } = createCardsHarness();

    for (const [label, el] of [
      ["main-detailed", cards.buildMainCard(mainNode, "detailed")],
      ["main-simple", cards.buildMainCard(mainNode, "simple")],
      ["sub-detailed", cards.buildSubagentCard(subNode, "detailed")],
      ["sub-simple", cards.buildSubagentCard(subNode, "simple")]
    ]) {
      assertNoRemovedClasses(el, label);
      const cardText = collectText(el);
      for (const forbidden of ["Compaction", "Activity", "Files", "Top Tools"]) {
        assert.strictEqual(cardText.includes(forbidden), false, `${label} must not contain "${forbidden}"`);
      }

      const stack = findElements(el, (n) => hasClass(n, "rows-stack") && hasClass(n, "metrics-stack"));
      assert.strictEqual(stack.length, 1, `${label} expected 1 .rows-stack.metrics-stack`);
      assert.strictEqual(stack[0].children.length, 4, `${label} expected 3 metric-items + 1 turns-row`);
      assert.deepStrictEqual(findElements(stack[0], (n) => hasClass(n, "metric-k")).map((n) => n.textContent), ["Context", "Cache", "Compact"]);
      assert.deepStrictEqual(findElements(stack[0], (n) => hasClass(n, "metric-v")).map((n) => n.textContent), ["250k / 1.05M", "150k / 250k", "250k / 838k"]);

      const tags = findElements(stack[0], (n) => hasClass(n, "metric-tag"));
      assert.deepStrictEqual(tags.map((t) => t.textContent), ["23.8%", "60%", "29.8%"]);
      assert.deepStrictEqual(tags.map((t) => t.className), ["metric-tag ok", "metric-tag ok", "metric-tag ok"]);

      const bars = findElements(stack[0], (n) => hasClass(n, "metric-bar"));
      const fills = findElements(stack[0], (n) => hasClass(n, "metric-fill"));
      assert.deepStrictEqual(bars.map((b) => b.getAttribute("aria-label")), ["Context", "Cache", "Compact"]);
      assert.deepStrictEqual(bars.map((b) => b.getAttribute("aria-valuenow")), ["23.8", "60", "29.8"]);
      assert.deepStrictEqual(fills.map((f) => f.style.width), ["23.8%", "60%", "29.8%"]);
      assert.deepStrictEqual(fills.map((f) => f.className), ["metric-fill ok", "metric-fill ok", "metric-fill ok"]);

      const turnsRow = stack[0].children[3];
      assert.strictEqual(hasClass(turnsRow, "turns-row"), true);
      const turnItems = findElements(turnsRow, (n) => hasClass(n, "turns-item"));
      assert.deepStrictEqual(turnItems.map((i) => i.children[0].textContent), ["Turns", "Tool calls"]);
      assert.deepStrictEqual(turnItems.map((i) => i.children[1].textContent), ["4", "9"]);
      assert.strictEqual(hasClass(turnItems[0].children[1], "stat-num") && hasClass(turnItems[1].children[1], "stat-num"), true);

      const filesCol = findElements(el, (n) => hasClass(n, "files-vert"));
      assert.strictEqual(filesCol.length, 1, `${label} expected 1 .files-vert`);
      const fileStats = findElements(filesCol[0], (n) => hasClass(n, "file-stat"));
      assert.deepStrictEqual(fileStats.map((s) => s.children[0].textContent), ["Read", "Created", "Edited"]);
      assert.deepStrictEqual(fileStats.map((s) => s.children[1].textContent), ["3", "1", "2"]);
    }

    const warnCard = cards.buildMainCard({ ...mainNode, percentUsed: 60, hitRatioPercent: 20, percentCompacted: 84.9 }, "simple");
    const dangerCard = cards.buildMainCard({ ...mainNode, percentUsed: 85, hitRatioPercent: 19.9, percentCompacted: 59.9 }, "simple");
    assert.deepStrictEqual(findElements(warnCard, (n) => hasClass(n, "metric-fill")).map((f) => f.className), ["metric-fill warn", "metric-fill warn", "metric-fill warn"]);
    assert.deepStrictEqual(findElements(dangerCard, (n) => hasClass(n, "metric-fill")).map((f) => f.className), ["metric-fill danger", "metric-fill danger", "metric-fill ok"]);
  });

  test("cards.js: 1/1 main card uses 4-col .main-body.is-detailed (Skills + Tools, zero footer) and 2-col .main-body.is-simple", () => {
    const { cards } = createCardsHarness();

    const detailed = cards.buildMainCard(mainNode, "detailed");
    assert.strictEqual(detailed.children.length, 2, "main-detailed must have header + body only (zero footer)");
    assert.strictEqual(findElements(detailed, (n) => hasClass(n, "sub-tags-footer")).length, 0);
    const detailedBody = detailed.children[1];
    assert.strictEqual(hasClass(detailedBody, "main-body") && hasClass(detailedBody, "is-detailed"), true);
    assert.deepStrictEqual(detailedBody.children.map((c) => c.className), ["rows-stack metrics-stack", "files-vert", "tag-col", "tag-col"]);

    const [, , skillsCol, toolsCol] = detailedBody.children;
    assert.strictEqual(skillsCol.children[0].textContent, "Skills");
    assert.strictEqual(toolsCol.children[0].textContent, "Tools");
    assert.deepStrictEqual(findElements(skillsCol, (n) => hasClass(n, "stat-chip")).map((c) => c.textContent), ["agent-team", "context-mode"]);
    assert.deepStrictEqual(findElements(toolsCol, (n) => hasClass(n, "stat-chip")).map((c) => c.textContent), ["read_file (4)", "edit_file (3)", "run_command (2)"]);
    assert.deepStrictEqual(findElements(toolsCol, (n) => hasClass(n, "stat-num")).map((n) => n.textContent), ["4", "3", "2"]);

    const simple = cards.buildMainCard(mainNode, "simple");
    assert.strictEqual(simple.children.length, 2);
    const simpleBody = simple.children[1];
    assert.strictEqual(hasClass(simpleBody, "main-body") && hasClass(simpleBody, "is-simple"), true);
    assert.deepStrictEqual(simpleBody.children.map((c) => c.className), ["rows-stack metrics-stack", "files-vert"]);
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "tag-col") || hasClass(n, "stat-chip")).length, 0);
  });

  test("cards.js: 1/2 subagent card renders 2-col .sub-body and unified .sub-tags-footer in detailed mode only", () => {
    const { cards } = createCardsHarness();

    const detailed = cards.buildSubagentCard(subNode, "detailed");
    assert.strictEqual(detailed.children.length, 3);
    assert.strictEqual(hasClass(detailed.children[1], "sub-body"), true);
    assert.deepStrictEqual(detailed.children[1].children.map((c) => c.className), ["rows-stack metrics-stack", "files-vert"]);
    assert.strictEqual(findElements(detailed, (n) => hasClass(n, "tag-col")).length, 0);

    const footer = detailed.children[2];
    assert.strictEqual(hasClass(footer, "sub-tags-footer"), true);
    const groups = findElements(footer, (n) => hasClass(n, "tag-group"));
    assert.strictEqual(groups.length, 2);
    assert.strictEqual(groups[0].children[0].textContent, "Skills");
    assert.deepStrictEqual(findElements(groups[0], (n) => hasClass(n, "stat-chip")).map((c) => c.textContent), ["agent-team", "context-mode"]);
    assert.strictEqual(groups[1].children[0].textContent, "Tools");
    assert.deepStrictEqual(findElements(groups[1], (n) => hasClass(n, "stat-chip")).map((c) => c.textContent), ["read_file (4)", "edit_file (3)", "run_command (2)"]);

    const simple = cards.buildSubagentCard(subNode, "simple");
    assert.strictEqual(simple.children.length, 2);
    assert.strictEqual(hasClass(simple.children[1], "sub-body"), true);
    assert.strictEqual(simple.children[1].children.length, 2);
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "sub-tags-footer") || hasClass(n, "stat-chip")).length, 0);
  });

  test("cards.js: renders .step-badge with multiline checklist tooltip when activeTask present, omits when null", () => {
    const { cards } = createCardsHarness();
    for (const [el, headCls] of [
      [cards.buildMainCard(mainNode, "simple"), "card-head"],
      [cards.buildSubagentCard(subNode, "simple"), "sub-head"]
    ]) {
      const badges = findElements(findElements(el, (n) => hasClass(n, headCls))[0], (n) => hasClass(n, "step-badge"));
      assert.strictEqual(badges.length, 1);
      assert.strictEqual(badges[0].textContent, "2/3: Fix waiting bug");
      assert.strictEqual(badges[0].title, "✓ Inspect tree\n▶ Fix waiting bug\n○ Write tests");
    }

    const mixedTaskNode = {
      ...mainNode,
      activityStats: {
        ...baseStats,
        activeTask: {
          currentIndex: 3, totalCount: 4, currentTitle: "Retry check",
          steps: [{ status: "failed", title: "First fail" }, { status: "skipped", title: "Skipped item" }, { status: "in_progress", title: "Retry check" }, { status: "pending", title: "Final verify" }]
        }
      }
    };
    assert.strictEqual(findElements(cards.buildMainCard(mixedTaskNode, "detailed"), (n) => hasClass(n, "step-badge"))[0].title, "✕ First fail\n– Skipped item\n▶ Retry check\n○ Final verify");
    assert.strictEqual(findElements(cards.buildMainCard({ ...mainNode, activityStats: { ...baseStats, activeTask: null } }, "detailed"), (n) => hasClass(n, "step-badge")).length, 0);
    assert.strictEqual(findElements(cards.buildSubagentCard({ ...subNode, activityStats: { ...baseStats, activeTask: null } }, "detailed"), (n) => hasClass(n, "step-badge")).length, 0);
  });

  test("cards.js: negative & boundary paths for empty skills/tools, null activityStats, zero/overflow tokens, and missing modelUsage", () => {
    const { cards, windowObj } = createCardsHarness({ withToggleFn: false });

    const emptyTagsMain = cards.buildMainCard({ ...mainNode, activityStats: { ...baseStats, skillsUsed: [], skillsUsedCount: 0, topTools: [] } }, "detailed");
    const emptyTagsSub = cards.buildSubagentCard({ ...subNode, activityStats: { ...baseStats, skillsUsed: [], skillsUsedCount: 0, topTools: [] } }, "detailed");
    for (const [label, card] of [["empty-main", emptyTagsMain], ["empty-sub", emptyTagsSub]]) {
      assert.strictEqual(findElements(card, (n) => hasClass(n, "stat-chip")).length, 0, `${label} expected 0 chips`);
      assert.deepStrictEqual(findElements(card, (n) => hasClass(n, "stat-none")).map((n) => n.textContent), ["None", "None"]);
    }

    for (const badStats of [
      null,
      undefined,
      { turnsCount: -5, toolCallsCount: "bad", filesReadCount: null, filesCreatedCount: -1, filesEditedCount: NaN, skillsUsed: ["", 42, null], topTools: [{ name: "", count: 5 }, { name: "ok_tool", count: -3 }] }
    ]) {
      const card = cards.buildMainCard({ ...mainNode, activityStats: badStats }, "detailed");
      assert.deepStrictEqual(findElements(card, (n) => hasClass(n, "turns-item") || hasClass(n, "file-stat")).map((n) => n.children[1].textContent), ["0", "0", "0", "0", "0"]);
    }
    const cappedToolsCard = cards.buildMainCard({
      ...mainNode,
      activityStats: { ...baseStats, topTools: [{ name: "t1", count: 9 }, { name: "t2", count: 8 }, { name: "t3", count: 7 }, { name: "t4", count: 6 }] }
    }, "detailed");
    assert.deepStrictEqual(findElements(cappedToolsCard.children[1].children[3], (n) => hasClass(n, "stat-chip")).map((c) => c.textContent), ["t1 (9)", "t2 (8)", "t3 (7)"]);

    const missingUsageCard = cards.buildMainCard({
      conversationId: "no-usage-1", shortId: "no-usage", trajectoryKb: 42, thresholdKb: 512,
      percentUsed: -15, hitRatioPercent: NaN, percentCompacted: 145, activityStats: null
    }, "detailed");
    assert.strictEqual(findElements(missingUsageCard, (n) => hasClass(n, "main-model-name"))[0].textContent, "Unknown");
    assert.deepStrictEqual(findElements(missingUsageCard, (n) => hasClass(n, "metric-v")).map((n) => n.textContent), ["0 / 1.05M", "0 / 0", "42 / 512 KB"]);
    assert.deepStrictEqual(findElements(missingUsageCard, (n) => hasClass(n, "metric-tag")).map((n) => n.textContent), ["0%", "0%", "100%"]);
    assert.deepStrictEqual(findElements(missingUsageCard, (n) => hasClass(n, "metric-fill")).map((f) => f.style.width), ["0%", "0%", "100%"]);
    assert.deepStrictEqual(findElements(missingUsageCard, (n) => hasClass(n, "metric-fill")).map((f) => f.className), ["metric-fill ok", "metric-fill danger", "metric-fill danger"]);

    assert.strictEqual(cards.clampPercent(-10), 0);
    assert.strictEqual(cards.clampPercent(150), 100);
    assert.strictEqual(cards.clampPercent(Infinity), 0);
    assert.strictEqual(cards.formatPercent("bad"), "0%");
    assert.strictEqual(cards.formatPercent(42.34), "42.3%");
    assert.strictEqual(cards.formatIdleElapsed("invalid-date"), "");
    cards.onSelectConversation("");
    assert.strictEqual(windowObj.location.href, "http://127.0.0.1:8979/");
    cards.onSelectConversation("conv-fallback-99");
    assert.strictEqual(windowObj.location.href, "http://127.0.0.1:8979/?conversationId=conv-fallback-99");
  });

  test("cards.js: running .status-spin, status states, .is-current, and deterministic --badge-accent tinting", () => {
    const { cards } = createCardsHarness();
    const getAccent = (el) => el.style.getPropertyValue("--badge-accent") || el.style["--badge-accent"] || "";

    for (const [label, el] of [["main", cards.buildMainCard(mainNode, "detailed")], ["sub", cards.buildSubagentCard(subNode, "detailed")]]) {
      assert.strictEqual(hasClass(el, "is-current") && hasClass(el, "state-running"), true, `${label} missing .is-current/.state-running`);
      assert.strictEqual(collectText(el).includes("Current"), false, `${label} must not render 'Current'`);
      assert.strictEqual(findElements(el, (n) => hasClass(n, "mini-ring") || hasClass(n, "rings-trio") || hasClass(n, "sub-rings-row")).length, 0);

      const spinSvg = findElements(el, (n) => n.tagName === "svg" && hasClass(n, "status-spin"))[0];
      assert.strictEqual(Boolean(spinSvg), true, `${label} missing .status-spin svg`);
      assert.match(String(spinSvg.style.animationDelay), /^-\d+ms$/);
      const delayMs = Number(String(spinSvg.style.animationDelay).replace("ms", ""));
      assert.strictEqual(delayMs <= 0 && delayMs > -900, true);
    }

    const inactiveMain = cards.buildMainCard({ ...mainNode, isCurrent: false, isActive: false, runState: "idle", lastActivityAt: new Date(Date.now() - 180_000).toISOString() }, "simple");
    const questionSub = cards.buildSubagentCard({ ...subNode, isCurrent: false, isActive: true, runState: "question" }, "simple");
    const waitingSub = cards.buildSubagentCard({ ...subNode, isCurrent: false, isActive: false, runState: "waiting" }, "simple");
    const errorSub = cards.buildSubagentCard({ ...subNode, isCurrent: false, isActive: false, runState: "error" }, "simple");
    assert.strictEqual(!hasClass(inactiveMain, "is-current") && hasClass(inactiveMain, "state-idle") && hasClass(questionSub, "state-question") && hasClass(waitingSub, "state-waiting") && hasClass(errorSub, "state-error"), true);
    assert.strictEqual(findElements(questionSub, (n) => hasClass(n, "status-question"))[0].title === "Waiting for response" && findElements(waitingSub, (n) => hasClass(n, "status-waiting"))[0].title === "Waiting on timer or background task" && findElements(waitingSub, (n) => n.tagName === "path" && n.getAttribute("d") === "M8 4.8v3.4l2.2 1.3").length === 1 && findElements(inactiveMain, (n) => n.tagName === "rect").length === 1, true);
    assert.strictEqual(cards.buildStatusIndicator({ runState: "error" }).title, "Ended with error");

    const cardA = cards.buildMainCard(mainNode, "detailed");
    const cardB = cards.buildMainCard({
      ...mainNode, conversationId: "main-conv-999",
      activityStats: { ...baseStats, topTools: [{ name: "read_file", count: 72 }, { name: "run_command", count: 1 }] }
    }, "detailed");
    const subA = cards.buildSubagentCard({ ...subNode, conversationId: "sub-1", subagentType: "team-coder" }, "detailed");
    const subB = cards.buildSubagentCard({ ...subNode, conversationId: "sub-2", subagentType: "team-coder" }, "detailed");
    const subC = cards.buildSubagentCard({ ...subNode, conversationId: "sub-3", subagentType: "team-auditor" }, "detailed");

    const read4Accent = getAccent(findElements(cardA.children[1].children[3], (n) => hasClass(n, "stat-chip"))[0]);
    const read72Accent = getAccent(findElements(cardB.children[1].children[3], (n) => hasClass(n, "stat-chip"))[0]);
    assert.strictEqual(read4Accent.startsWith("hsl(") && read4Accent === read72Accent, true);
    assert.strictEqual(getAccent(findElements(subA, (n) => hasClass(n, "sub-role"))[0]), getAccent(findElements(subB, (n) => hasClass(n, "sub-role"))[0]));
    assert.notStrictEqual(getAccent(findElements(subA, (n) => hasClass(n, "sub-role"))[0]), getAccent(findElements(subC, (n) => hasClass(n, "sub-role"))[0]));

    const getAgentAccent = (el) => el.style.getPropertyValue("--agent-accent") || el.style["--agent-accent"] || "";
    const getAgentIdle = (el) => el.style.getPropertyValue("--agent-accent-idle") || el.style["--agent-accent-idle"] || "";
    const mainUpper = cards.buildMainCard({ ...mainNode, conversationName: "Different Title", subagentType: "  MAIN  " }, "simple");
    assert.strictEqual(hasClass(cardA, "agent-tinted") && hasClass(mainUpper, "agent-tinted"), true);
    assert.strictEqual(getAgentAccent(cardA), cards.computeBadgeAccentColor("main"));
    assert.strictEqual(getAgentAccent(cardA), getAgentAccent(mainUpper));
    assert.strictEqual(getAgentAccent(cardA), getAccent(findElements(cardA, (n) => hasClass(n, "main-role"))[0]));
    assert.strictEqual(getAgentIdle(cardA), cards.computeAgentIdleAccentColor("main"));
    assert.match(getAgentIdle(cardA), /^hsl\(\d+,\s*46%,\s*48%\)$/);
    const hueMatch = getAgentAccent(cardA).match(/^hsl\((\d+),\s*76%,\s*52%\)$/);
    assert.strictEqual(Boolean(hueMatch) && Number(hueMatch[1]) >= 12 && Number(hueMatch[1]) < 230, true);
    assert.strictEqual(getAgentAccent(subA), getAgentAccent(subB));
    assert.strictEqual(getAgentAccent(subA), getAccent(findElements(subA, (n) => hasClass(n, "sub-role"))[0]));
    const subNamedX = cards.buildSubagentCard({ ...subNode, subagentName: "Database Debugger", subagentType: "qa" }, "simple");
    const subNamedY = cards.buildSubagentCard({ ...subNode, subagentName: "UI Verifier", subagentType: "qa" }, "simple");
    assert.strictEqual(getAgentAccent(subNamedX), getAgentAccent(subNamedY));
    assert.strictEqual(getAgentAccent(subNamedX), getAccent(findElements(subNamedX, (n) => hasClass(n, "sub-role"))[0]));
    assert.notStrictEqual(getAgentAccent(subNamedX), getAgentAccent(subC));
    const fallbackRoleCard = cards.buildMainCard({ ...mainNode, conversationName: "", shortId: "abc12345", subagentType: "" }, "simple");
    const fallbackSubCard = cards.buildSubagentCard({ ...subNode, subagentName: "", shortId: "--", subagentType: "" }, "simple");
    assert.strictEqual(hasClass(fallbackRoleCard, "agent-tinted") && getAgentAccent(fallbackRoleCard) === cards.computeBadgeAccentColor("main"), true);
    assert.strictEqual(hasClass(fallbackSubCard, "agent-tinted") && getAgentAccent(fallbackSubCard) === cards.computeBadgeAccentColor("subagent"), true);
  });

  test("CSS, HTML & server.mjs contracts: /base.css, uniform typography vars, square bars, 2-col sub-branch, zero removed selectors", () => {
    const baseCss = fs.readFileSync(path.join(DASHBOARD_DIR, "base.css"), "utf8");
    const stylesCss = fs.readFileSync(path.join(DASHBOARD_DIR, "styles.css"), "utf8");
    const indexHtml = fs.readFileSync(path.join(DASHBOARD_DIR, "index.html"), "utf8");
    const serverMjs = fs.readFileSync(path.join(DASHBOARD_DIR, "server.mjs"), "utf8");

    assert.strictEqual(/--tt-lbl-size:\s*10px;/.test(baseCss) && /--tt-val-size:\s*10.5px;/.test(baseCss), true);
    assert.strictEqual(/--tt-waiting:\s*#c8945e;/.test(baseCss) && /--tt-waiting-text:/.test(baseCss), true);

    const styleRules = [
      [/\.metric-k,\s*\.metric-lbl\s*\{[^}]*font-size:\s*var\(--tt-lbl-size\);/m, "uniform label size"],
      [/\.metric-v,\s*\.metric-val\s*\{[^}]*font-size:\s*var\(--tt-val-size\);/m, "uniform value size"],
      [/\.metric-bar\s*\{[^}]*border-radius:\s*0;/m, "square metric-bar"],
      [/\.metric-fill\s*\{[^}]*border-radius:\s*0;/m, "square metric-fill"],
      [/\.sub-branch\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/m, "2-col sub-branch"],
      [/@media\s*\(max-width:\s*459px\)\s*\{\s*\.sub-branch\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/m, "1-col sub-branch breakpoint"],
      [/@media\s*\(min-width:\s*700px\)\s*\{\s*\.sub-branch\s*\{\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/m, "3-col sub-branch breakpoint"],
      [/@media\s*\(min-width:\s*940px\)\s*\{\s*\.sub-branch\s*\{\s*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/m, "4-col sub-branch breakpoint"],
      [/\.main-body\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+54px;/m, "2-col main-body simple"],
      [/\.main-body\.is-detailed\s*\{[^}]*grid-template-columns:\s*minmax\(150px,\s*1\.55fr\)\s+54px\s+minmax\(78px,\s*0\.75fr\)\s+minmax\(100px,\s*0\.95fr\);/m, "4-col main-body detailed"],
      [/\.sub-body\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+48px;/m, "2-col sub-body"],
      [/\.main-card\.state-running,\s*\.sub-card\.state-running\s*\{\s*--card-accent:\s*var\(--tt-primary\);/m, "running card border"],
      [/\.main-card\.state-question,\s*\.sub-card\.state-question\s*\{\s*--card-accent:\s*var\(--tt-warning\);/m, "question card amber border"], [/\.status-question\s*\{\s*color:\s*var\(--tt-warning-text\);/m, "question status amber icon"],
      [/\.main-card\.state-waiting,\s*\.sub-card\.state-waiting\s*\{\s*--card-status-border:\s*var\(--tt-waiting\);/m, "waiting card light-brown left border"], [/\.status-waiting\s*\{\s*color:\s*var\(--tt-waiting-text\);/m, "waiting status light-brown icon"],
      [/\.main-card\.state-error,\s*\.sub-card\.state-error\s*\{\s*--card-accent:\s*var\(--tt-danger\);/m, "error card border"],
      [/\.main-card\.is-current,\s*\.sub-card\.is-current\s*\{[^}]*background:\s*color-mix\(/m, "selected highlight"],
      [/\.main-card\.agent-tinted,\s*\.sub-card\.agent-tinted\s*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--agent-accent-idle\)/m, "idle desaturated agent bg"],
      [/border-left:\s*4px solid var\(--card-status-border\);/m, "thick status left border on all cards"],
      [/\.main-card\.state-idle,\s*\.sub-card\.state-idle\s*\{\s*--card-status-border:\s*color-mix\(in srgb,\s*var\(--tt-muted\)/m, "idle gray status left border"],
      [/\.main-card\.is-current,\s*\.sub-card\.is-current\s*\{[^}]*border-top:\s*4px solid var\(--card-status-border\);/m, "thick top border on active card"],
      [/\.main-card\.agent-tinted\.state-running,[^}]*background:\s*color-mix\(in srgb,\s*var\(--agent-accent\)/m, "active agent bg"],
      [/\.main-card\.agent-tinted\s+\.conv-name,[^}]*color:\s*color-mix\(in srgb,\s*var\(--agent-accent\)/m, "agent name deterministic color"],
      [/\.main-card\.agent-tinted\.state-idle:not\(\.is-current\)\s+\.conv-name,[^}]*color:\s*color-mix\(in srgb,\s*var\(--agent-accent-idle\)/m, "idle desaturated agent name"]
    ];
    for (const [pattern, desc] of styleRules) {
      assert.strictEqual(pattern.test(stylesCss), true, `styles.css missing ${desc}`);
    }

    assert.strictEqual(/\.state-waiting[^{]*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--tt-waiting\)/m.test(stylesCss), false, "styles.css must not tint waiting background with --tt-waiting");
    for (const removedCls of REMOVED_CLASSES) {
      assert.strictEqual(stylesCss.includes(`.${removedCls}`), false, `styles.css must not define .${removedCls}`);
      assert.strictEqual(baseCss.includes(`.${removedCls}`), false, `base.css must not define .${removedCls}`);
    }

    const baseHrefIdx = indexHtml.indexOf('<link rel="stylesheet" href="/base.css">');
    const stylesHrefIdx = indexHtml.indexOf('<link rel="stylesheet" href="/styles.css">');
    assert.strictEqual(baseHrefIdx !== -1 && stylesHrefIdx !== -1 && baseHrefIdx < stylesHrefIdx, true);
    assert.strictEqual(serverMjs.includes('app.page("/base.css"') && serverMjs.includes('url.pathname === "/base.css"'), true);
  });

  return { passed, failed };
}

const isMain = Boolean(process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase());
if (isMain) {
  runDashboardCardsTests()
    .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
    .catch((err) => { console.error("[FATAL] Dashboard cards test runner failed:", err); process.exit(1); });
}
