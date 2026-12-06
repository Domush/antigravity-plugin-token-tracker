/**
 * Antigravity Token Tracker — MCP Status Tool & Compact Formatter Test Suite.
 * Validates simplified `token_tracker_status` schema, automatic quota retrieval,
 * ultra-brief Markdown output, opt-in JSON output, and JSON-RPC error boundaries.
 */

import assert from "node:assert";
import * as mcpServer from "../mcp/server.js";
import {
  DEPRECATED_PARAMS_NOTE,
  TOOL_DEFINITIONS,
  validateStatusArguments,
  executeTokenTrackerStatus
} from "../mcp/status-tool.js";
import { formatStatusMarkdown, formatStatusReport } from "../mcp/format.js";

function makeBaseMetrics(overrides = {}) {
  return {
    conversationId: "conv-1234",
    conversationName: "Test Session",
    lastModified: "2026-12-06T12:00:00.000Z",
    stepCount: 5,
    model: {
      id: "gemini-3.8-flash",
      displayName: "Gemini 3.8 Flash (High)",
      maxTokens: 1048576,
      compactionTokens: 262144,
      group: "gemini",
      isFallback: false
    },
    contextWindow: {
      currentTokens: 120000,
      maxTokens: 1048576,
      percentUsed: 11.4,
      contextBytes: 480000,
      currentTokensFormatted: "120k",
      maxTokensFormatted: "1.05M"
    },
    cache: {
      cachedTokens: 102000,
      uncachedTokens: 18000,
      totalTokens: 120000,
      hitRatio: 0.85,
      hitRatioPercent: 85,
      cachedTokensFormatted: "102k",
      uncachedTokensFormatted: "18k",
      totalTokensFormatted: "120k"
    },
    compaction: {
      tokensRemainingFormatted: "136k",
      thresholdTokensFormatted: "256k",
      kbRemaining: 530,
      percentCompacted: 46.9,
      isNearCompaction: false
    },
    ...overrides
  };
}

function makeQuota({
  g5h = { remainingPercent: 27.9, countdown: "3h 46m" },
  gWk = { remainingPercent: 81.9, countdown: "6d 22h" },
  tp5h = { remainingPercent: 100, countdown: "Ready" },
  tpWk = { remainingPercent: 100, countdown: "Ready" }
} = {}) {
  return {
    gemini: { fiveHour: g5h, weekly: gWk },
    thirdParty: { fiveHour: tp5h, weekly: tpWk },
    timestamp: 1700000000000
  };
}

/**
 * Runs the MCP status tool test suite.
 * @returns {Promise<{ passed: number, failed: number }>}
 */
