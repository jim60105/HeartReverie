# Plugin core

## MODIFIED Requirements

### Requirement: Plugin discovery and loading

The server SHALL scan the built-in `plugins/` directory at startup, plus an external plugin path from the `PLUGIN_DIR` environment variable when set. The frontend SHALL discover available plugins through a `GET /api/plugins` endpoint returning manifest metadata, and frontend plugin loading SHALL be managed by a `usePlugins()` composable handling discovery, dynamic import of the `frontend.js` modules, and hook registration.

#### Scenario: Loader implementation primitives

- **WHEN** the loader's implementation is inspected
- **THEN** file system operations SHALL use `node:fs/promises` (`readdir()`, `readFile()`)
- **AND** path operations SHALL use `node:path`
- **AND** dynamic module loading SHALL use `import()`

#### Scenario: Composable absorbs initPlugins and preserves structure

- **WHEN** the `usePlugins()` composable is implemented
- **THEN** the plugin contract (`export function register(hooks)` in `frontend.js`) SHALL remain unchanged for backward compatibility with existing plugin modules
- **AND** the `initPlugins()` initialization logic SHALL move into the composable's initialization
- **AND** the existing backend plugin directory structure SHALL remain unchanged, because this refactor only affects frontend module loading

#### Scenario: Built-in plugin discovery at startup
- **WHEN** the server starts and the `plugins/` directory contains subdirectories with valid `plugin.json` manifests
- **THEN** the server SHALL load each valid plugin using those file system APIs and register it in the plugin registry

#### Scenario: External plugin path discovery
- **WHEN** the `PLUGIN_DIR` environment variable is set to a directory path containing plugin subdirectories
- **THEN** the server SHALL scan that directory using `readdir()` and load plugins from it in addition to built-in plugins

#### Scenario: Frontend plugin loading via composable
- **WHEN** the Vue application initializes and calls `usePlugins()`
- **THEN** the composable SHALL fetch the plugin list from `GET /api/plugins`, dynamically import `/plugins/<name>/frontend.js` for each plugin with a `frontendModule`, and call the `register()` function of each module as the requirement "usePlugins composable" describes, preserving the existing plugin contract

#### Scenario: Plugin contract preserved
- **WHEN** an existing plugin's `frontend.js` module exports `function register(hooks)` and the `usePlugins()` composable loads it
- **THEN** the composable SHALL call `register()` with a proxy of the `FrontendHookDispatcher` instance `frontendHooks`, maintaining full backward compatibility

#### Scenario: PLUGIN_DIR not set
- **WHEN** the `PLUGIN_DIR` environment variable is not set
- **THEN** the server SHALL load only built-in plugins from `plugins/` without error

#### Scenario: Frontend plugin discovery via API
- **WHEN** the frontend sends `GET /api/plugins`
- **THEN** the server SHALL return a JSON array of objects, each containing the plugin's `name`, `displayName`, `tags`, `hasSettings`, `settings`, `settingsUnreadable`, `hasFrontendModule`, `displayStripTags`, `frontendStyles`, `actionButtons`, and `hooks`, and `version`, `description` and `type` when the manifest declares them

#### Scenario: Plugin directory with no valid manifest
- **WHEN** a subdirectory in `plugins/` contains no `plugin.json`
- **THEN** the loader SHALL skip it without a log entry and without affecting other plugins

#### Scenario: Plugin directory with an unusable manifest
- **WHEN** the `plugin.json` of a subdirectory is no valid JSON object, or its `name` differs from the name of the directory
- **THEN** the loader SHALL log a warning and skip it without affecting other plugins
