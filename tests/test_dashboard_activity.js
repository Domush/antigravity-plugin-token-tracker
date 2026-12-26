/**
 * Antigravity Token Tracker — Adversarial Dashboard Activity & Sticky Preferences Suite.
 * Validates activity stats extraction (turns, tool calls, MCP unwrapping, skills, file dedupe,
 * activeTask steps), QuotaService step telemetry caching, sticky dashboard preferences, and
 * telemetry payload/server integration.
 */

import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { extractActivityStats, extractActiveTaskSteps, extractCascadeStepTelemetry } from "../lib/ls-cascade.js";
import { QuotaService } from "../lib/quota-service.js";
import { ConversationTracker } from "../lib/conversation-tracker.js";
import { applyActivityStatsToTreeNode } from "../lib/compaction.js";
import { resolveIdleWindowConfig } from "../lib/agent-history.js";
import {
  DEFAULT_DASHBOARD_PREFS,
  readDashboardPrefs,
  writeDashboardPrefs,
  validateDisplayMode,
  validateIdleWindow
} from "../lib/dashboard-prefs.js";
import { buildTelemetryPayload } from "../sidecars/dashboard/telemetry-payload.mjs";

function createTestDb(convDir, convId, mtimeMs) {
  const dbPath = path.join(convDir, `${convId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE steps (step_id TEXT PRIMARY KEY, metadata TEXT, step_payload TEXT, render_info TEXT, task_details TEXT);
    `);
    db.prepare("INSERT INTO gen_metadata (idx, data) VALUES (1, ?)").run(Buffer.alloc(2048, 0x61));
  } finally {
    db.close();
  }
  const ts = new Date(mtimeMs);
  fs.utimesSync(dbPath, ts, ts);
}

async function startStandaloneServer(tmpHome) {
  const env = { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome, ANTIGRAVITY_SIDECAR_WEB_PORT: "0" };
  delete env.ANTIGRAVITY_LS_ADDRESS;
  delete env.ANTIGRAVITY_CSRF_TOKEN;

  const child = spawn(process.execPath, [path.resolve("sidecars/dashboard/server.mjs")], {
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });

  const port = await new Promise((resolve, reject) => {
    let stdoutBuf = "", stderrBuf = "", settled = false;
    const finish = (cb, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout.off("data", onStdout);
      child.stderr.off("data", onStderr);
      child.off("error", onError);
      child.off("exit", onExit);
      cb(val);
    };
    const onStdout = (chunk) => {
      stdoutBuf += chunk.toString("utf8");
      const match = stdoutBuf.match(/listening at http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) finish(resolve, Number(match[1]));
    };
    const onStderr = (chunk) => { stderrBuf += chunk.toString("utf8"); };
    const onError = (err) => finish(reject, err);
    const onExit = (code, signal) => finish(reject, new Error(`Server exited early (code=${code}, signal=${signal}): ${stderrBuf}`));
    const timer = setTimeout(() => {
      finish((err) => {
        try { child.kill("SIGKILL"); } catch (killErr) { console.debug("kill error:", killErr.message); }
        reject(err);
      }, new Error(`Server bind timeout (5000ms). stderr=${stderrBuf}`));
    }, 5000);
    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.once("error", onError);
    child.once("exit", onExit);
  });

  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try { child.kill("SIGKILL"); } catch (killErr) { console.debug("kill error:", killErr.message); }
        resolve();
      }, 2000);
      child.once("exit", () => { clearTimeout(killTimer); resolve(); });
      try { child.kill(); } catch (killErr) { console.debug("kill error:", killErr.message); clearTimeout(killTimer); resolve(); }
    });
  }

  return { child, port, stop };
}

/**
 * Runs the dashboard activity stats and sticky prefs test suite.
 * @returns {Promise<{ passed: number, failed: number }>}
 */
