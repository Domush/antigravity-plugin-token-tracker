/**
 * Antigravity Token Tracker — Adversarial Active Agent Tree Test Suite.
 * Validates creation-time ordering for main & subagent nodes with deterministic tie-breaking,
 * 2-minute idle subagent grace retention & boundary pruning, idle main history windows,
 * maxScan prioritization, and fail-fast negative-path validation for findActiveAgentTree,
 * compareNodesByCreated, and isWithinIdleGrace.
 */

import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { findActiveAgentTree } from "../lib/agent-tree.js";
import { compareNodesByCreated, isWithinIdleGrace } from "../lib/active-status.js";
import { parseCascadeStatuses } from "../lib/ls-cascade.js";

/**
 * Creates a minimal SQLite conversation database with an explicit mtime.
 * @param {string} convDir
 * @param {string} convId
 * @param {number} mtimeMs
 * @param {Array<number>|null} [stepStatuses=null]
 */
function createAgentDb(convDir, convId, mtimeMs, stepStatuses = null) {
  const dbPath = path.join(convDir, `${convId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_id TEXT, metadata TEXT, step_payload TEXT, render_info TEXT, task_details TEXT, status INTEGER);
    `);
    db.prepare("INSERT INTO gen_metadata (idx, data) VALUES (1, ?)").run(Buffer.alloc(4096, 0x61));
    if (Array.isArray(stepStatuses)) {
      const insertStep = db.prepare("INSERT INTO steps (idx, step_id, status) VALUES (?, ?, ?)");
      for (let i = 0; i < stepStatuses.length; i += 1) {
        insertStep.run(i + 1, `step-${i + 1}`, stepStatuses[i]);
      }
    }
  } finally {
    db.close();
  }
  const ts = new Date(mtimeMs);
  fs.utimesSync(dbPath, ts, ts);
}

/**
 * Runs the active agent tree test suite.
 * @returns {Promise<{ passed: number, failed: number }>}
 */
