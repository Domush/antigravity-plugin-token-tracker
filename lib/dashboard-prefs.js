/**
 * Dashboard Display Preferences Persistence.
 * Stores sticky Native Aux Pane preferences (`displayMode` and `idleWindow`)
 * under `~/.gemini/antigravity/plugin_data/token-tracker/dashboard_prefs.json`.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const DEFAULT_DASHBOARD_PREFS = Object.freeze({ displayMode: "detailed", idleWindow: "2m" });
export const VALID_DISPLAY_MODES = new Set(["simple", "detailed"]);
export const VALID_IDLE_WINDOWS = new Set(["2m", "5m", "10m", "20m", "30m", "1h"]);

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

/**
 * Validates that an agent history idleWindow matches a supported preset.
 * Maps `"active"` to `"2m"` consistently with `resolveIdleWindowConfig`.
 * @param {*} windowValue
 * @returns {"2m"|"5m"|"10m"|"20m"|"30m"|"1h"}
 */
export function validateIdleWindow(windowValue) {
  if (typeof windowValue !== "string") {
    throw new TypeError("idleWindow must be a string (\"2m\", \"5m\", \"10m\", \"20m\", \"30m\", or \"1h\").");
  }
  const normalized = windowValue.trim().toLowerCase();
  const canonical = normalized === "active" ? "2m" : normalized;
  if (!VALID_IDLE_WINDOWS.has(canonical)) {
    throw new RangeError(
      `Invalid idleWindow "${windowValue}": expected "2m", "5m", "10m", "20m", "30m", or "1h".`
    );
  }
  return canonical;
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
 * Seamlessly migrates older files missing `idleWindow` to `"2m"`.
 * @param {string|null} [prefsPath=null]
 * @returns {{ displayMode: "simple"|"detailed", idleWindow: "2m"|"5m"|"10m"|"20m"|"30m"|"1h" }}
 */
export function readDashboardPrefs(prefsPath = null) {
  const targetPath = resolveTargetPrefsPath(prefsPath);
  try {
    const raw = fs.readFileSync(targetPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_DASHBOARD_PREFS };
    }
    let displayMode = DEFAULT_DASHBOARD_PREFS.displayMode;
    let idleWindow = DEFAULT_DASHBOARD_PREFS.idleWindow;
    if (parsed.displayMode !== undefined) {
      try {
        displayMode = validateDisplayMode(parsed.displayMode);
      } catch {
        displayMode = DEFAULT_DASHBOARD_PREFS.displayMode;
      }
    }
    if (parsed.idleWindow !== undefined) {
      try {
        idleWindow = validateIdleWindow(parsed.idleWindow);
      } catch {
        idleWindow = DEFAULT_DASHBOARD_PREFS.idleWindow;
      }
    }
    return { displayMode, idleWindow };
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
 * Accepts partial updates containing `displayMode` and/or `idleWindow`,
 * merging unspecified fields with the currently persisted values.
 * @param {{ displayMode?: "simple"|"detailed", idleWindow?: string }} prefs
 * @param {string|null} [prefsPath=null]
 * @returns {{ displayMode: "simple"|"detailed", idleWindow: "2m"|"5m"|"10m"|"20m"|"30m"|"1h" }}
 */
export function writeDashboardPrefs(prefs, prefsPath = null) {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) {
    throw new TypeError("prefs must be an object containing displayMode and/or idleWindow.");
  }
  const hasDisplayMode = Object.prototype.hasOwnProperty.call(prefs, "displayMode") && prefs.displayMode !== undefined;
  const hasIdleWindow = Object.prototype.hasOwnProperty.call(prefs, "idleWindow") && prefs.idleWindow !== undefined;
  if (!hasDisplayMode && !hasIdleWindow) {
    throw new TypeError("prefs must specify at least one of displayMode or idleWindow.");
  }

  const targetPath = resolveTargetPrefsPath(prefsPath);
  const current = readDashboardPrefs(targetPath);
  const displayMode = hasDisplayMode ? validateDisplayMode(prefs.displayMode) : current.displayMode;
  const idleWindow = hasIdleWindow ? validateIdleWindow(prefs.idleWindow) : current.idleWindow;
  const normalized = { displayMode, idleWindow };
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