export async function runDashboardActivityTests() {
  console.log("--- Running test_dashboard_activity.js ---");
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

  // 1. Activity Stats Extraction (lib/ls-cascade.js)
  test("ls-cascade: extractActivityStats & extractCascadeStepTelemetry handle null, empty, and malformed inputs", () => {
    const zeroStats = {
      skillsUsedCount: 0, skillsUsed: [], toolCallsCount: 0, turnsCount: 0,
      topTools: [], filesReadCount: 0, filesCreatedCount: 0, filesEditedCount: 0,
      activeTask: null
    };
    for (const bad of [null, undefined, {}, { steps: null }, { steps: [null, 42, "bad"] }, { response: { steps: [] } }]) {
      assert.deepStrictEqual(extractActivityStats(bad), zeroStats);
      assert.deepStrictEqual(extractCascadeStepTelemetry(bad), { usage: null, activityStats: zeroStats, activeRunStartAt: null });
    }
  });

  test("ls-cascade: counts turns, MCP-unwrapped tool calls, top 3 tie-breaking, skills, and deduped file actions", () => {
    const raw = {
      response: {
        steps: [
          { type: "CORTEX_STEP_TYPE_USER_INPUT" },
          { type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE" },
          { type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE" },
          { type: "CORTEX_STEP_TYPE_VIEW_FILE", viewFile: { absolutePathUri: "file:///C:/Users/dev/.agents/skills/Agent-Team/SKILL.md" } },
          { type: "CORTEX_STEP_TYPE_VIEW_FILE", metadata: { toolCall: { name: "read_file", argumentsJson: JSON.stringify({ Path: "c:\\Users\\dev\\.agents\\skills\\Agent-Team\\SKILL.md" }) } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "load_skill", argumentsJson: JSON.stringify({ skill: "context-mode" }) } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "use_skill", argumentsJson: JSON.stringify({ name: "find-skills" }) } } },
          { type: "CORTEX_STEP_TYPE_VIEW_FILE", status: "CORTEX_STEP_STATUS_ERROR", viewFile: { absolutePathUri: "file:///C:/skills/errored-skill/SKILL.md" } },
          { type: "CORTEX_STEP_TYPE_VIEW_FILE", status: "CORTEX_STEP_STATUS_CANCELED", viewFile: { absolutePathUri: "file:///C:/skills/canceled-skill/SKILL.md" } },
          { type: "CORTEX_STEP_TYPE_CODE_ACTION", metadata: { toolCall: { name: "edit_file", argumentsJson: JSON.stringify({ Path: "c:\\skills\\edited-only\\SKILL.md" }) } } },
          { type: "CORTEX_STEP_TYPE_VIEW_FILE", viewFile: { absolutePathUri: "file:///C:/Repo/src/My%20File.js" } },
          { type: "CORTEX_STEP_TYPE_VIEW_FILE", viewFile: { absolutePathUri: "c:\\Repo\\src\\My File.js" } },
          { type: "CORTEX_STEP_TYPE_CODE_ACTION", codeAction: { actionResult: { edit: { absoluteUri: "file:///C:/Repo/new.js", createFile: true } } } },
          { type: "CORTEX_STEP_TYPE_CODE_ACTION", metadata: { toolCall: { name: "write_file", argumentsJson: JSON.stringify({ Path: "c:\\Repo\\new.js", Overwrite: false }) } } },
          { type: "CORTEX_STEP_TYPE_CODE_ACTION", metadata: { toolCall: { name: "write_file", argumentsJson: JSON.stringify({ Path: "c:\\Repo\\existing.js", Overwrite: true }) } } },
          { type: "CORTEX_STEP_TYPE_CODE_ACTION", status: "CORTEX_STEP_STATUS_ERROR", codeAction: { actionSpec: { createFile: { path: { absoluteUri: "file:///C:/Repo/failed-create.js" } } } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "call_mcp_tool" } }, mcpTool: { toolCall: { name: "ctx_search" } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "call_mcp_tool" } }, mcpTool: { toolCall: { name: "ctx_search" } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "call_mcp_tool" } }, mcpTool: { toolCall: { name: "ctx_search" } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "beta_tool" } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "beta_tool" } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "alpha_tool" } } },
          { type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "alpha_tool" } } }
        ]
      }
    };

    const stats = extractActivityStats(raw);
    assert.strictEqual(stats.turnsCount, 2);
    assert.strictEqual(stats.toolCallsCount, 20);
    assert.deepStrictEqual(stats.skillsUsed, ["Agent-Team", "context-mode", "find-skills"]);
    assert.strictEqual(stats.skillsUsedCount, 3);
    assert.strictEqual(stats.filesReadCount, 2);
    assert.strictEqual(stats.filesCreatedCount, 1);
    assert.strictEqual(stats.filesEditedCount, 2);
    assert.deepStrictEqual(stats.topTools, [
      { name: "read_file", count: 6 },
      { name: "ctx_search", count: 3 },
      { name: "write_file", count: 3 }
    ]);
    assert.strictEqual(stats.activeTask, null);
  });

  test("ls-cascade: extractActiveTaskSteps extracts latest valid update_steps and returns null when finished or errored", () => {
    const mkUpdate = (steps, status = "CORTEX_STEP_STATUS_DONE") => ({
      type: "CORTEX_STEP_TYPE_MCP_TOOL",
      status,
      metadata: { toolCall: { name: "update_steps", argumentsJson: JSON.stringify({ steps }) } }
    });
    const activePayload = {
      response: {
        steps: [
          mkUpdate([{ status: "in_progress", title: "Old plan" }]),
          mkUpdate([
            { status: "done", title: "Inspect tree" },
            { status: "IN_PROGRESS", title: " Fix waiting bug " },
            { status: "pending", title: "Write tests" }
          ]),
          mkUpdate([{ status: "in_progress", title: "Errored update" }], "CORTEX_STEP_STATUS_ERROR"),
          mkUpdate([{ status: "pending", title: "Canceled update" }], "CORTEX_STEP_STATUS_CANCELED")
        ]
      }
    };
    assert.deepStrictEqual(extractActiveTaskSteps(activePayload), {
      currentIndex: 2,
      totalCount: 3,
      currentTitle: "Fix waiting bug",
      steps: [
        { status: "done", title: "Inspect tree" },
        { status: "in_progress", title: "Fix waiting bug" },
        { status: "pending", title: "Write tests" }
      ]
    });

    const pendingOnly = {
      steps: [mkUpdate([{ status: "done", title: "Step 1" }, { status: "pending", title: "Pending next" }])]
    };
    assert.deepStrictEqual(extractActiveTaskSteps(pendingOnly), {
      currentIndex: 2,
      totalCount: 2,
      currentTitle: "Pending next",
      steps: [
        { status: "done", title: "Step 1" },
        { status: "pending", title: "Pending next" }
      ]
    });

    for (const inactive of [
      null,
      {},
      { steps: [mkUpdate([{ status: "done", title: "D" }, { status: "skipped", title: "S" }, { status: "failed", title: "F" }])] },
      { steps: [mkUpdate([{ status: "in_progress", title: "Err" }], "CORTEX_STEP_STATUS_ERROR")] },
      { steps: [mkUpdate([{ status: "pending", title: "Can" }], "CORTEX_STEP_STATUS_CANCELED")] },
      { steps: [mkUpdate([])] },
      { steps: [{ type: "CORTEX_STEP_TYPE_MCP_TOOL", metadata: { toolCall: { name: "update_steps", argumentsJson: "{bad" } } }] }
    ]) {
      assert.strictEqual(extractActiveTaskSteps(inactive), null);
    }
  });

  // 2. QuotaService Step Telemetry Caching & Backward Compatibility
  await testAsync("quota-service: getCascadeStepTelemetry returns activityStats when usage is null, caches by stepCount, preserves getCascadeUsage", async () => {
    const qs = new QuotaService({ customPort: 50001, customCsrfToken: "tok-123" });
    let rpcCalls = 0;
    let payloadMode = "early-no-usage";

    qs.makeRpcCall = async () => {
      rpcCalls += 1;
      return payloadMode === "early-no-usage"
        ? { steps: [{ type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE" }, { type: "CORTEX_STEP_TYPE_VIEW_FILE", viewFile: { absolutePathUri: "file:///C:/a.js" } }] }
        : { steps: [{ type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", metadata: { modelUsage: { inputTokens: "1200", cacheReadTokens: "800", outputTokens: "50", model: "gemini-3.8-flash-high" } } }, { type: "CORTEX_STEP_TYPE_VIEW_FILE", viewFile: { absolutePathUri: "file:///C:/a.js" } }] };
    };

    assert.strictEqual(await qs.getCascadeStepTelemetry("../escape", 1), null);
    const first = await qs.getCascadeStepTelemetry("conv-step-cache", 2);
    assert.strictEqual(rpcCalls, 1);
    assert.strictEqual(first.usage, null);
    assert.strictEqual(first.activityStats.turnsCount, 1);
    assert.strictEqual(first.activityStats.toolCallsCount, 1);
    assert.strictEqual(first.activityStats.filesReadCount, 1);

    const cached = await qs.getCascadeStepTelemetry("conv-step-cache", 2);
    assert.strictEqual(rpcCalls, 1);
    assert.strictEqual(cached.usage, null);
    assert.strictEqual(await qs.getCascadeUsage("conv-step-cache", 2), null);
    assert.strictEqual(rpcCalls, 1);

    payloadMode = "with-usage";
    const usage = await qs.getCascadeUsage("conv-step-cache", 3);
    assert.strictEqual(rpcCalls, 2);
    assert.strictEqual(usage.totalPromptTokens, 2000);
    assert.strictEqual(usage.cacheReadTokens, 800);
    assert.strictEqual(usage.model, "gemini-3.8-flash-high");
  });

  // 3. Sticky Dashboard Preferences (lib/dashboard-prefs.js)
  test("dashboard-prefs: default fallback, corrupt recovery, round-trip persistence, validation, and atomic cleanup", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-prefs-test-"));
    try {
      const prefsPath = path.join(tmpDir, "nested", "dashboard_prefs.json");
      assert.deepStrictEqual(readDashboardPrefs(prefsPath), DEFAULT_DASHBOARD_PREFS);

      fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
      fs.writeFileSync(prefsPath, "{corrupt-json", "utf8");
      assert.deepStrictEqual(readDashboardPrefs(prefsPath), { displayMode: "detailed", idleWindow: "2m" });
      fs.writeFileSync(prefsPath, JSON.stringify({ displayMode: "rings", idleWindow: "99m" }), "utf8");
      assert.deepStrictEqual(readDashboardPrefs(prefsPath), { displayMode: "detailed", idleWindow: "2m" });
      fs.writeFileSync(prefsPath, JSON.stringify({ displayMode: "simple" }), "utf8");
      assert.deepStrictEqual(readDashboardPrefs(prefsPath), { displayMode: "simple", idleWindow: "2m" });

      assert.deepStrictEqual(writeDashboardPrefs({ displayMode: "simple" }, prefsPath), { displayMode: "simple", idleWindow: "2m" });
      assert.deepStrictEqual(writeDashboardPrefs({ idleWindow: "10m" }, prefsPath), { displayMode: "simple", idleWindow: "10m" });
      assert.deepStrictEqual(readDashboardPrefs(prefsPath), { displayMode: "simple", idleWindow: "10m" });
      assert.deepStrictEqual(writeDashboardPrefs({ displayMode: "detailed" }, prefsPath), { displayMode: "detailed", idleWindow: "10m" });
      assert.deepStrictEqual(writeDashboardPrefs({ idleWindow: "active" }, prefsPath), { displayMode: "detailed", idleWindow: "2m" });
      assert.deepStrictEqual(fs.readdirSync(path.dirname(prefsPath)).filter((f) => f.endsWith(".tmp")), []);

      for (const badType of [null, 123, {}, []]) {
        assert.throws(() => validateDisplayMode(badType), TypeError);
        assert.throws(() => writeDashboardPrefs({ displayMode: badType }, prefsPath), TypeError);
        assert.throws(() => validateIdleWindow(badType), TypeError);
        assert.throws(() => writeDashboardPrefs({ idleWindow: badType }, prefsPath), TypeError);
      }
      for (const badRange of ["rings", "", "   ", "compact"]) {
        assert.throws(() => validateDisplayMode(badRange), RangeError);
        assert.throws(() => writeDashboardPrefs({ displayMode: badRange }, prefsPath), RangeError);
      }
      for (const badWin of ["99m", "", "   ", "all"]) {
        assert.throws(() => validateIdleWindow(badWin), RangeError);
        assert.throws(() => writeDashboardPrefs({ idleWindow: badWin }, prefsPath), RangeError);
      }
      for (const badPrefs of [null, [], "simple", {}]) {
        assert.throws(() => writeDashboardPrefs(badPrefs, prefsPath), TypeError);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("agent-history: resolveIdleWindowConfig maps presets and rejects invalid types/values", () => {
    for (const raw of ["active", "ACTIVE", "2m", "", null, undefined]) {
      assert.deepStrictEqual(resolveIdleWindowConfig(raw), { key: "2m", idleGraceMs: 120_000, includeIdleMain: false, label: "Active Agents" });
    }
    for (const [key, ms] of [["5m", 300_000], ["10m", 600_000], ["20m", 1_200_000], ["30m", 1_800_000], ["1h", 3_600_000]]) {
      assert.deepStrictEqual(resolveIdleWindowConfig(key), { key, idleGraceMs: ms, includeIdleMain: true, label: key });
    }
    for (const badStr of ["99m", "all", "invalid"]) assert.throws(() => resolveIdleWindowConfig(badStr), RangeError);
    for (const badType of [123, true, {}, []]) assert.throws(() => resolveIdleWindowConfig(badType), TypeError);
  });

  // 4. Telemetry Payload & Standalone Server Integration
  await testAsync("telemetry-payload: populates preferences, top-level activityStats, and tree node activityStats", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-payload-stats-"));
    try {
      const convDir = path.join(tmpDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      const now = Date.now();
      createTestDb(convDir, "main-conv", now - 5_000);
      createTestDb(convDir, "sub-conv", now - 1_000);
      createTestDb(convDir, "idle-main-5m", now - 300_000);
      createTestDb(convDir, "idle-main-12m", now - 720_000);

      const prefsPath = path.join(tmpDir, "dashboard_prefs.json");
      writeDashboardPrefs({ displayMode: "simple" }, prefsPath);

      const tracker = new ConversationTracker({ conversationsDir: convDir });
      const mainStats = { skillsUsedCount: 1, skillsUsed: ["agent-team"], toolCallsCount: 6, turnsCount: 2, topTools: [{ name: "read_file", count: 4 }], filesReadCount: 3, filesCreatedCount: 0, filesEditedCount: 1, activeTask: null };
      const subStats = { skillsUsedCount: 0, skillsUsed: [], toolCallsCount: 4, turnsCount: 1, topTools: [{ name: "edit_file", count: 2 }], filesReadCount: 1, filesCreatedCount: 1, filesEditedCount: 2, activeTask: null };

      const mockQuota = {
        getQuotaSummary: async () => ({ gemini: { weekly: { remainingPercent: 90 } }, thirdParty: { weekly: { remainingPercent: 100 } } }),
        getCascadeStatuses: async () => new Map([
          ["main-conv", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, title: "Main", createdTime: "2026-12-05T10:02:00.000Z" }],
          ["sub-conv", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, rootConversationId: "main-conv", subagentRole: "team-coder" }],
          ["idle-main-5m", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, createdTime: "2026-12-05T10:01:00.000Z", lastModifiedTime: new Date(now - 300_000).toISOString() }],
          ["idle-main-12m", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, createdTime: "2026-12-05T10:00:00.000Z", lastModifiedTime: new Date(now - 720_000).toISOString() }]
        ]),
        getCascadeStepTelemetry: async (id) => ({ usage: null, activityStats: id === "sub-conv" ? subStats : mainStats })
      };

      const payload = await buildTelemetryPayload({ tracker, quotaService: mockQuota, preferredConvId: "main-conv", includeAgents: true, prefsPath });
      assert.strictEqual(payload.idleWindow, "2m");
      assert.deepStrictEqual(payload.preferences, { displayMode: "simple", idleWindow: "2m" });
      assert.deepStrictEqual(payload.activityStats, mainStats);
      assert.deepStrictEqual(payload.agentTree.roots.map((r) => r.conversationId), ["main-conv"]);
      assert.deepStrictEqual(payload.agentTree.roots[0].activityStats, mainStats);
      assert.deepStrictEqual(payload.agentTree.roots[0].children[0].activityStats, subStats);

      const payload10m = await buildTelemetryPayload({ tracker, quotaService: mockQuota, preferredConvId: "main-conv", includeAgents: true, prefsPath, idleWindow: "10m" });
      assert.strictEqual(payload10m.idleWindow, "10m");
      assert.deepStrictEqual(payload10m.agentTree.roots.map((r) => r.conversationId), ["main-conv", "idle-main-5m"]);

      writeDashboardPrefs({ idleWindow: "10m" }, prefsPath);
      const payloadFromPref = await buildTelemetryPayload({ tracker, quotaService: mockQuota, preferredConvId: "main-conv", includeAgents: true, prefsPath });
      assert.strictEqual(payloadFromPref.idleWindow, "10m");
      assert.deepStrictEqual(payloadFromPref.agentTree.roots.map((r) => r.conversationId), ["main-conv", "idle-main-5m"]);

      const sanitized = applyActivityStatsToTreeNode({}, {
        skillsUsed: [" s1 ", "", "s1", 42], toolCallsCount: -5, turnsCount: 3.9,
        topTools: [{ name: "a", count: 4 }, { name: "b", count: 3 }, { name: "c", count: 2 }, { name: "d", count: 1 }],
        activeTask: {
          currentIndex: 99,
          currentTitle: "  ",
          steps: [null, { status: "done", title: "  One " }, { status: "IN_PROGRESS", title: " Two " }, { title: "" }]
        }
      });
      assert.strictEqual(sanitized.activityStats.skillsUsedCount, 1);
      assert.deepStrictEqual(sanitized.activityStats.skillsUsed, ["s1"]);
      assert.strictEqual(sanitized.activityStats.toolCallsCount, 0);
      assert.strictEqual(sanitized.activityStats.turnsCount, 3);
      assert.strictEqual(sanitized.activityStats.topTools.length, 3);
      assert.deepStrictEqual(sanitized.activityStats.activeTask, {
        currentIndex: 2,
        totalCount: 2,
        currentTitle: "Two",
        steps: [{ status: "done", title: "One" }, { status: "in_progress", title: "Two" }]
      });

      const droppedTask = applyActivityStatsToTreeNode({}, {
        activeTask: { steps: [{ status: "done", title: "D" }, { status: "skipped", title: "S" }, { status: "failed", title: "F" }] }
      });
      assert.strictEqual(droppedTask.activityStats.activeTask, null);
      assert.strictEqual(applyActivityStatsToTreeNode({}, { activeTask: "bad" }).activityStats.activeTask, null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await testAsync("sidecar server: GET/POST /api/preferences validates 400 errors and persists across restarts in isolated HOME", async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "tt-sidecar-prefs-"));
    let srv = null;
    try {
      srv = await startStandaloneServer(tmpHome);
      const base = `http://127.0.0.1:${srv.port}`;

      const htmlRes = await fetch(`${base}/`);
      assert.strictEqual(htmlRes.status, 200);
      assert.strictEqual(htmlRes.headers.get("content-type")?.includes("text/html"), true);
      const htmlText = await htmlRes.text();
      const baseLinkIdx = htmlText.indexOf('<link rel="stylesheet" href="/base.css">');
      const stylesLinkIdx = htmlText.indexOf('<link rel="stylesheet" href="/styles.css">');
      assert.strictEqual(baseLinkIdx !== -1 && stylesLinkIdx !== -1 && baseLinkIdx < stylesLinkIdx, true);

      const baseCssRes = await fetch(`${base}/base.css`);
      assert.strictEqual(baseCssRes.status, 200);
      assert.strictEqual(baseCssRes.headers.get("content-type")?.includes("text/css"), true);
      const baseCssText = await baseCssRes.text();
      assert.strictEqual(baseCssText.includes("--tt-lbl-size: 10px;"), true);
      assert.strictEqual(baseCssText.includes("--tt-val-size: 10.5px;"), true);

      const getInitial = await fetch(`${base}/api/preferences`);
      assert.strictEqual(getInitial.status, 200);
      assert.deepStrictEqual(await getInitial.json(), { ok: true, displayMode: "detailed", idleWindow: "2m" });

      const postSimple = await fetch(`${base}/api/preferences`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayMode: "simple" })
      });
      assert.strictEqual(postSimple.status, 200);
      assert.deepStrictEqual(await postSimple.json(), { ok: true, displayMode: "simple", idleWindow: "2m" });

      const postWindow = await fetch(`${base}/api/preferences`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idleWindow: "5m" })
      });
      assert.strictEqual(postWindow.status, 200);
      assert.deepStrictEqual(await postWindow.json(), { ok: true, displayMode: "simple", idleWindow: "5m" });

      for (const badBody of ['{"displayMode":"rings"}', '{"displayMode":123}', '{"idleWindow":"99m"}', '{}', "{malformed-json"]) {
        const badRes = await fetch(`${base}/api/preferences`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: badBody
        });
        assert.strictEqual(badRes.status, 400);
        const badJson = await badRes.json();
        assert.strictEqual(badJson.ok, false);
        assert.strictEqual(typeof badJson.error, "string");
      }

      await srv.stop();
      srv = await startStandaloneServer(tmpHome);
      const getAfterRestart = await fetch(`http://127.0.0.1:${srv.port}/api/preferences`);
      assert.strictEqual(getAfterRestart.status, 200);
      assert.deepStrictEqual(await getAfterRestart.json(), { ok: true, displayMode: "simple", idleWindow: "5m" });

      const telemetryDefaultRes = await fetch(`http://127.0.0.1:${srv.port}/api/telemetry?includeAgents=0`);
      assert.strictEqual(telemetryDefaultRes.status, 200);
      const telemetryDefaultJson = await telemetryDefaultRes.json();
      assert.deepStrictEqual(telemetryDefaultJson.preferences, { displayMode: "simple", idleWindow: "5m" });
      assert.strictEqual(telemetryDefaultJson.idleWindow, "5m");

      const telemetryRes = await fetch(`http://127.0.0.1:${srv.port}/api/telemetry?includeAgents=0&idleWindow=10m`);
      assert.strictEqual(telemetryRes.status, 200);
      const telemetryJson = await telemetryRes.json();
      assert.deepStrictEqual(telemetryJson.preferences, { displayMode: "simple", idleWindow: "5m" });
      assert.strictEqual(telemetryJson.idleWindow, "10m");

      const badWindowRes = await fetch(`http://127.0.0.1:${srv.port}/api/telemetry?idleWindow=invalid`);
      assert.strictEqual(badWindowRes.status, 400);
      const badWindowJson = await badWindowRes.json();
      assert.strictEqual(badWindowJson.ok, false);
      assert.strictEqual(typeof badWindowJson.error, "string");
    } finally {
      if (srv) await srv.stop();
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  return { passed, failed };
}

const isMain = Boolean(process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase());
if (isMain) {
  runDashboardActivityTests()
    .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
    .catch((err) => { console.error("[FATAL] Dashboard activity test runner failed:", err); process.exit(1); });
}
