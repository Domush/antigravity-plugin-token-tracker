/**
 * Antigravity Token Tracker — Run-Time Tracking & Darker Waiting Border Test Suite.
 * Validates:
 * - extractActiveRunStartAt step-boundary logic (idle turn gaps vs SYSTEM_MESSAGE timer/subagent wakeups vs mid-run user input)
 * - RunTimerTracker state transitions (running <-> waiting preserved, idle/error/question reset, stale pre-idle ignored, pruning)
 * - buildTelemetryPayload integration attaching runningSinceAt to tree nodes and top-level payload
 * - cards.js formatRunElapsed actual seconds under 60s vs formatIdleElapsed `<1m`
 * - cards.js buildStatusIndicator `.status-run-time` rendering for running and waiting
 * - base.css & styles.css darker brown waiting border and .status-run-time styles
 */

import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  extractActiveRunStartAt,
  RunTimerTracker,
  parseValidTimestampMs,
  isActiveRunState
} from "../lib/run-timer.js";
import { extractCascadeStepTelemetry } from "../lib/ls-cascade.js";
import { ConversationTracker } from "../lib/conversation-tracker.js";
import { buildTelemetryPayload } from "../sidecars/dashboard/telemetry-payload.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DASHBOARD_DIR = path.join(REPO_ROOT, "sidecars", "dashboard");

function createSimpleDb(convDir, convId, mtimeMs) {
  const dbPath = path.join(convDir, `${convId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_id TEXT, metadata BLOB, step_payload BLOB, render_info BLOB, task_details BLOB, status INTEGER);
    `);
    db.prepare("INSERT INTO gen_metadata (idx, data) VALUES (1, ?)").run(Buffer.alloc(2048, 0x61));
  } finally {
    db.close();
  }
  const ts = new Date(mtimeMs);
  fs.utimesSync(dbPath, ts, ts);
}

function createCardsHarness(nowMs) {
  class MockElement {
    constructor(tagName, namespaceURI = null) {
      this.tagName = String(tagName).toLowerCase();
      this.namespaceURI = namespaceURI;
      this.className = "";
      this._textContent = "";
      this.title = "";
      this.attributes = new Map();
      this.children = [];
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ""; }
      };
    }
    get textContent() { return this.children.length === 0 ? this._textContent : this._textContent + this.children.map((c) => c.textContent).join(""); }
    set textContent(value) { this._textContent = String(value ?? ""); this.children = []; }
    setAttribute(key, value) { const s = String(value); this.attributes.set(key, s); if (key === "class") this.className = s; }
    getAttribute(key) { return this.attributes.has(key) ? this.attributes.get(key) : null; }
    appendChild(child) { this.children.push(child); return child; }
    append(...nodes) { for (const n of nodes) this.appendChild(typeof n === "string" ? { nodeType: 3, textContent: n } : n); }
  }

  class FixedDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() { return nowMs; }
  }

  const windowObj = { location: { href: "http://127.0.0.1:8979/" }, sidecar: {} };
  const documentObj = {
    createElement: (tag) => new MockElement(tag),
    createElementNS: (ns, tag) => new MockElement(tag, ns)
  };
  const source = fs.readFileSync(path.join(DASHBOARD_DIR, "cards.js"), "utf8");
  vm.runInContext(source, vm.createContext({
    window: windowObj, document: documentObj, URL, Date: FixedDate, Math, Number, String, Array, Object
  }));
  return windowObj.TokenTrackerCards;
}

/**
 * Runs the run-time tracking & waiting border test suite.
 * @returns {Promise<{ passed: number, failed: number }>}
 */
