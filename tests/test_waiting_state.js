/**
 * Antigravity Token Tracker — Waiting & Timer State Detection Test Suite.
 * Validates waiting detection across GetAllCascadeTrajectories summary flags
 * (`notFullyIdle`, `backgroundTaskCount`, `hasRunningSubagents`), active `schedule`
 * timer steps in RPC payloads and SQLite databases, and telemetry payload resolution.
 */

import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  parseCascadeStatuses,
  extractStepExecutionState,
  extractLatestModelUsage
} from "../lib/ls-cascade.js";
import { probeWaitingStepState, hasWaitingTrailingStep } from "../lib/agent-history.js";
import { findActiveAgentTree } from "../lib/agent-tree.js";
import { ConversationTracker } from "../lib/conversation-tracker.js";
import { buildTelemetryPayload } from "../sidecars/dashboard/telemetry-payload.mjs";

function createTimerDb(convDir, convId, mtimeMs, steps = []) {
  const dbPath = path.join(convDir, `${convId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_id TEXT, metadata BLOB, step_payload BLOB, render_info BLOB, task_details BLOB, status INTEGER);
    `);
    db.prepare("INSERT INTO gen_metadata (idx, data) VALUES (1, ?)").run(Buffer.alloc(2048, 0x61));
    const insertStep = db.prepare("INSERT INTO steps (idx, metadata, task_details, status) VALUES (?, ?, ?, ?)");
    steps.forEach((step, idx) => {
      insertStep.run(
        idx + 1,
        step.metadata ? Buffer.from(step.metadata, "utf8") : null,
        step.taskDetails ? Buffer.from(step.taskDetails, "utf8") : null,
        step.status
      );
    });
  } finally {
    db.close();
  }
  const ts = new Date(mtimeMs);
  fs.utimesSync(dbPath, ts, ts);
  return dbPath;
}

/**
 * Runs the waiting & timer detection test suite.
 * @returns {Promise<{ passed: number, failed: number }>}
 */
