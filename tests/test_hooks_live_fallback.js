/**
 * Antigravity Token Tracker — Live Usage Fallback, Model Enrichment & SQLite Stub Sub-Suite.
 * Companion sub-suite for `test_hooks_live_usage.js` covering `hasCatalogMatch` /
 * `applyModelUsageMetrics` enrichment and >10-stub `gen_metadata` fallback.
 */

import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { ConversationTracker } from "../lib/conversation-tracker.js";
import { hasCatalogMatch } from "../lib/models.js";
import { applyModelUsageMetrics } from "../lib/compaction.js";

/**
 * Creates a temporary SQLite conversation database with deterministic rows.
 * @param {string} convDir
 * @param {string} convId
 * @param {{ genRows?: Array<{ idx: number, data: Buffer }>, trajText?: string|null, stepCount?: number }} [opts]
 * @returns {string}
 */
export function createConvDb(convDir, convId, { genRows = [], trajText = null, stepCount = 0 } = {}) {
  const dbPath = path.join(convDir, `${convId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE steps (step_id TEXT PRIMARY KEY, metadata TEXT, step_payload TEXT, render_info TEXT, task_details TEXT);
    `);
    if (typeof trajText === "string") {
      db.prepare("INSERT INTO trajectory_metadata_blob (id, data) VALUES ('main', ?)").run(Buffer.from(trajText));
    }
    const insertGen = db.prepare("INSERT INTO gen_metadata (idx, data) VALUES (?, ?)");
    for (const row of genRows) {
      insertGen.run(row.idx, row.data);
    }
    const insertStep = db.prepare("INSERT INTO steps (step_id, metadata, step_payload, render_info, task_details) VALUES (?, '', '', '', '')");
    for (let i = 0; i < stepCount; i++) {
      insertStep.run(`step-${i}`);
    }
  } finally {
    db.close();
  }
  return dbPath;
}

/**
 * Registers model-enrichment and SQLite >10-stub fallback tests.
 * @param {(name: string, fn: () => void) => void} test
 * @param {(name: string, fn: () => Promise<void>) => Promise<void>} testAsync
 */