export async function runMcpStatusToolTests() {
  console.log("--- Running test_mcp_status_tool.js ---");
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

  async function testAsync(name, fn) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      failed++;
    }
  }

  // 1. Simplified schema contract
  test("mcp: TOOL_DEFINITIONS removes includeQuota/format and exposes minimal json flag", () => {
    assert.strictEqual(TOOL_DEFINITIONS.length, 1);
    const tool = TOOL_DEFINITIONS[0];
    assert.strictEqual(tool.name, "token_tracker_status");
    const props = tool.inputSchema.properties;
    assert.deepStrictEqual(Object.keys(props).sort(), [
      "activeOnly",
      "conversationId",
      "includeSubagents",
      "json"
    ]);
    assert.strictEqual(props.json.type, "boolean");
    assert.strictEqual("VALID_FORMATS" in mcpServer, false);
  });

  // 2. Argument validation
  test("mcp: validateStatusArguments defaults, legacy param tolerance, and type boundary enforcement", () => {
    assert.deepStrictEqual(validateStatusArguments({}), {
      conversationId: undefined,
      includeSubagents: false,
      activeOnly: false,
      json: false,
      deprecatedParams: []
    });
    assert.deepStrictEqual(
      validateStatusArguments({
        conversationId: "abc-123",
        includeSubagents: true,
        activeOnly: true,
        json: true
      }),
      {
        conversationId: "abc-123",
        includeSubagents: true,
        activeOnly: true,
        json: true,
        deprecatedParams: []
      }
    );

    assert.deepStrictEqual(
      validateStatusArguments({ format: "markdown", includeQuota: true }),
      {
        conversationId: undefined,
        includeSubagents: false,
        activeOnly: false,
        json: false,
        deprecatedParams: ["includeQuota", "format"]
      }
    );
    assert.deepStrictEqual(
      validateStatusArguments({ format: "json", includeQuota: false }),
      {
        conversationId: undefined,
        includeSubagents: false,
        activeOnly: false,
        json: true,
        deprecatedParams: ["includeQuota", "format"]
      }
    );
    assert.deepStrictEqual(
      validateStatusArguments({ format: 123, includeQuota: "invalid" }),
      {
        conversationId: undefined,
        includeSubagents: false,
        activeOnly: false,
        json: false,
        deprecatedParams: ["includeQuota", "format"]
      }
    );

    assert.throws(() => validateStatusArguments(null), TypeError);
    assert.throws(() => validateStatusArguments([]), TypeError);
    assert.throws(() => validateStatusArguments({ json: "true" }), TypeError);
    assert.throws(() => validateStatusArguments({ includeSubagents: 1 }), TypeError);
    assert.throws(() => validateStatusArguments({ activeOnly: "no" }), TypeError);
    assert.throws(() => validateStatusArguments({ conversationId: "../etc" }));
  });

  // 3. Ultra-brief Markdown formatting
  test("mcp: formatStatusMarkdown emits single-line brief summary for Gemini with untouched 3P omitted", () => {
    const text = formatStatusMarkdown({
      metrics: makeBaseMetrics(),
      quota: makeQuota(),
      quotaError: null,
      subagentReport: null,
      activeOnly: false
    });

    assert.strictEqual(text.includes("\n"), false);
    assert.strictEqual(
      text,
      "Gemini 3.8 Flash (High) | Ctx 120k/1.05M (11.4%) | Cache 85% | Comp 136k left (46.9%) | Q: G 5h 27.9% (3h46m), Wk 81.9% (6d22h)"
    );
  });

  test("mcp: formatStatusMarkdown surfaces 3P quota when active or on third-party model", () => {
    const onClaude = formatStatusMarkdown({
      metrics: makeBaseMetrics({
        model: { displayName: "Claude Sonnet 4.5", group: "thirdParty" }
      }),
      quota: makeQuota({
        g5h: { remainingPercent: 100, countdown: "Ready" },
        gWk: { remainingPercent: 100, countdown: "Ready" },
        tp5h: { remainingPercent: 64, countdown: "2h 10m" },
        tpWk: { remainingPercent: 90, countdown: "5d 1h" }
      }),
      quotaError: null,
      subagentReport: null,
      activeOnly: false
    });
    assert.strictEqual(onClaude.includes("3P 5h 64% (2h10m), Wk 90% (5d1h)"), true);
    assert.strictEqual(onClaude.includes("G 5h"), false);

    const bothActive = formatStatusMarkdown({
      metrics: makeBaseMetrics(),
      quota: makeQuota({
        tp5h: { remainingPercent: 75, countdown: "4h 5m" },
        tpWk: { remainingPercent: 95, countdown: "6d 0h" }
      }),
      quotaError: null,
      subagentReport: null,
      activeOnly: false
    });
    assert.strictEqual(bothActive.includes("G 5h 27.9% (3h46m), Wk 81.9% (6d22h)"), true);
    assert.strictEqual(bothActive.includes("3P 5h 75% (4h5m), Wk 95% (6d0h)"), true);
  });

  test("mcp: formatStatusMarkdown handles compaction warning, KB fallback, quota errors, and subagents", () => {
    const fallbackText = formatStatusMarkdown({
      metrics: makeBaseMetrics({
        compaction: {
          tokensRemainingFormatted: null,
          thresholdTokensFormatted: null,
          kbRemaining: 42,
          percentCompacted: 91.5,
          isNearCompaction: true
        }
      }),
      quota: null,
      quotaError: "LS offline",
      subagentReport: {
        subagents: [
          {
            conversationId: "sub-1",
            subagentType: "research",
            subagentName: "Explorer",
            isActive: true,
            metrics: makeBaseMetrics({ conversationId: "sub-1" })
          }
        ],
        scannedCount: 2,
        activeCount: 1
      },
      activeOnly: true
    });

    const lines = fallbackText.split("\n");
    assert.strictEqual(lines.length, 3);
    assert.strictEqual(lines[0].includes("Comp ~42KB left (91.5%) ⚠️"), true);
    assert.strictEqual(lines[0].includes("Q: err (LS offline)"), true);
    assert.strictEqual(lines[1], "Subagents (1/2, 1 active):");
    assert.strictEqual(
      lines[2],
      "- `sub-1` (research: Explorer, active): Gemini 3.8 Flash (High) | Ctx 120k/1.05M (11.4%) | Cache 85% | Comp 136k left (46.9%)"
    );
  });

  // 4. JSON opt-in formatting
  test("mcp: formatStatusReport emits Markdown by default and compact JSON only when true", () => {
    const report = {
      metrics: makeBaseMetrics(),
      quota: makeQuota(),
      quotaError: null,
      includeSubagents: false,
      subagentReport: null,
      activeOnly: false
    };

    const md = formatStatusReport(report);
    assert.strictEqual(md.startsWith("Gemini 3.8 Flash (High) |"), true);

    const jsonText = formatStatusReport(report, true);
    assert.strictEqual(jsonText.includes("\n"), false);
    const parsed = JSON.parse(jsonText);
    assert.strictEqual(parsed.conversationId, "conv-1234");
    assert.strictEqual(parsed.quota.gemini.fiveHour.remainingPercent, 27.9);
  });

  // 5. Execution & JSON-RPC handler integration
  await testAsync("mcp: executeTokenTrackerStatus automatically fetches quota and respects json flag", async () => {
    let quotaCalls = 0;
    const mockTracker = {
      conversationsDir: "/tmp/nonexistent",
      compactionThresholdBytes: null,
      getConversationMetrics() {
        return makeBaseMetrics();
      }
    };
    const mockQuotaService = {
      async getCascadeUsage() {
        return null;
      },
      async getQuotaSummary() {
        quotaCalls++;
        return makeQuota();
      }
    };

    const mdResult = await executeTokenTrackerStatus(validateStatusArguments({}), {
      env: { ANTIGRAVITY_CONVERSATION_ID: "conv-1234" },
      tracker: mockTracker,
      quotaService: mockQuotaService
    });
    assert.strictEqual(quotaCalls, 1);
    assert.strictEqual(mdResult.text.includes("Q: G 5h 27.9% (3h46m), Wk 81.9% (6d22h)"), true);
    assert.strictEqual(mdResult.text.includes(DEPRECATED_PARAMS_NOTE), false);

    const jsonResult = await executeTokenTrackerStatus(validateStatusArguments({ json: true }), {
      env: { ANTIGRAVITY_CONVERSATION_ID: "conv-1234" },
      tracker: mockTracker,
      quotaService: mockQuotaService
    });
    assert.strictEqual(quotaCalls, 2);
    const parsed = JSON.parse(jsonResult.text);
    assert.strictEqual(parsed.quota.gemini.weekly.remainingPercent, 81.9);
    assert.strictEqual("note" in parsed, false);

    const legacyMdResult = await executeTokenTrackerStatus(
      validateStatusArguments({ format: "markdown", includeQuota: true }),
      {
        env: { ANTIGRAVITY_CONVERSATION_ID: "conv-1234" },
        tracker: mockTracker,
        quotaService: mockQuotaService
      }
    );
    assert.strictEqual(legacyMdResult.text.includes("Q: G 5h 27.9% (3h46m), Wk 81.9% (6d22h)"), true);
    assert.strictEqual(legacyMdResult.text.includes(DEPRECATED_PARAMS_NOTE), true);

    const legacyJsonResult = await executeTokenTrackerStatus(
      validateStatusArguments({ format: "json", includeQuota: false }),
      {
        env: { ANTIGRAVITY_CONVERSATION_ID: "conv-1234" },
        tracker: mockTracker,
        quotaService: mockQuotaService
      }
    );
    const parsedLegacy = JSON.parse(legacyJsonResult.text);
    assert.strictEqual(parsedLegacy.quota.gemini.fiveHour.remainingPercent, 27.9);
    assert.strictEqual(parsedLegacy.note, DEPRECATED_PARAMS_NOTE);
  });

  await testAsync("mcp: handleJsonRpcMessage serves tools/list and tools/call with markdown default & json opt-in", async () => {
    const responses = [];
    const errors = [];
    const deps = {
      sendResponse: (id, result) => responses.push({ id, result }),
      sendError: (id, code, message) => errors.push({ id, code, message }),
      pkgVersion: "1.3.0",
      tracker: {
        conversationsDir: "/tmp/nonexistent",
        compactionThresholdBytes: null,
        getConversationMetrics: () => makeBaseMetrics()
      },
      quotaService: {
        getCascadeUsage: async () => null,
        getQuotaSummary: async () => makeQuota()
      },
      pluginDataDir: "/tmp/nonexistent-plugin-data"
    };
    const state = { initSessionId: "conv-1234" };

    await mcpServer.handleJsonRpcMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, state, deps);
    assert.strictEqual(responses[0].result.tools[0].inputSchema.properties.json.type, "boolean");

    await mcpServer.handleJsonRpcMessage(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "token_tracker_status", arguments: {} } },
      state,
      deps
    );
    assert.strictEqual(responses[1].result.isError, false);
    assert.strictEqual(responses[1].result.content[0].text.includes("Q: G 5h 27.9%"), true);

    await mcpServer.handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "token_tracker_status", arguments: { json: true } }
      },
      state,
      deps
    );
    assert.strictEqual(responses[2].result.isError, false);
    assert.strictEqual(JSON.parse(responses[2].result.content[0].text).conversationId, "conv-1234");

    await mcpServer.handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "token_tracker_status", arguments: { format: "markdown", includeQuota: true } }
      },
      state,
      deps
    );
    assert.strictEqual(responses[3].result.isError, false);
    assert.strictEqual(responses[3].result.content[0].text.includes(DEPRECATED_PARAMS_NOTE), true);

    await mcpServer.handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "token_tracker_status", arguments: { json: "invalid" } }
      },
      state,
      deps
    );
    assert.strictEqual(errors[0].id, 5);
    assert.strictEqual(errors[0].code, -32602);
  });

  return { passed, failed };
}