export async function runAgentTreeTests() {
  console.log("--- Running test_agent_tree.js ---");
  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      failed++;
    }
  }

  const NOW = 1_700_000_000_000;

  // 1. Creation-Time Subagent Ordering & Deterministic Tie-Breaking
  test("agent-tree: sorts root.children by descending createdAt regardless of name or mtime", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-order-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });

      createAgentDb(convDir, "main-root", NOW - 10_000);
      createAgentDb(convDir, "sub-z", NOW - 1_000);   // newest mtime, oldest createdTime, alphabetically last
      createAgentDb(convDir, "sub-b", NOW - 4_000);
      createAgentDb(convDir, "sub-a", NOW - 5_000);   // oldest mtime, newest createdTime, alphabetically first

      const runningBase = { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, rootConversationId: "main-root" };
      const cascadeStatuses = new Map([
        ["main-root", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, title: "Main Session", createdTime: "2026-12-05T09:59:00.000Z" }],
        ["sub-a", { ...runningBase, subagentRole: "alpha-agent", subagentType: "planner", createdTime: "2026-12-05T10:02:00.000Z", lastModifiedTime: new Date(NOW - 5_000).toISOString() }],
        ["sub-b", { ...runningBase, subagentRole: "Beta-Agent", subagentType: "coder", createdTime: "2026-12-05T10:01:00.000Z", lastModifiedTime: new Date(NOW - 4_000).toISOString() }],
        ["sub-z", { ...runningBase, subagentRole: "zulu-agent", subagentType: "explore", createdTime: "2026-12-05T10:00:00.000Z", lastModifiedTime: new Date(NOW - 500).toISOString() }]
      ]);

      const tree = findActiveAgentTree({ conversationsDir: convDir, currentConversationId: "main-root", cascadeStatuses, nowMs: NOW });
      assert.strictEqual(tree.mainCount, 1);
      assert.strictEqual(tree.subagentCount, 3);
      assert.strictEqual(tree.totalActiveCount, 4);
      assert.deepStrictEqual(tree.roots[0].children.map((c) => c.conversationId), ["sub-a", "sub-b", "sub-z"]);

      // Fallback birthtimeMs/mtimeMs ordering when cascadeStatuses omits createdTime
      createAgentDb(convDir, "sub-fb-z", NOW - 8_000);
      createAgentDb(convDir, "sub-fb-a", NOW - 2_000);
      const fbTree = findActiveAgentTree({
        conversationsDir: convDir,
        cascadeStatuses: new Map([
          ["main-root", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true }],
          ["sub-fb-a", { ...runningBase, subagentRole: "alpha-fallback" }],
          ["sub-fb-z", { ...runningBase, subagentRole: "zulu-fallback" }]
        ]),
        nowMs: NOW
      });
      assert.deepStrictEqual(fbTree.roots[0].children.map((c) => c.conversationId), ["sub-fb-a", "sub-fb-z"]);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  test("agent-tree: tie-breaks identical subagent createdAt by sub-ms ISO string then conversationId", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-tie-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });

      createAgentDb(convDir, "main-tie", NOW - 10_000);
      createAgentDb(convDir, "sub-id-b", NOW - 1_000);
      createAgentDb(convDir, "sub-id-a", NOW - 2_000);
      createAgentDb(convDir, "sub-subms-late", NOW - 3_000);
      createAgentDb(convDir, "sub-subms-early", NOW - 4_000);

      const shared = { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, rootConversationId: "main-tie" };
      const cascadeStatuses = new Map([
        ["main-tie", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true }],
        ["sub-id-b", { ...shared, subagentRole: "alpha", createdTime: "2026-12-05T10:00:00.200000Z" }],
        ["sub-id-a", { ...shared, subagentRole: "zulu", createdTime: "2026-12-05T10:00:00.200000Z" }],
        ["sub-subms-late", { ...shared, subagentRole: "early-role", createdTime: "2026-12-05T10:00:00.100999Z" }],
        ["sub-subms-early", { ...shared, subagentRole: "late-role", createdTime: "2026-12-05T10:00:00.100001Z" }]
      ]);

      const tree = findActiveAgentTree({ conversationsDir: convDir, cascadeStatuses, nowMs: NOW });
      assert.deepStrictEqual(
        tree.roots[0].children.map((c) => c.conversationId),
        ["sub-id-a", "sub-id-b", "sub-subms-late", "sub-subms-early"]
      );
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  // 2. 2-Minute (120000 ms) Idle Subagent Grace Window & Main Pruning
  test("agent-tree: retains idle subagents within 120000ms grace window and prunes expired ones", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-grace-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });

      createAgentDb(convDir, "main-idle-parent", NOW - 300_000);
      createAgentDb(convDir, "sub-in-grace", NOW - 119_000);
      createAgentDb(convDir, "sub-exact-boundary", NOW - 120_000);
      createAgentDb(convDir, "sub-future-skew", NOW + 2_000);
      createAgentDb(convDir, "sub-expired-1ms", NOW - 120_001);
      createAgentDb(convDir, "sub-expired-121s", NOW - 121_000);
      createAgentDb(convDir, "main-idle-orphan", NOW - 30_000);

      const idleSubBase = {
        status: "CASCADE_RUN_STATUS_IDLE",
        isIdle: true,
        isRunning: false,
        rootConversationId: "main-idle-parent"
      };
      const cascadeStatuses = new Map([
        ["main-idle-parent", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, lastModifiedTime: new Date(NOW - 300_000).toISOString() }],
        ["sub-in-grace", { ...idleSubBase, subagentRole: "b-in-grace", lastModifiedTime: new Date(NOW - 119_000).toISOString() }],
        ["sub-exact-boundary", { ...idleSubBase, subagentRole: "a-boundary", lastModifiedTime: new Date(NOW - 120_000).toISOString() }],
        ["sub-future-skew", { ...idleSubBase, subagentRole: "c-skew", lastModifiedTime: new Date(NOW + 2_000).toISOString() }],
        ["sub-expired-1ms", { ...idleSubBase, subagentRole: "d-expired-1ms", lastModifiedTime: new Date(NOW - 120_001).toISOString() }],
        ["sub-expired-121s", { ...idleSubBase, subagentRole: "e-expired-121s", lastModifiedTime: new Date(NOW - 121_000).toISOString() }],
        ["main-idle-orphan", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, lastModifiedTime: new Date(NOW - 30_000).toISOString() }]
      ]);

      const tree = findActiveAgentTree({
        conversationsDir: convDir,
        cascadeStatuses,
        idleGraceMs: 120_000,
        nowMs: NOW
      });

      // Idle orphan main is pruned; main-idle-parent stays visible because of retained idle subagents
      assert.strictEqual(tree.mainCount, 1);
      assert.strictEqual(tree.subagentCount, 3);
      assert.strictEqual(tree.totalActiveCount, 0);
      assert.strictEqual(tree.roots[0].conversationId, "main-idle-parent");
      assert.strictEqual(tree.roots[0].isActive, false);
      assert.deepStrictEqual(
        tree.roots[0].children.map((c) => c.conversationId),
        ["sub-future-skew", "sub-in-grace", "sub-exact-boundary"]
      );
      for (const child of tree.roots[0].children) {
        assert.strictEqual(child.isActive, false);
        assert.strictEqual(child.runState, "idle");
      }

      // Standalone idle main conversation without retained children is pruned even within 2 minutes
      const orphanOnlyTree = findActiveAgentTree({
        conversationsDir: convDir,
        cascadeStatuses: new Map([
          ["main-idle-orphan", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, lastModifiedTime: new Date(NOW - 30_000).toISOString() }]
        ]),
        idleGraceMs: 120_000,
        nowMs: NOW
      });
      assert.strictEqual(orphanOnlyTree.roots.length, 0);
      assert.strictEqual(orphanOnlyTree.totalActiveCount, 0);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  // 3. maxScan Prioritization: Active Subagents Ahead of Recently-Idle Subagents
  test("agent-tree: maxScan prioritizes active subagents ahead of recently-idle subagents", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-maxscan-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });

      createAgentDb(convDir, "main-cur", NOW - 10_000);
      createAgentDb(convDir, "sub-idle-1", NOW - 5_000);
      createAgentDb(convDir, "sub-idle-2", NOW - 4_000);
      createAgentDb(convDir, "sub-active", NOW - 1_000);

      // Place both idle subagents BEFORE the active subagent in cascadeStatuses
      const cascadeStatuses = new Map([
        ["sub-idle-1", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, rootConversationId: "main-cur", subagentRole: "idle-1", lastModifiedTime: new Date(NOW - 5_000).toISOString() }],
        ["sub-idle-2", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, rootConversationId: "main-cur", subagentRole: "idle-2", lastModifiedTime: new Date(NOW - 4_000).toISOString() }],
        ["sub-active", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, rootConversationId: "main-cur", subagentRole: "z-active", lastModifiedTime: new Date(NOW - 1_000).toISOString() }]
      ]);

      const tree = findActiveAgentTree({
        conversationsDir: convDir,
        currentConversationId: "main-cur",
        cascadeStatuses,
        maxScan: 3,
        idleGraceMs: 120_000,
        nowMs: NOW
      });

      assert.strictEqual(tree.mainCount, 1);
      assert.strictEqual(tree.subagentCount, 2);
      assert.strictEqual(tree.totalActiveCount, 1);
      assert.deepStrictEqual(
        tree.roots[0].children.map((c) => c.conversationId),
        ["sub-active", "sub-idle-2"]
      );
      const activeNode = tree.roots[0].children.find((c) => c.conversationId === "sub-active");
      assert.strictEqual(activeNode.isActive, true);
      assert.strictEqual(activeNode.runState, "running");
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  // 4. Negative-Path Validation & Unit Edge Cases
  test("agent-tree: rejects invalid options and validates compareNodesByCreated & isWithinIdleGrace", () => {
    for (const badOpts of [null, [], "options", 42]) {
      assert.throws(
        () => findActiveAgentTree(badOpts),
        (err) => err instanceof TypeError && err.message.includes("plain object")
      );
    }

    for (const badRangeGrace of [0, -1, 12.5, Infinity]) {
      assert.throws(
        () => findActiveAgentTree({ idleGraceMs: badRangeGrace }),
        (err) => err instanceof RangeError && err.message.includes("idleGraceMs")
      );
    }
    for (const badTypeGrace of ["120000", NaN, null]) {
      assert.throws(
        () => findActiveAgentTree({ idleGraceMs: badTypeGrace }),
        (err) => err instanceof TypeError && err.message.includes("idleGraceMs")
      );
    }

    for (const badRangeNow of [-5, -Infinity, Infinity]) {
      assert.throws(
        () => findActiveAgentTree({ nowMs: badRangeNow }),
        (err) => err instanceof RangeError && err.message.includes("nowMs")
      );
    }
    for (const badTypeNow of [NaN, "now", null]) {
      assert.throws(
        () => findActiveAgentTree({ nowMs: badTypeNow }),
        (err) => err instanceof TypeError && err.message.includes("nowMs")
      );
    }

    for (const badIncludeIdle of ["true", 1, null]) {
      assert.throws(
        () => findActiveAgentTree({ includeIdleMain: badIncludeIdle }),
        (err) => err instanceof TypeError && err.message.includes("includeIdleMain")
      );
    }

    // isWithinIdleGrace boundary & invalid date cases
    assert.strictEqual(isWithinIdleGrace(null, NOW, 120_000), false);
    assert.strictEqual(isWithinIdleGrace({}, NOW, 120_000), false);
    assert.strictEqual(isWithinIdleGrace({ lastActivityAt: "" }, NOW, 120_000), false);
    assert.strictEqual(isWithinIdleGrace({ lastActivityAt: "not-a-date" }, NOW, 120_000), false);
    assert.strictEqual(isWithinIdleGrace({ lastActivityAt: "1970-01-01T00:00:00.000Z" }, NOW, 120_000), false);
    assert.strictEqual(isWithinIdleGrace({ lastUpdatedAt: new Date(NOW - 120_000).toISOString() }, NOW, 120_000), true);
    assert.strictEqual(isWithinIdleGrace({ lastUpdatedAt: new Date(NOW - 120_001).toISOString() }, NOW, 120_000), false);
    assert.strictEqual(isWithinIdleGrace({ lastActivityAt: new Date(NOW + 5_000).toISOString() }, NOW, 120_000), true);
    assert.strictEqual(isWithinIdleGrace({ lastActivityAt: new Date(NOW + 5_001).toISOString() }, NOW, 120_000), false);

    // compareNodesByCreated: valid descending, sub-ms ISO tie-break, valid-before-missing, conversationId tie-break, equal=0
    assert.strictEqual(compareNodesByCreated({ createdAt: "2026-12-05T10:00:00.000Z" }, { createdAt: "2026-12-05T10:01:00.000Z" }) > 0, true);
    assert.strictEqual(compareNodesByCreated({ createdAt: "2026-12-05T10:01:00.000Z" }, { createdAt: "2026-12-05T10:00:00.000Z" }) < 0, true);
    assert.strictEqual(compareNodesByCreated({ createdAt: "2026-12-05T10:00:00.100001Z", conversationId: "z" }, { createdAt: "2026-12-05T10:00:00.100999Z", conversationId: "a" }) > 0, true);
    assert.strictEqual(compareNodesByCreated({ createdAt: "2026-12-05T10:00:00.000Z", conversationId: "z" }, { conversationId: "a" }) < 0, true);
    assert.strictEqual(compareNodesByCreated({ createdAt: "bad-ts", conversationId: "a" }, { createdAt: "2026-12-05T10:00:00.000Z", conversationId: "z" }) > 0, true);
    assert.strictEqual(compareNodesByCreated({ createdAt: "2026-12-05T10:00:00.000Z", conversationId: "a" }, { createdAt: "2026-12-05T10:00:00.000Z", conversationId: "b" }) < 0, true);
    assert.strictEqual(compareNodesByCreated({ createdAt: "2026-12-05T10:00:00.000Z", conversationId: "same" }, { createdAt: "2026-12-05T10:00:00.000Z", conversationId: "same" }), 0);
    assert.strictEqual(compareNodesByCreated({ conversationId: "same" }, { conversationId: "same" }), 0);
  });

  // 5. Creation-Time Main Agent Ordering Stability & Tie-Breaking
  test("agent-tree: keeps main roots in descending createdAt order across focus, activity, and mtime changes", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-created-order-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });

      // Give newest-created agent the oldest mtime initially, and oldest-created a newer mtime
      createAgentDb(convDir, "main-01-oldest", NOW - 2_000);
      createAgentDb(convDir, "main-02-middle", NOW - 30_000);
      createAgentDb(convDir, "main-03-newest", NOW - 10_000);

      const t1 = "2026-12-05T10:00:00.000Z";
      const t2 = "2026-12-05T10:05:00.000Z";
      const t3 = "2026-12-05T10:10:00.000Z";

      // Insert in reverse creation order; main-02 has an older mtimeMs than main-01, testing createdTime priority
      const cascadeStatuses = new Map([
        ["main-03-newest", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: t3, lastModifiedTime: new Date(NOW - 500).toISOString() }],
        ["main-02-middle", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: t2, lastModifiedTime: new Date(NOW - 40_000).toISOString() }],
        ["main-01-oldest", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: t1, lastModifiedTime: new Date(NOW - 2_000).toISOString() }]
      ]);

      const firstTree = findActiveAgentTree({
        conversationsDir: convDir,
        currentConversationId: "main-01-oldest",
        cascadeStatuses,
        nowMs: NOW
      });
      assert.deepStrictEqual(firstTree.roots.map((r) => r.conversationId), ["main-03-newest", "main-02-middle", "main-01-oldest"]);
      assert.strictEqual(firstTree.roots[0].createdAt, t3);
      assert.strictEqual(firstTree.roots[1].createdAt, t2);
      assert.strictEqual(firstTree.roots[2].createdAt, t1);
      assert.strictEqual(firstTree.roots[0].isCurrent, false);
      assert.strictEqual(firstTree.roots[2].isCurrent, true);

      // Switch currentConversationId to main-03, make main-01 idle (kept via active child), and bump mtime on main-02
      createAgentDb(convDir, "sub-keep-01", NOW - 500);
      fs.utimesSync(path.join(convDir, "main-02-middle.db"), new Date(NOW), new Date(NOW));
      cascadeStatuses.set("main-01-oldest", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, createdTime: t1, lastModifiedTime: new Date(NOW - 60_000).toISOString() });
      cascadeStatuses.set("main-02-middle", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: t2, lastModifiedTime: new Date(NOW).toISOString() });
      cascadeStatuses.set("sub-keep-01", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, rootConversationId: "main-01-oldest", subagentRole: "worker", lastModifiedTime: new Date(NOW - 500).toISOString() });

      const switchedTree = findActiveAgentTree({
        conversationsDir: convDir,
        currentConversationId: "main-03-newest",
        cascadeStatuses,
        nowMs: NOW
      });
      assert.deepStrictEqual(switchedTree.roots.map((r) => r.conversationId), ["main-03-newest", "main-02-middle", "main-01-oldest"]);
      assert.strictEqual(switchedTree.roots[2].isActive, false);
      assert.strictEqual(switchedTree.roots[2].isCurrent, false);
      assert.strictEqual(switchedTree.roots[0].isCurrent, true);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  test("agent-tree: tie-breaks main roots by sub-ms ISO string then conversationId", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-created-tie-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });

      createAgentDb(convDir, "main-b", NOW - 1_000);
      createAgentDb(convDir, "main-a", NOW - 5_000);
      createAgentDb(convDir, "main-subms-late", NOW - 8_000);
      createAgentDb(convDir, "main-subms-early", NOW - 2_000);
      createAgentDb(convDir, "main-invalid-ts", NOW - 9_000);

      // Same millisecond in Date.parse(), distinct sub-ms ISO strings; and identical ISO strings for main-a / main-b
      const cascadeStatuses = new Map([
        ["main-invalid-ts", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: "not-a-timestamp" }],
        ["main-b", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: "2026-12-05T10:00:00.200000Z" }],
        ["main-a", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: "2026-12-05T10:00:00.200000Z" }],
        ["main-subms-late", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: "2026-12-05T10:00:00.100999Z" }],
        ["main-subms-early", { status: "CASCADE_RUN_STATUS_RUNNING", isIdle: false, isRunning: true, createdTime: "2026-12-05T10:00:00.100001Z" }]
      ]);

      const tree = findActiveAgentTree({
        conversationsDir: convDir,
        currentConversationId: "main-b",
        cascadeStatuses,
        nowMs: NOW
      });
      assert.deepStrictEqual(
        tree.roots.map((r) => r.conversationId),
        ["main-a", "main-b", "main-subms-late", "main-subms-early", "main-invalid-ts"]
      );
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  // 6. Idle Main History Window Retention (includeIdleMain)
  test("agent-tree: includeIdleMain retains standalone idle main agents within idleGraceMs and prunes expired", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-idle-main-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      createAgentDb(convDir, "main-within-10m", NOW - 300_000);
      createAgentDb(convDir, "main-at-boundary", NOW - 600_000);
      createAgentDb(convDir, "main-expired", NOW - 600_001);

      const cascadeStatuses = new Map([
        ["main-within-10m", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, createdTime: "2026-12-05T10:02:00.000Z", lastModifiedTime: new Date(NOW - 300_000).toISOString() }],
        ["main-at-boundary", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, createdTime: "2026-12-05T10:01:00.000Z", lastModifiedTime: new Date(NOW - 600_000).toISOString() }],
        ["main-expired", { status: "CASCADE_RUN_STATUS_IDLE", isIdle: true, isRunning: false, createdTime: "2026-12-05T10:00:00.000Z", lastModifiedTime: new Date(NOW - 600_001).toISOString() }]
      ]);

      const defaultTree = findActiveAgentTree({ conversationsDir: convDir, cascadeStatuses, idleGraceMs: 600_000, includeIdleMain: false, nowMs: NOW });
      assert.strictEqual(defaultTree.roots.length, 0);

      const historyTree = findActiveAgentTree({ conversationsDir: convDir, cascadeStatuses, idleGraceMs: 600_000, includeIdleMain: true, nowMs: NOW });
      assert.deepStrictEqual(historyTree.roots.map((r) => r.conversationId), ["main-within-10m", "main-at-boundary"]);
      assert.strictEqual(historyTree.totalActiveCount, 0);
      assert.strictEqual(historyTree.mainCount, 2);

      const offlineTree = findActiveAgentTree({ conversationsDir: convDir, cascadeStatuses: null, idleGraceMs: 600_000, includeIdleMain: true, nowMs: NOW });
      assert.deepStrictEqual(offlineTree.roots.map((r) => r.conversationId), ["main-within-10m", "main-at-boundary"]);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  // 7. Waiting Main Retention (>24h idle) & Self-Referential agentScript Classification
  test("agent-tree: never prunes waiting mains (>24h old) and avoids misclassifying self-root agentScript mains", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-tree-wait-"));
    try {
      const convDir = path.join(testDir, "conversations");
      fs.mkdirSync(convDir, { recursive: true });
      const OLD_25H = NOW - 25 * 3_600_000;
      createAgentDb(convDir, "main-wait-rpc", OLD_25H);
      createAgentDb(convDir, "main-wait-sqlite", OLD_25H, [5, 9]);
      createAgentDb(convDir, "main-stale-idle", OLD_25H, [9, 5, 5, 5, 5, 5, 5, 5, 5]);
      createAgentDb(convDir, "main-self-script", NOW - 10_000);

      const cascadeStatuses = parseCascadeStatuses({
        trajectorySummaries: {
          "main-wait-rpc": { status: "CASCADE_RUN_STATUS_WAITING", summary: "Wait RPC", createdTime: "2026-12-04T08:00:00.000Z", lastModifiedTime: new Date(OLD_25H).toISOString() },
          "main-wait-sqlite": { status: "CASCADE_RUN_STATUS_IDLE", summary: "Wait SQLite", createdTime: "2026-12-04T09:00:00.000Z", lastModifiedTime: new Date(OLD_25H).toISOString() },
          "main-stale-idle": { status: "CASCADE_RUN_STATUS_IDLE", summary: "Stale Idle", createdTime: "2026-12-04T07:00:00.000Z", lastModifiedTime: new Date(OLD_25H).toISOString() },
          "main-self-script": { status: "CASCADE_RUN_STATUS_RUNNING", summary: "Self Script", createdTime: "2026-12-05T10:00:00.000Z", metadata: { rootConversationId: "main-self-script", agentScript: { name: "custom-flow" } } }
        }
      });
      assert.strictEqual(cascadeStatuses.get("main-self-script").isSubagent, false);

      const tree = findActiveAgentTree({ conversationsDir: convDir, cascadeStatuses, includeIdleMain: false, nowMs: NOW });
      assert.deepStrictEqual(tree.roots.map((r) => [r.conversationId, r.runState, r.isActive]), [
        ["main-self-script", "running", true],
        ["main-wait-sqlite", "question", true],
        ["main-wait-rpc", "question", true]
      ]);
      assert.strictEqual(tree.mainCount, 3);
      assert.strictEqual(tree.subagentCount, 0);
      assert.strictEqual(tree.totalActiveCount, 3);
      assert.strictEqual(tree.roots[0].rootConversationId, null);
      assert.strictEqual(tree.roots[0].subagentType, "custom-flow");
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  return { passed, failed };
}

const isMain = Boolean(process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase());
if (isMain) {
  runAgentTreeTests()
    .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
    .catch((err) => { console.error("[FATAL] Agent tree test runner failed:", err); process.exit(1); });
}
