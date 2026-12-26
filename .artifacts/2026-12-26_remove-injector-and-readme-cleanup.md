# Plan: Remove Electron App Injector & Reorganize README

## Goal
1. Completely remove all injector support that patches Antigravity's `app.asar` (`injector/` directory, CLI injector commands/flags, npm scripts, package file entry, audit-gate entries, tests, and stale comments/docs), enforcing zero legacy aliases or fallbacks.
2. Rewrite `README.md` into a concise, organized, scannable, end-user-friendly document without giant walls of text or references to removed functionality.

## Files to Delete
- `injector/install.js`
- `injector/status-bar.js`
- `injector/uninstall.js`
- `tests/test_injector_offset.js`

## Files to Modify
- `bin/cli.js` — remove injector imports, `ESSENTIAL_DIRS` entry (`"injector"`), `install-injector` / `uninstall-injector` commands, `--dry-run` / `--path` flags, help text entries, and command handlers.
- `package.json` — remove `install-injector` / `uninstall-injector` scripts, remove `"injector"` from `files`, update `description` to remove status-bar pill mention.
- `lib/telemetry-server.js` — remove stale JSDoc reference to the injected in-app status-bar widget.
- `scripts/audit-gate.js` — remove `injector/*` entries from `REQUIRED_FILES`.
- `tests/run-all.js` — remove `test_injector_offset.js` import, header mention, and Suite 5 execution block.
- `tests/test_cli.js` — remove injector imports, `dryRun`/`path` argument assertions, and injector dry-run test; add negative-path check confirming removed commands/flags exit with code 1.
- `README.md` — reorganize into clear, scannable sections (Features, Installation, CLI Commands, Dashboard Overview, On-Demand Agent Status, Project Structure, Verification & Testing), preserving the screenshot image and removing all injector/status-bar references and run-on paragraphs.
- `CHANGELOG.md` — remove historical mentions of the removed injector / status-bar pill from the `[1.0.0]` entry so documentation reflects the current product cleanly.

## Edge Cases & Safety
- Confirm `sidecars/dashboard/server.mjs` and `index.html` `/preload.js` routes are left intact (they belong to the native sidecar preload bridge, not the injector).
- Confirm `lib/cli-cleanup.js` and `tests/test_cli_migration.js` / `tests/test_cli_symlinks.js` dynamically consume `ESSENTIAL_DIRS` and require no injector-specific edits.
- Verify zero leftover references to `injector`, `install-injector`, `uninstall-injector`, `status-bar`, `app.asar`, or `token_tracker_backup` across source, tests, scripts, and docs.
- Verify `parseCliArgs` and CLI execution reject `install-injector`, `uninstall-injector`, `--dry-run`, and `--path` cleanly (exit code 1).
- Do not modify `package.json` version unless requested; keep `package.json` and `plugin.json` versions aligned at `1.6.2`.

## Verification Strategy
1. Run `npm test` and redirect stdout/stderr to `Logs/test-results.log`.
2. Run `node scripts/audit-gate.js` (and `-f` on modified files) and save output to `Logs/audit-gate.log`.
3. Run a repo-wide search for `injector`, `app.asar`, `status-bar`, `install-injector`, `uninstall-injector`, `agentSidePanelInputBox`, and `token_tracker_backup` (excluding `.artifacts/`, `Logs/`, `.git/`, `node_modules/`).
4. Write review artifact (`.artifacts/2026-12-26_remove-injector-and-readme-cleanup-review.md`) and summary artifact (`.artifacts/2026-12-26_remove-injector-and-readme-cleanup-summary.md`).
