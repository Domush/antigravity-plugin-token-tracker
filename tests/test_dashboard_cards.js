/**
 * Antigravity Token Tracker — Adversarial Dashboard Cards DOM Contract Suite.
 * Validates sidecars/dashboard/cards.js DOM structure:
 * - <button class="card-header-btn"> wrapping head + meta rows, tooltip, click/disabled
 * - Main card permanent .main-body.has-stats/.agent-stats vs detailed-only .card-footer-tools
 * - Subagent card detailed-only .sub-body.has-stats/.agent-stats/.card-footer-tools
 * - .step-badge rendering and multiline step checklist tooltips
 * - Running spinner .status-spin negative animationDelay, 3 metric bars, zero rings, .is-current
 */

import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

function createCardsHarness(options = {}) {
  const { withToggleFn = true } = options;
  class MockElement {
    constructor(tagName, namespaceURI = null) {
      this.tagName = String(tagName).toLowerCase();
      this.namespaceURI = namespaceURI;
      this.className = "";
      this._textContent = "";
      this.title = "";
      this.type = "";
      this.disabled = false;
      this.style = {
        _props: new Map(),
        setProperty(k, v) {
          const str = String(v);
          this._props.set(k, str);
          this[k] = str;
        },
        getPropertyValue(k) {
          return this._props.has(k) ? this._props.get(k) : (typeof this[k] === "string" ? this[k] : "");
        }
      };
      this.attributes = new Map();
      this.children = [];
      this.listeners = new Map();
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join("");
    }
    set textContent(value) {
      this._textContent = String(value ?? "");
      this.children = [];
    }
    setAttribute(key, value) {
      const strVal = String(value);
      this.attributes.set(key, strVal);
      if (key === "class") this.className = strVal;
    }
    getAttribute(key) { return this.attributes.has(key) ? this.attributes.get(key) : null; }
    appendChild(child) { this.children.push(child); return child; }
    append(...nodes) {
      for (const node of nodes) this.appendChild(typeof node === "string" ? { nodeType: 3, textContent: node } : node);
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    click() {
      if (this.disabled) return;
      for (const fn of this.listeners.get("click") || []) fn({ currentTarget: this });
    }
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
  const cardsSource = fs.readFileSync(path.resolve("sidecars/dashboard/cards.js"), "utf8");
  const context = vm.createContext({ window: windowObj, document: documentObj, URL, Date, Math, Number, String, Array, Object });
  vm.runInContext(cardsSource, context);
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

/**
 * Runs the dashboard cards DOM contract test suite.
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
  const getStatNums = (root) => findElements(root, (n) => n.tagName === "strong" && hasClass(n, "stat-num")).map((n) => n.textContent);
  const assertIncludesAll = (actual, expected, ctx) => {
    for (const item of expected) assert.strictEqual(actual.includes(item), true, `${ctx} missing strong.stat-num "${item}"`);
  };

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
  const subNode = {
    ...mainNode,
    conversationId: "sub-conv-456",
    shortId: "sub-conv",
    subagentName: "team-test",
    subagentType: "tester",
    isCurrent: true
  };

  test("cards.js: wraps top two rows in button.card-header-btn with switch tooltip, click toggle, and disabled fallback", () => {
    const { cards, toggledIds } = createCardsHarness();
    const cases = [
      ["main", cards.buildMainCard(mainNode, "detailed"), "card-head", "main-meta-row", "switch to Main Session", "main-conv-123"],
      ["sub", cards.buildSubagentCard(subNode, "detailed"), "sub-head", "sub-meta-row", "switch to team-test", "sub-conv-456"]
    ];
    for (const [label, el, headCls, metaCls, expectedTitle] of cases) {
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
      headerBtn.click();
    }
    assert.deepStrictEqual(toggledIds, ["main-conv-123", "sub-conv-456"]);

    for (const badId of ["", "   ", "--", null]) {
      const disabledMain = cards.buildMainCard({ ...mainNode, conversationId: badId }, "simple");
      const disabledSub = cards.buildSubagentCard({ ...subNode, conversationId: badId }, "simple");
      for (const btn of [
        findElements(disabledMain, (n) => n.tagName === "button" && hasClass(n, "card-header-btn"))[0],
        findElements(disabledSub, (n) => n.tagName === "button" && hasClass(n, "card-header-btn"))[0]
      ]) {
        assert.strictEqual(btn.disabled, true);
        assert.strictEqual(btn.title, "No conversation available");
        btn.click();
      }
    }
    assert.deepStrictEqual(toggledIds, ["main-conv-123", "sub-conv-456"]);
  });

  test("cards.js: main card keeps .main-body.has-stats & .agent-stats in both modes, hides .card-footer-tools in simple mode", () => {
    const { cards } = createCardsHarness();

    const detailed = cards.buildMainCard(mainNode, "detailed");
    assert.strictEqual(findElements(detailed, (n) => hasClass(n, "main-body") && hasClass(n, "has-stats")).length, 1);
    const detailedStats = findElements(detailed, (n) => hasClass(n, "agent-stats"));
    assert.strictEqual(detailedStats.length, 1);
    const detailedStatsText = collectText(detailedStats[0]);
    for (const expected of ["Activity", "Turns: 4 · Tools: 9", "Files", "3 read · 1 created · 2 edited", "Skills (2)", "agent-team", "context-mode"]) {
      assert.strictEqual(detailedStatsText.includes(expected), true, `main-detailed missing: ${expected}`);
    }
    assertIncludesAll(getStatNums(detailedStats[0]), ["4", "9", "3", "1", "2"], "main-detailed stats");
    const detailedFooter = findElements(detailed, (n) => hasClass(n, "card-footer-tools"));
    assert.strictEqual(detailedFooter.length, 1);
    assert.strictEqual(collectText(detailedFooter[0]).includes("Top Tools"), true);
    assert.strictEqual(collectText(detailedFooter[0]).includes("read_file (4)"), true);
    assertIncludesAll(getStatNums(detailedFooter[0]), ["4", "3", "2"], "main-detailed footer");

    const simple = cards.buildMainCard(mainNode, "simple");
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "main-body") && hasClass(n, "has-stats")).length, 1);
    const simpleStats = findElements(simple, (n) => hasClass(n, "agent-stats"));
    assert.strictEqual(simpleStats.length, 1);
    assert.strictEqual(collectText(simpleStats[0]).includes("Activity"), true);
    assert.strictEqual(collectText(simpleStats[0]).includes("Files"), true);
    assert.strictEqual(collectText(simpleStats[0]).includes("Skills (2)"), true);
    assertIncludesAll(getStatNums(simpleStats[0]), ["4", "9", "3", "1", "2"], "main-simple stats");
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "card-footer-tools")).length, 0);

    const badStatsCard = cards.buildMainCard({
      ...mainNode,
      activityStats: { turnsCount: -5, toolCallsCount: "bad", filesReadCount: null, filesCreatedCount: -1, filesEditedCount: NaN, topTools: [{ name: "read_file", count: -2 }] }
    }, "detailed");
    assert.strictEqual(getStatNums(findElements(badStatsCard, (n) => hasClass(n, "agent-stats"))[0]).filter((v) => v === "0").length >= 5, true);
    assert.strictEqual(getStatNums(findElements(badStatsCard, (n) => hasClass(n, "card-footer-tools"))[0]).includes("0"), true);
  });

  test("cards.js: subagent card renders stats + footer in detailed mode and hides both in simple mode", () => {
    const { cards } = createCardsHarness();

    const detailed = cards.buildSubagentCard(subNode, "detailed");
    assert.strictEqual(findElements(detailed, (n) => hasClass(n, "sub-body") && hasClass(n, "has-stats")).length, 1);
    const subStats = findElements(detailed, (n) => hasClass(n, "agent-stats"));
    assert.strictEqual(subStats.length, 1);
    assertIncludesAll(getStatNums(subStats[0]), ["4", "9", "3", "1", "2"], "sub-detailed stats");
    const subFooter = findElements(detailed, (n) => hasClass(n, "card-footer-tools") && hasClass(n, "card-footer-tools-sub"));
    assert.strictEqual(subFooter.length, 1);
    assert.strictEqual(collectText(subFooter[0]).includes("edit_file (3)"), true);
    assertIncludesAll(getStatNums(subFooter[0]), ["4", "3", "2"], "sub-detailed footer");

    const simple = cards.buildSubagentCard(subNode, "simple");
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "sub-body")).length, 1);
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "has-stats")).length, 0);
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "agent-stats")).length, 0);
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "card-footer-tools")).length, 0);
    assert.strictEqual(findElements(simple, (n) => hasClass(n, "metric-bar")).length, 3);
  });

  test("cards.js: renders .step-badge with multiline checklist tooltip when activeTask present, omits when null", () => {
    const { cards } = createCardsHarness();
    const expectedTooltip = "✓ Inspect tree\n▶ Fix waiting bug\n○ Write tests";

    for (const [el, headCls] of [
      [cards.buildMainCard(mainNode, "simple"), "card-head"],
      [cards.buildSubagentCard(subNode, "simple"), "sub-head"]
    ]) {
      const head = findElements(el, (n) => hasClass(n, headCls))[0];
      const badges = findElements(head, (n) => hasClass(n, "step-badge"));
      assert.strictEqual(badges.length, 1);
      assert.strictEqual(badges[0].textContent, "2/3: Fix waiting bug");
      assert.strictEqual(badges[0].title, expectedTooltip);
    }

    const mixedTaskNode = {
      ...mainNode,
      activityStats: {
        ...baseStats,
        activeTask: {
          currentIndex: 3,
          totalCount: 4,
          currentTitle: "Retry check",
          steps: [
            { status: "failed", title: "First fail" },
            { status: "skipped", title: "Skipped item" },
            { status: "in_progress", title: "Retry check" },
            { status: "pending", title: "Final verify" }
          ]
        }
      }
    };
    const mixedBadge = findElements(cards.buildMainCard(mixedTaskNode, "detailed"), (n) => hasClass(n, "step-badge"))[0];
    assert.strictEqual(mixedBadge.title, "✕ First fail\n– Skipped item\n▶ Retry check\n○ Final verify");

    const nullTaskMain = cards.buildMainCard({ ...mainNode, activityStats: { ...baseStats, activeTask: null } }, "detailed");
    const nullTaskSub = cards.buildSubagentCard({ ...subNode, activityStats: { ...baseStats, activeTask: null } }, "detailed");
    assert.strictEqual(findElements(nullTaskMain, (n) => hasClass(n, "step-badge")).length, 0);
    assert.strictEqual(findElements(nullTaskSub, (n) => hasClass(n, "step-badge")).length, 0);
  });

  test("cards.js: running .status-spin negative animationDelay, zero rings, 3 metric bars, zero 'Current' badge, .is-current", () => {
    const { cards, windowObj } = createCardsHarness({ withToggleFn: false });

    for (const [label, el] of [
      ["main", cards.buildMainCard(mainNode, "detailed")],
      ["sub", cards.buildSubagentCard(subNode, "detailed")]
    ]) {
      assert.strictEqual(hasClass(el, "is-current"), true, `${label} missing .is-current`);
      assert.strictEqual(collectText(el).includes("Current"), false, `${label} must not render 'Current'`);
      assert.strictEqual(findElements(el, (n) => hasClass(n, "mini-ring") || hasClass(n, "rings-trio") || hasClass(n, "sub-rings-row")).length, 0);

      const bars = findElements(el, (n) => hasClass(n, "metric-bar"));
      const fills = findElements(el, (n) => hasClass(n, "metric-fill"));
      assert.strictEqual(bars.length, 3);
      assert.strictEqual(fills.length, 3);
      assert.deepStrictEqual(bars.map((b) => b.getAttribute("aria-label")), ["Context", "Cache", "Compaction"]);
      assert.deepStrictEqual(fills.map((f) => f.style.width), ["23.8%", "60%", "29.8%"]);

      const spinSvg = findElements(el, (n) => n.tagName === "svg" && hasClass(n, "status-spin"))[0];
      assert.strictEqual(Boolean(spinSvg), true, `${label} missing .status-spin svg`);
      assert.match(String(spinSvg.style.animationDelay), /^-\d+ms$/);
      const delayMs = Number(String(spinSvg.style.animationDelay).replace("ms", ""));
      assert.strictEqual(delayMs <= 0 && delayMs > -900, true);
    }

    const inactiveMain = cards.buildMainCard({ ...mainNode, isCurrent: false, isActive: false, runState: "idle", lastActivityAt: new Date(Date.now() - 180_000).toISOString() }, "simple");
    const inactiveSub = cards.buildSubagentCard({ ...subNode, isCurrent: false, isActive: false, runState: "waiting" }, "simple");
    assert.strictEqual(hasClass(inactiveMain, "is-current"), false);
    assert.strictEqual(hasClass(inactiveMain, "state-idle"), true);
    assert.strictEqual(hasClass(inactiveSub, "is-current"), false);
    assert.strictEqual(hasClass(inactiveSub, "state-waiting"), true);
    assert.strictEqual(hasClass(cards.buildSubagentCard({ ...subNode, runState: "error" }, "simple"), "state-error"), true);
    assert.strictEqual(findElements(inactiveMain, (n) => hasClass(n, "status-idle")).length, 1);
    assert.strictEqual(findElements(inactiveSub, (n) => hasClass(n, "status-waiting"))[0].title, "Waiting for response");
    assert.strictEqual(cards.buildStatusIndicator({ runState: "error" }).title, "Ended with error");

    assert.strictEqual(cards.clampPercent(-10), 0);
    assert.strictEqual(cards.clampPercent(150), 100);
    assert.strictEqual(cards.clampPercent("bad"), 0);
    assert.strictEqual(cards.formatPercent(42.34), "42.3%");
    assert.strictEqual(cards.formatIdleElapsed("invalid-date"), "");
    cards.onSelectConversation("");
    assert.strictEqual(windowObj.location.href, "http://127.0.0.1:8979/");
    cards.onSelectConversation("conv-fallback-99");
    assert.strictEqual(windowObj.location.href, "http://127.0.0.1:8979/?conversationId=conv-fallback-99");
  });

  test("cards.js: deterministic badge-tinted class and --badge-accent on role badges, skills, and top tools", () => {
    const { cards } = createCardsHarness();
    const getAccent = (el) => el.style.getPropertyValue("--badge-accent") || el.style["--badge-accent"] || "";
    const assertTinted = (el, label) => {
      assert.strictEqual(hasClass(el, "badge-tinted"), true, `${label} missing .badge-tinted`);
      const accent = getAccent(el);
      assert.strictEqual(typeof accent === "string" && accent.trim().length > 0, true, `${label} missing --badge-accent`);
      return accent;
    };

    const cardA = cards.buildMainCard(mainNode, "detailed");
    const mainRole = findElements(cardA, (n) => hasClass(n, "main-role"))[0];
    assertTinted(mainRole, "main-role");

    const mainSkillChips = findElements(findElements(cardA, (n) => hasClass(n, "agent-stats"))[0], (n) => hasClass(n, "stat-chip"));
    const agentTeamA = mainSkillChips.find((c) => c.textContent === "agent-team");
    const contextModeA = mainSkillChips.find((c) => c.textContent === "context-mode");
    const agentTeamAccentA = assertTinted(agentTeamA, "skill agent-team (cardA)");
    const contextModeAccentA = assertTinted(contextModeA, "skill context-mode (cardA)");
    assert.notStrictEqual(agentTeamAccentA, contextModeAccentA);

    const cardATools = findElements(findElements(cardA, (n) => hasClass(n, "card-footer-tools"))[0], (n) => hasClass(n, "stat-chip"));
    const read4 = cardATools.find((c) => c.textContent === "read_file (4)");
    const runCmd2 = cardATools.find((c) => c.textContent === "run_command (2)");
    const read4Accent = assertTinted(read4, "tool read_file (4)");
    const runCmdAccent = assertTinted(runCmd2, "tool run_command (2)");
    assert.notStrictEqual(read4Accent, runCmdAccent);

    const cardB = cards.buildMainCard({
      ...mainNode,
      conversationId: "main-conv-999",
      activityStats: { ...baseStats, topTools: [{ name: "read_file", count: 72 }, { name: "run_command", count: 1 }] }
    }, "detailed");
    const cardBTools = findElements(findElements(cardB, (n) => hasClass(n, "card-footer-tools"))[0], (n) => hasClass(n, "stat-chip"));
    const read72Accent = assertTinted(cardBTools.find((c) => c.textContent === "read_file (72)"), "tool read_file (72)");
    assert.strictEqual(read4Accent, read72Accent);

    const coder1 = cards.buildSubagentCard({ ...subNode, conversationId: "sub-1", subagentName: "worker-1", subagentType: "team-coder" }, "detailed");
    const coder2 = cards.buildSubagentCard({ ...subNode, conversationId: "sub-2", subagentName: "worker-2", subagentType: "team-coder" }, "detailed");
    const auditor = cards.buildSubagentCard({ ...subNode, conversationId: "sub-3", subagentName: "worker-3", subagentType: "team-auditor" }, "detailed");

    const coderAccent1 = assertTinted(findElements(coder1, (n) => hasClass(n, "sub-role"))[0], "sub-role team-coder 1");
    const coderAccent2 = assertTinted(findElements(coder2, (n) => hasClass(n, "sub-role"))[0], "sub-role team-coder 2");
    const auditorAccent = assertTinted(findElements(auditor, (n) => hasClass(n, "sub-role"))[0], "sub-role team-auditor");
    assert.strictEqual(coderAccent1, coderAccent2);
    assert.notStrictEqual(coderAccent1, auditorAccent);

    const coderSkills = findElements(findElements(coder1, (n) => hasClass(n, "agent-stats"))[0], (n) => hasClass(n, "stat-chip"));
    const agentTeamAccentSub = assertTinted(coderSkills.find((c) => c.textContent === "agent-team"), "skill agent-team (sub)");
    assert.strictEqual(agentTeamAccentA, agentTeamAccentSub);
  });

  test("styles.css: status-colored card borders and subtle selected highlight", () => {
    const cssPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "sidecars", "dashboard", "styles.css");
    const css = fs.readFileSync(cssPath, "utf8");
    assert.strictEqual(/\.main-card\.state-running,\s*\.sub-card\.state-running\s*\{\s*--card-accent:\s*var\(--tt-primary\);/m.test(css), true);
    assert.strictEqual(/\.main-card\.state-waiting,\s*\.sub-card\.state-waiting\s*\{\s*--card-accent:\s*var\(--tt-warning\);/m.test(css), true);
    assert.strictEqual(/\.main-card\.state-error,\s*\.sub-card\.state-error\s*\{\s*--card-accent:\s*var\(--tt-danger\);/m.test(css), true);
    assert.strictEqual(/\.main-card\.is-current,\s*\.sub-card\.is-current\s*\{[^}]*background:\s*color-mix\(/m.test(css), true);
  });

  return { passed, failed };
}

const isMain = Boolean(process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase());
if (isMain) {
  runDashboardCardsTests()
    .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
    .catch((err) => { console.error("[FATAL] Dashboard cards test runner failed:", err); process.exit(1); });
}
