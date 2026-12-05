/**
 * Dashboard Display Preferences Persistence.
 * Stores sticky Native Aux Pane display preferences (`simple` / `detailed`)
 * under `~/.gemini/antigravity/plugin_data/token-tracker/dashboard_prefs.json`.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const DEFAULT_DASHBOARD_PREFS = Object.freeze({ displayMode: "detailed" });
export const VALID_DISPLAY_MODES = new Set(["simple", "detailed"]);

/**
 * Resolves the filesystem path for persisted dashboard preferences.
 * @param {string|null} [pluginDataDir=null]
 * @returns {string}
 */
export function resolveDashboardPrefsPath(pluginDataDir = null) {
  if (pluginDataDir !== null && pluginDataDir !== undefined) {
    if (typeof pluginDataDir !== "string") {
      throw new TypeError("pluginDataDir must be a non-empty string.");
    }
    const trimmed = pluginDataDir.trim();
    if (!trimmed) {
      throw new RangeError("pluginDataDir must be a non-empty string.");
    }
    return path.join(trimmed, "dashboard_prefs.json");
  }
  return path.join(
    os.homedir(),
    ".gemini",
    "antigravity",
    "plugin_data",
    "token-tracker",
    "dashboard_prefs.json"
  );
}

/**
 * Validates that a dashboard display mode is `"simple"` or `"detailed"`.
 * @param {*} mode
 * @returns {"simple"|"detailed"}
 */
export function validateDisplayMode(mode) {
  if (typeof mode !== "string") {
    throw new TypeError("displayMode must be a string (\"simple\" or \"detailed\").");
  }
  const normalized = mode.trim();
  if (!VALID_DISPLAY_MODES.has(normalized)) {
    throw new RangeError(`displayMode must be "simple" or "detailed" (received "${mode}").`);
  }
  return normalized;
}

function resolveTargetPrefsPath(prefsPath) {
  if (prefsPath === null || prefsPath === undefined) {
    return resolveDashboardPrefsPath();
  }
  if (typeof prefsPath !== "string") {
    throw new TypeError("prefsPath must be a non-empty string.");
  }
  const trimmed = prefsPath.trim();
  if (!trimmed) {
    throw new RangeError("prefsPath must be a non-empty string.");
  }
  return trimmed;
}

/**
 * Reads persisted dashboard preferences, falling back cleanly to defaults
 * when the file is missing, unreadable, or contains invalid JSON/values.
 * @param {string|null} [prefsPath=null]
 * @returns {{ displayMode: "simple"|"detailed" }}
 */
export function readDashboardPrefs(prefsPath = null) {
  const targetPath = resolveTargetPrefsPath(prefsPath);
  try {
    const raw = fs.readFileSync(targetPath, "utf8");
    const parsed = JSON.parse(raw);
    const displayMode = validateDisplayMode(parsed?.displayMode);
    return { displayMode };
  } catch (err) {
    if (err?.code !== "ENOENT") {
      console.debug(
        `[TokenTracker DashboardPrefs] Falling back to defaults for "${targetPath}": ${err?.message || String(err)}`
      );
    }
    return { ...DEFAULT_DASHBOARD_PREFS };
  }
}

/**
 * Validates and atomically persists dashboard preferences to disk.
 * @param {{ displayMode: "simple"|"detailed" }} prefs
 * @param {string|null} [prefsPath=null]
 * @returns {{ displayMode: "simple"|"detailed" }}
 */
export function writeDashboardPrefs(prefs, prefsPath = null) {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) {
    throw new TypeError("prefs must be an object containing displayMode.");
  }
  const displayMode = validateDisplayMode(prefs.displayMode);
  const targetPath = resolveTargetPrefsPath(prefsPath);
  const normalized = { displayMode };
  const payload = `${JSON.stringify(normalized, null, 2)}\n`;

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.writeFileSync(tmpPath, payload, "utf8");
    try {
      fs.renameSync(tmpPath, targetPath);
    } catch (renameErr) {
      if (
        renameErr?.code === "EPERM" ||
        renameErr?.code === "EXDEV" ||
        renameErr?.code === "EBUSY"
      ) {
        fs.writeFileSync(targetPath, payload, "utf8");
      } else {
        throw renameErr;
      }
    }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch (cleanupErr) {
      console.debug(
        `[TokenTracker DashboardPrefs] Failed removing temp file "${tmpPath}": ${cleanupErr?.message || String(cleanupErr)}`
      );
    }
  }

  return normalized;
}