export async function runWaitingStateTests() {
  console.log("--- Running test_waiting_state.js ---");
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

  test("ls-cascade: parseCascadeStatuses treats idle + notFullyIdle/backgroundTaskCount/hasRunningSubagents as waiting", () => {
    const parsed = parseCascadeStatuses({
      trajectorySummaries: {
        "timer-bg": { status: "CASCADE_RUN_STATUS_IDLE", notFullyIdle: true, backgroundTaskCount: 1 },
        "sub-wait": { status: "CASCADE_RUN_STATUS_IDLE", hasRunningSubagents: true },
        "active-not-idle": { status: "CASCADE_RUN_STATUS_IDLE", notFullyIdle: true },
        "still-running": { status: "CASCADE_RUN_STATUS_RUNNING", notFullyIdle: true, backgroundTaskCount: 1 },
        "truly-idle": { status: "CASCADE_RUN_STATUS_IDLE", notFullyIdle: false, backgroundTaskCount: 0, hasRunningSubagents: false }
      }
    });

    assert.strictEqual(parsed.get("timer-bg").isWaiting, true);
    assert.strictEqual(parsed.get("timer-bg").isIdle, false);
    assert.strictEqual(parsed.get("timer-bg").isRunning, false);
    assert.strictEqual(parsed.get("sub-wait").isWaiting, true);
    assert.strictEqual(parsed.get("active-not-idle").isWaiting, true);
    assert.strictEqual(parsed.get("still-running").isWaiting, false);
    assert.strictEqual(parsed.get("still-running").isRunning, true);
    assert.strictEqual(parsed.get("truly-idle").isWaiting, false);
    assert.strictEqual(parsed.get("truly-idle").isIdle, true);
  });

  test("ls-cascade: extractStepExecutionState and extractLatestModelUsage detect active schedule timers beyond 8 steps", () => {
    const filler = Array.from({ length: 10 }, (_, idx) => ({
      status: "CORTEX_STEP_STATUS_DONE",
      metadata: idx === 0 ? { modelUsage: { inputTokens: 100, outputTokens: 20, model: "gemini-helium-high" } } : {}
    }));
    const stepsWithTimer = [
      { status: "CORTEX_STEP_STATUS_RUNNING", metadata: { toolCall: { name: "schedule" } } },
      ...filler
    ];

    const state = extractStepExecutionState({ steps: stepsWithTimer });
    assert.deepStrictEqual(state, { isWaitingForUser: false, waitingToolName: "schedule", hasActiveTimer: true });

    const usage = extractLatestModelUsage({ steps: stepsWithTimer });
    assert.strictEqual(usage.hasActiveTimer, true);
    assert.strictEqual(usage.isWaitingForUser, false);
    assert.strictEqual(usage.waitingToolName, "schedule");
    assert.strictEqual(usage.inputTokens, 100);

    const timerOnlyUsage = extractLatestModelUsage({
      steps: [{ status: 2, metadata: { toolCall: { name: "schedule" } } }]
    });
    assert.strictEqual(timerOnlyUsage.hasActiveTimer, true);
    assert.strictEqual(timerOnlyUsage.waitingToolName, "schedule");

    const doneTimerState = extractStepExecutionState({
      steps: [{ status: "CORTEX_STEP_STATUS_DONE", metadata: { toolCall: { name: "schedule" } } }]
    });
    assert.deepStrictEqual(doneTimerState, { isWaitingForUser: false, waitingToolName: null, hasActiveTimer: false });

    const numericWaitState = extractStepExecutionState({
      steps: [{ status: 9, metadata: { toolCall: { name: "ask_question" } } }]
    });
    assert.deepStrictEqual(numericWaitState, { isWaitingForUser: true, waitingToolName: "ask_question", hasActiveTimer: false });

    const runningAskState = extractStepExecutionState({
      steps: [{ status: 2, metadata: { toolCall: { name: "ask_question" } } }]
    });
    assert.deepStrictEqual(runningAskState, { isWaitingForUser: true, waitingToolName: "ask_question", hasActiveTimer: false });

    const rpcWaitParsed = parseCascadeStatuses({
      trajectorySummaries: {
        "ask-wait": { status: "CASCADE_RUN_STATUS_WAITING" }
      }
    });
    assert.strictEqual(rpcWaitParsed.get("ask-wait").isQuestion, true);
    assert.strictEqual(rpcWaitParsed.get("ask-wait").isWaiting, false);
  });

  test("agent-history & agent-tree: SQLite probe detects active schedule timers and keeps running turns as running", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-timer-wait-"));
    try {
      const convDir = path.join(tmpDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      const NOW = Date.now();
      const OLD_3H = NOW - 3 * 3_600_000;

      const timerDbPath = createTimerDb(convDir, "timer-idle", OLD_3H, [
        { status: 2, metadata: 'schedule {"DurationSeconds":240,"Prompt":"Check"}', taskDetails: "4m timer" },
        { status: 3, metadata: null, taskDetails: null }
      ]);
      const askDbPath = createTimerDb(convDir, "ask-idle", OLD_3H, [
        { status: 2, metadata: 'ask_question {"questions":[]}', taskDetails: null }
      ]);
      createTimerDb(convDir, "timer-running", NOW - 5_000, [
        { status: 2, metadata: 'schedule {"CronExpression":"*/5 * * * *"}', taskDetails: "cron job" }
      ]);
      const falsePosDbPath = createTimerDb(convDir, "non-timer", OLD_3H, [
        { status: 2, metadata: 'run_command {"CommandLine":"echo schedule"}', taskDetails: "build log" },
        { status: 3, metadata: 'schedule {"DurationSeconds":60}', taskDetails: "finished timer" }
      ]);

      assert.deepStrictEqual(probeWaitingStepState(timerDbPath), { isWaitingForUser: false, hasActiveTimer: true });
      assert.deepStrictEqual(probeWaitingStepState(askDbPath), { isWaitingForUser: true, hasActiveTimer: false });
      assert.strictEqual(hasWaitingTrailingStep(timerDbPath), true);
      assert.deepStrictEqual(probeWaitingStepState(falsePosDbPath), { isWaitingForUser: false, hasActiveTimer: false });
      assert.strictEqual(hasWaitingTrailingStep(falsePosDbPath), false);

      const cascadeStatuses = parseCascadeStatuses({
        trajectorySummaries: {
          "timer-idle": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(OLD_3H).toISOString() },
          "ask-idle": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(OLD_3H).toISOString() },
          "timer-running": { status: "CASCADE_RUN_STATUS_RUNNING", lastModifiedTime: new Date(NOW - 5_000).toISOString() },
          "non-timer": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(OLD_3H).toISOString() }
        }
      });

      const tree = findActiveAgentTree({ conversationsDir: convDir, cascadeStatuses, includeIdleMain: false, nowMs: NOW });
      const states = new Map(tree.roots.map((r) => [r.conversationId, [r.runState, r.isActive]]));
      assert.deepStrictEqual(states.get("timer-idle"), ["waiting", true]);
      assert.deepStrictEqual(states.get("ask-idle"), ["question", true]);
      assert.deepStrictEqual(states.get("timer-running"), ["running", true]);
      assert.strictEqual(states.has("non-timer"), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await testAsync("telemetry-payload: preserves waiting state when timer or notFullyIdle is active", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-payload-wait-"));
    try {
      const convDir = path.join(tmpDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      const now = Date.now();
      createTimerDb(convDir, "rpc-timer", now - 5_000, [
        { status: 3, metadata: null, taskDetails: null }
      ]);
      createTimerDb(convDir, "bg-wait", now - 5_000, [
        { status: 3, metadata: null, taskDetails: null }
      ]);

      createTimerDb(convDir, "ask-user", now - 5_000, [
        { status: 3, metadata: null, taskDetails: null }
      ]);

      const tracker = new ConversationTracker({ conversationsDir: convDir });
      const prefsPath = path.join(tmpDir, "dashboard_prefs.json");
      const mockQuota = {
        getQuotaSummary: async () => ({ gemini: { weekly: { remainingPercent: 80 } }, thirdParty: { weekly: { remainingPercent: 100 } } }),
        getCascadeStatuses: async () => parseCascadeStatuses({
          trajectorySummaries: {
            "rpc-timer": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(now - 5_000).toISOString() },
            "bg-wait": { status: "CASCADE_RUN_STATUS_IDLE", notFullyIdle: true, backgroundTaskCount: 1, lastModifiedTime: new Date(now - 5_000).toISOString() },
            "ask-user": { status: "CASCADE_RUN_STATUS_IDLE", lastModifiedTime: new Date(now - 5_000).toISOString() }
          }
        }),
        getCascadeStepTelemetry: async (id) => ({
          usage: {
            inputTokens: 500, cacheReadTokens: 0, cacheCreationTokens: 0, outputTokens: 10, totalPromptTokens: 500,
            model: "gemini-helium-high",
            isWaitingForUser: id === "ask-user",
            waitingToolName: id === "ask-user" ? "ask_question" : id === "rpc-timer" ? "schedule" : null,
            hasActiveTimer: id === "rpc-timer"
          },
          activityStats: null
        })
      };

      const payload = await buildTelemetryPayload({ tracker, quotaService: mockQuota, preferredConvId: "rpc-timer", includeAgents: true, prefsPath, idleWindow: "5m" });
      const states = new Map(payload.agentTree.roots.map((r) => [r.conversationId, [r.runState, r.isActive]]));
      assert.strictEqual(payload.runState, "waiting");
      assert.deepStrictEqual(states.get("rpc-timer"), ["waiting", true]);
      assert.deepStrictEqual(states.get("bg-wait"), ["waiting", true]);
      assert.deepStrictEqual(states.get("ask-user"), ["question", true]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  return { passed, failed };
}

const isMain = Boolean(process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase());
if (isMain) {
  runWaitingStateTests()
    .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
    .catch((err) => { console.error("[FATAL] Waiting state test runner failed:", err); process.exit(1); });
}