export async function runRunTimerTests() {
  console.log("--- Running test_run_timer.js ---");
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

  test("run-timer: parses valid timestamps and recognizes active run states", () => {
    const iso = "2026-12-26T10:00:00.000Z";
    assert.strictEqual(parseValidTimestampMs(iso), Date.parse(iso));
    assert.strictEqual(parseValidTimestampMs(new Date(iso)), Date.parse(iso));
    assert.strictEqual(parseValidTimestampMs(Date.parse(iso)), Date.parse(iso));
    for (const bad of [null, undefined, "", "   ", "not-a-date", 0, -5, NaN, Infinity]) {
      assert.strictEqual(parseValidTimestampMs(bad), null);
    }
    assert.strictEqual(isActiveRunState("running"), true);
    assert.strictEqual(isActiveRunState("waiting"), true);
    assert.strictEqual(isActiveRunState("idle"), false);
    assert.strictEqual(isActiveRunState("question"), false);
    assert.strictEqual(isActiveRunState("error"), false);
  });

  test("extractActiveRunStartAt: keeps start across SYSTEM_MESSAGE wakeups and mid-run USER_INPUT", () => {
    const payload = {
      steps: [
        { type: "CORTEX_STEP_TYPE_USER_INPUT", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e1", startedAt: "2026-12-26T09:00:00.000Z" } },
        { type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e1", startedAt: "2026-12-26T09:00:10.000Z", completedAt: "2026-12-26T09:00:12.000Z" } },
        // New turn after idle boundary
        { type: "CORTEX_STEP_TYPE_USER_INPUT", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e2", startedAt: "2026-12-26T09:10:00.000Z" } },
        { type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e2", startedAt: "2026-12-26T09:10:05.000Z", completedAt: "2026-12-26T09:10:06.000Z" } },
        // Timer / subagent wakeup should NOT reset run time
        { type: "CORTEX_STEP_TYPE_SYSTEM_MESSAGE", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e3", startedAt: "2026-12-26T09:15:00.000Z" } },
        { type: "CORTEX_STEP_TYPE_GENERIC", status: "CORTEX_STEP_STATUS_RUNNING", metadata: { executionId: "e3", startedAt: "2026-12-26T09:15:02.000Z" } },
        // Mid-run user steer (no completed planner/question boundary) should NOT reset run time
        { type: "CORTEX_STEP_TYPE_USER_INPUT", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e4", startedAt: "2026-12-26T09:15:05.000Z" } },
        { type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", status: "CORTEX_STEP_STATUS_GENERATING", metadata: { executionId: "e4", createdAt: "2026-12-26T09:15:06.000Z" } }
      ]
    };
    assert.strictEqual(extractActiveRunStartAt(payload), "2026-12-26T09:10:00.000Z");
    assert.strictEqual(extractCascadeStepTelemetry(payload).activeRunStartAt, "2026-12-26T09:10:00.000Z");
  });

  test("extractActiveRunStartAt: resets after ASK_QUESTION boundary and handles single-run/empty payloads", () => {
    const afterQuestion = {
      steps: [
        { type: "CORTEX_STEP_TYPE_USER_INPUT", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e1", startedAt: "2026-12-26T08:00:00.000Z" } },
        { type: "CORTEX_STEP_TYPE_ASK_QUESTION", status: "CORTEX_STEP_STATUS_CANCELED", metadata: { executionId: "e1", toolCall: { name: "ask_question" }, startedAt: "2026-12-26T08:01:00.000Z", completedAt: "2026-12-26T08:05:00.000Z" } },
        { type: "CORTEX_STEP_TYPE_USER_INPUT", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "e2", startedAt: "2026-12-26T08:06:00.000Z" } }
      ]
    };
    assert.strictEqual(extractActiveRunStartAt(afterQuestion), "2026-12-26T08:06:00.000Z");

    const singleSubagent = {
      steps: [
        { type: "CORTEX_STEP_TYPE_SYSTEM_MESSAGE", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "s1", startedAt: "2026-12-26T08:20:00.000Z" } },
        { type: "CORTEX_STEP_TYPE_SYSTEM_MESSAGE", status: "CORTEX_STEP_STATUS_DONE", metadata: { executionId: "s2", startedAt: "2026-12-26T08:25:00.000Z" } }
      ]
    };
    assert.strictEqual(extractActiveRunStartAt(singleSubagent), "2026-12-26T08:20:00.000Z");
    assert.strictEqual(extractActiveRunStartAt({ steps: [] }), null);
    assert.strictEqual(extractActiveRunStartAt(null), null);
  });

  test("RunTimerTracker: preserves across running<->waiting, clears on idle/question/error, rejects bad inputs", () => {
    assert.throws(() => new RunTimerTracker({ maxEntries: 0 }), RangeError);
    const rt = new RunTimerTracker({ maxEntries: 2 });
    assert.throws(() => rt.resolveRunningSinceAt("a", "running", { nowMs: -1 }), RangeError);

    const t0 = Date.parse("2026-12-26T10:00:00.000Z");
    const stepStart = "2026-12-26T09:59:45.000Z";
    assert.strictEqual(rt.resolveRunningSinceAt("c1", "running", { stepRunStartAt: stepStart, nowMs: t0 }), stepStart);
    // Transitioning to waiting preserves start time even if stepRunStartAt advances
    assert.strictEqual(rt.resolveRunningSinceAt("c1", "waiting", { stepRunStartAt: "2026-12-26T10:00:10.000Z", nowMs: t0 + 30_000 }), stepStart);
    // Back to running preserves original start time
    assert.strictEqual(rt.resolveRunningSinceAt("c1", "running", { stepRunStartAt: "2026-12-26T10:01:00.000Z", nowMs: t0 + 60_000 }), stepStart);

    // Idle clears and ignores stale pre-idle step timestamp when resuming
    assert.strictEqual(rt.resolveRunningSinceAt("c1", "idle", { lastActivityAt: "2026-12-26T10:02:00.000Z", nowMs: t0 + 120_000 }), null);
    const resumed = rt.resolveRunningSinceAt("c1", "running", { stepRunStartAt: stepStart, nowMs: t0 + 150_000 });
    assert.strictEqual(resumed, new Date(t0 + 150_000).toISOString());

    // Question & error clear
    assert.strictEqual(rt.resolveRunningSinceAt("c1", "question", { nowMs: t0 + 160_000 }), null);
    assert.strictEqual(rt.resolveRunningSinceAt("c1", "error", { nowMs: t0 + 170_000 }), null);

    // Pruning respects maxEntries
    rt.resolveRunningSinceAt("c2", "idle", { nowMs: t0 + 180_000 });
    rt.resolveRunningSinceAt("c3", "idle", { nowMs: t0 + 190_000 });
    assert.strictEqual(rt.entries.size, 2);
  });

  await testAsync("telemetry-payload: attaches runningSinceAt for running/waiting and preserves across polls", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-runtime-payload-"));
    try {
      const convDir = path.join(tmpDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      const t0 = Date.parse("2026-12-26T10:00:00.000Z");
      const startIso = "2026-12-26T09:59:30.000Z";
      createSimpleDb(convDir, "conv-run", t0);
      const tracker = new ConversationTracker({ conversationsDir: convDir });
      const rt = new RunTimerTracker();

      const makeQuota = (status, notFullyIdle, activeRunStartAt) => ({
        getQuotaSummary: async () => null,
        getCascadeStatuses: async () => new Map([["conv-run", {
          status,
          isIdle: status === "CASCADE_RUN_STATUS_IDLE" && !notFullyIdle,
          isQuestion: false,
          isWaiting: status === "CASCADE_RUN_STATUS_IDLE" && notFullyIdle,
          isRunning: status === "CASCADE_RUN_STATUS_RUNNING",
          notFullyIdle,
          lastModifiedTime: new Date(t0).toISOString()
        }]]),
        getCascadeStepTelemetry: async () => ({
          usage: { inputTokens: 10, cacheReadTokens: 0, cacheCreationTokens: 0, outputTokens: 5, totalPromptTokens: 10, model: "gemini-3.8-flash-high", isWaitingForUser: false, hasActiveTimer: notFullyIdle },
          activityStats: null,
          activeRunStartAt
        })
      });

      const poll1 = await buildTelemetryPayload({ tracker, quotaService: makeQuota("CASCADE_RUN_STATUS_RUNNING", false, startIso), preferredConvId: "conv-run", prefsPath: path.join(tmpDir, "prefs.json"), runTimerTracker: rt, nowMs: t0 });
      assert.strictEqual(poll1.runningSinceAt, startIso);
      assert.strictEqual(poll1.agentTree.roots[0].runningSinceAt, startIso);

      const poll2 = await buildTelemetryPayload({ tracker, quotaService: makeQuota("CASCADE_RUN_STATUS_IDLE", true, "2026-12-26T10:00:20.000Z"), preferredConvId: "conv-run", prefsPath: path.join(tmpDir, "prefs.json"), runTimerTracker: rt, nowMs: t0 + 30_000 });
      assert.strictEqual(poll2.runState, "waiting");
      assert.strictEqual(poll2.runningSinceAt, startIso);
      assert.strictEqual(poll2.agentTree.roots[0].runningSinceAt, startIso);

      const poll3 = await buildTelemetryPayload({ tracker, quotaService: makeQuota("CASCADE_RUN_STATUS_IDLE", false, startIso), preferredConvId: "conv-run", prefsPath: path.join(tmpDir, "prefs.json"), runTimerTracker: rt, nowMs: t0 + 60_000 });
      assert.strictEqual(poll3.runState, "idle");
      assert.strictEqual(poll3.runningSinceAt, null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("cards.js & CSS: actual seconds for run-time, `<1m` for idle-time, darker brown waiting border", () => {
    const NOW = Date.parse("2026-12-26T10:00:00.000Z");
    const cards = createCardsHarness(NOW);

    assert.strictEqual(cards.formatRunElapsed(new Date(NOW).toISOString()), "0s");
    assert.strictEqual(cards.formatRunElapsed(new Date(NOW - 42_000).toISOString()), "42s");
    assert.strictEqual(cards.formatRunElapsed(new Date(NOW - 59_000).toISOString()), "59s");
    assert.strictEqual(cards.formatRunElapsed(new Date(NOW - 60_000).toISOString()), "1m");
    assert.strictEqual(cards.formatRunElapsed(new Date(NOW - 3_600_000).toISOString()), "1h");
    assert.strictEqual(cards.formatRunElapsed(new Date(NOW - 86_400_000).toISOString()), "1d");
    assert.strictEqual(cards.formatRunElapsed("bad"), "");
    assert.strictEqual(cards.formatIdleElapsed(new Date(NOW - 42_000).toISOString()), "<1m");

    const runSince = new Date(NOW - 17_000).toISOString();
    const runInd = cards.buildStatusIndicator({ runState: "running", runningSinceAt: runSince });
    assert.strictEqual(runInd.title, "Processing (17s)");
    assert.strictEqual(runInd.getAttribute("data-title-base"), "Processing");
    assert.strictEqual(runInd.children[1].className, "status-run-time");
    assert.strictEqual(runInd.children[1].textContent, "17s");
    assert.strictEqual(runInd.children[1].getAttribute("data-running-since"), runSince);

    const waitInd = cards.buildStatusIndicator({ runState: "waiting", runningSinceAt: new Date(NOW - 125_000).toISOString() });
    assert.strictEqual(waitInd.title, "Waiting on timer or background task (2m)");
    assert.strictEqual(waitInd.children[1].textContent, "2m");

    const waitNoTs = cards.buildStatusIndicator({ runState: "waiting" });
    assert.strictEqual(waitNoTs.title, "Waiting on timer or background task");
    assert.strictEqual(waitNoTs.children.length, 1);

    const baseCss = fs.readFileSync(path.join(DASHBOARD_DIR, "base.css"), "utf8");
    const stylesCss = fs.readFileSync(path.join(DASHBOARD_DIR, "styles.css"), "utf8");
    assert.match(baseCss, /--tt-waiting:\s*#6b3a1f;/);
    assert.match(stylesCss, /\.status-idle-time,\s*\.status-run-time\s*\{/);
  });

  return { passed, failed };
}

const isMain = Boolean(process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase());
if (isMain) {
  runRunTimerTests()
    .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
    .catch((err) => { console.error("[FATAL] Run timer test runner failed:", err); process.exit(1); });
}