export async function registerHooksLiveFallbackTests(test, testAsync) {
  // 7. lib/compaction.js & lib/models.js: hasCatalogMatch & applyModelUsageMetrics
  test("compaction & models: hasCatalogMatch and applyModelUsageMetrics enrichment vs non-clobber", () => {
    assert.strictEqual(hasCatalogMatch("gemini-4-hydrogen-high"), true);
    assert.strictEqual(hasCatalogMatch("claude-opus-5-5-1m"), true);
    assert.strictEqual(hasCatalogMatch("MODEL_PLACEHOLDER_M37"), false);
    assert.strictEqual(hasCatalogMatch("-O3"), false);
    assert.strictEqual(hasCatalogMatch(null), false);

    // Enriches fallback model when modelUsage.model matches catalog
    const fallbackMetrics = {
      model: { id: "gemini-3.8-flash-high", displayName: "Gemini 3.8 Flash (High)", maxTokens: 1048576, compactionTokens: 256000, group: "gemini", isFallback: true },
      contextWindow: {},
      cache: {},
      compaction: { cumulativeHistoryBytes: 1024 }
    };
    const enriched = applyModelUsageMetrics(fallbackMetrics, {
      cacheReadTokens: 200000,
      inputTokens: 56000,
      cacheCreationTokens: 0,
      totalPromptTokens: 256000,
      model: "gemini-4-hydrogen-high"
    });
    assert.strictEqual(enriched.model.id, "gemini-4-hydrogen-high");
    assert.strictEqual(enriched.model.displayName, "Gemini 4 Hydrogen (High)");
    assert.strictEqual(enriched.model.maxTokens, 1048576);
    assert.strictEqual(enriched.model.compactionTokens, 512000);
    assert.strictEqual(enriched.model.isFallback, false);
    assert.strictEqual(enriched.compaction.thresholdTokens, 512000);
    assert.strictEqual(enriched.compaction.percentCompacted, 50);

    // Fallback model stays intact when LS sends unrecognized placeholder enum
    const fallbackWithPlaceholder = applyModelUsageMetrics(fallbackMetrics, {
      cacheReadTokens: 100000,
      inputTokens: 10000,
      cacheCreationTokens: 0,
      totalPromptTokens: 110000,
      model: "MODEL_PLACEHOLDER_M37"
    });
    assert.strictEqual(fallbackWithPlaceholder.model.id, "gemini-3.8-flash-high");
    assert.strictEqual(fallbackWithPlaceholder.model.isFallback, true);

    // Does NOT clobber catalog-matched model with unknown LS enum or different catalog model
    const matchedMetrics = {
      model: { id: "claude-opus-5-5-1m", displayName: "Claude Opus 5.5 (1M)", maxTokens: 1000000, compactionTokens: 512000, group: "thirdParty", isFallback: false },
      contextWindow: {},
      cache: {},
      compaction: { cumulativeHistoryBytes: 0 }
    };
    const withPlaceholder = applyModelUsageMetrics(matchedMetrics, {
      cacheReadTokens: 100000,
      inputTokens: 10000,
      cacheCreationTokens: 0,
      totalPromptTokens: 110000,
      model: "MODEL_PLACEHOLDER_M37"
    });
    assert.strictEqual(withPlaceholder.model.id, "claude-opus-5-5-1m");
    assert.strictEqual(withPlaceholder.model.maxTokens, 1000000);

    const withOtherCatalog = applyModelUsageMetrics(matchedMetrics, {
      cacheReadTokens: 100000,
      inputTokens: 10000,
      cacheCreationTokens: 0,
      totalPromptTokens: 110000,
      model: "gemini-3.8-flash"
    });
    assert.strictEqual(withOtherCatalog.model.id, "claude-opus-5-5-1m");

    // Negative paths: null / non-positive / zero component tokens leave metrics unchanged
    assert.strictEqual(applyModelUsageMetrics(null, { totalPromptTokens: 100 }), null);
    assert.strictEqual(applyModelUsageMetrics(matchedMetrics, null), matchedMetrics);
    assert.strictEqual(applyModelUsageMetrics(matchedMetrics, { totalPromptTokens: 0 }), matchedMetrics);
    assert.strictEqual(applyModelUsageMetrics(matchedMetrics, { totalPromptTokens: -10 }), matchedMetrics);
    assert.strictEqual(applyModelUsageMetrics(matchedMetrics, { totalPromptTokens: 100, cacheReadTokens: 0, inputTokens: 0, cacheCreationTokens: 0 }), matchedMetrics);
  });

  // 8. lib/conversation-tracker.js: Offline gen_metadata >10-stub fallback
  test("conversation-tracker: offline gen_metadata >10-stub fallback preserves prior substantial cache ratio", () => {
    const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "tt-gen-stubs-"));
    try {
      const genRows = [{ idx: 1, data: Buffer.alloc(24000, 0x61) }];
      for (let idx = 2; idx <= 13; idx++) {
        genRows.push({ idx, data: Buffer.alloc(512, 0x62) });
      }
      genRows.push({ idx: 14, data: Buffer.alloc(32000, 0x63) });

      createConvDb(testDir, "conv-many-stubs", { genRows });
      const tracker = new ConversationTracker({ conversationsDir: testDir });
      const metrics = tracker.getConversationMetrics("conv-many-stubs");

      assert.strictEqual(metrics.contextWindow.currentTokens, 8000);
      assert.strictEqual(metrics.cache.cachedTokens, 6000);
      assert.strictEqual(metrics.cache.uncachedTokens, 2000);
      assert.strictEqual(metrics.cache.hitRatio, 0.75);
      assert.strictEqual(metrics.cache.hitRatioPercent, 75);

      // Boundary: >10 stubs with NO prior substantial row resolves cleanly to 0%
      const stubOnlyRows = [];
      for (let idx = 1; idx <= 12; idx++) {
        stubOnlyRows.push({ idx, data: Buffer.alloc(512, 0x62) });
      }
      stubOnlyRows.push({ idx: 13, data: Buffer.alloc(32000, 0x63) });
      createConvDb(testDir, "conv-no-prior-substantial", { genRows: stubOnlyRows });

      const stubMetrics = tracker.getConversationMetrics("conv-no-prior-substantial");
      assert.strictEqual(stubMetrics.contextWindow.currentTokens, 8000);
      assert.strictEqual(stubMetrics.cache.cachedTokens, 0);
      assert.strictEqual(stubMetrics.cache.hitRatioPercent, 0);
    } finally {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });
}
