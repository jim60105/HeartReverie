## REMOVED Requirements

### Requirement: Plugin lifecycle

**Reason**: There is no registry API that enables or disables a plugin at run time, and `GET /api/plugins` reports no such state. The setting `enabled` of a plugin does this; `plugin-settings` and `builtin-plugin-settings-coverage` describe it.

**Migration**: None. "Loading of plugins at startup" takes its place.

### Requirement: Plugin types

**Reason**: The server does not read `type`. The other fields of the manifest decide what a plugin contributes.

**Migration**: None. "Plugin type is a label" takes its place.

## MODIFIED Requirements

### Requirement: Plugin manifest format

Each plugin SHALL have a `plugin.json` manifest in its root directory with a required `name` and `displayName`. All other fields SHALL be optional, among them `version`, `description`, `type`, `tags`, `promptFragments`, `promptStripTags`, `displayStripTags`, `backendModule`, `frontendModule`, `frontendImports`, `frontendStyles`, `actionButtons`, `settingsSchema`, and `hooks`. The scenarios below specify the shape and validation of `hooks` entries.

#### Scenario: Manifest field types and defaults

- **WHEN** a manifest's fields are inspected
- **THEN** `name` SHALL be the name of the plugin directory and `displayName` a non-empty string, both required
- **AND** `version`, `description` and `type` SHALL be optional strings that `GET /api/plugins` returns as written; the loader SHALL NOT check or default them
- **AND** `promptFragments` SHALL list prompt files with the variable that each provides, `backendModule` and `frontendModule` SHALL be relative paths to one module each, `frontendImports` SHALL list the modules that the frontend module imports, and `frontendStyles` SHALL list CSS files to inject into the frontend

#### Scenario: `PluginHookDeclaration` shape

- **WHEN** a manifest's `hooks[]` array is read
- **THEN** each entry SHALL conform to the `PluginHookDeclaration` TypeScript shape:

```ts
interface PluginHookDeclaration {
  // stage can be any valid hook stage name.
  // Parallel-dispatch fields (parallel, readOnly, concurrency, dependsOn) are only meaningful
  // for stages in PARALLEL_ALLOWED; on other stages parallel:true is coerced to false.
  readonly stage: string;
  readonly priority?: number;              // suggested priority; runtime priority is set in register()
  readonly reads?: readonly string[];      // fields the handler reads (for stale-read detection)
  readonly writes?: readonly string[];     // fields the handler writes (for multi-write detection)
  readonly note?: string;                  // free-form note shown in the hook inspector tooltip

  // v1 additions — backend parallel dispatch declarations (only effective on PARALLEL_ALLOWED stages).
  readonly parallel?: boolean;             // opt in to parallel dispatch (default false)
  readonly readOnly?: boolean;             // self-declared read-only-by-contract for parallel
  readonly concurrency?: number;           // integer >= 1; min across stage's entries caps fan-out
  readonly dependsOn?: readonly string[];  // plugin names (cross-plugin within same stage)
}
```

- **AND** **the `hooks[]` array SHALL serve dual purposes**: for ALL stages it declares `reads`/`writes`/`note` annotations for the hook-inspector's conflict detection (C1 multi-write, C2 stale-read); for stages in `PARALLEL_ALLOWED = {"prompt-assembly", "post-response", "response-stream", "pre-llm-fetch"}` it additionally declares `parallel`/`readOnly`/`concurrency`/`dependsOn` for the backend parallel-dispatch system
- **AND** any valid hook stage name MAY appear in `hooks[]`, while frontend hook subscriptions are enforced at SPA boot by `FrontendHookDispatcher.finalizeBoot()` (see the `plugin-hooks` capability)

#### Scenario: hooks omission and declaration consistency

- **WHEN** the `hooks` field is omitted or supplied as `[]`
- **THEN** the plugin SHALL be treated as "undeclared" for conflict analysis and for parallel dispatch (see the `plugin-hooks` capability's "Parallel hook dispatch" requirement)
- **AND** when present and non-empty, entries MAY target any valid hook stage, and the plugin's manifest declaration set for PARALLEL_ALLOWED stages MUST match the subset of its actual `register()` calls that target PARALLEL_ALLOWED stages (see the "Hook declaration consistency check at plugin load" requirement)
- **AND** non-PARALLEL_ALLOWED entries in `hooks[]` SHALL be informational (for hook-inspector annotations) and excluded from the consistency cross-check
- **AND** the previous schema describing `hooks` as `object mapping hook stage names to handler file paths` SHALL be removed; that shape was never implemented and is replaced by the imperative `register()` + declarative-metadata pattern

#### Scenario: hooks entry validation rules

- **WHEN** the manifest validator inspects `hooks[]` entries
- **THEN** it SHALL reject an entry that lacks a `stage` field, specifies a `note` longer than 200 characters, or specifies a `reads` / `writes` member that is not a non-empty string
- **AND** it SHALL reject any `hooks[]` array containing two or more entries with the same `stage` value (one declaration per `(plugin, stage)` pair), keeping the one-handler-per-`(plugin, stage)` invariant the conflict-detector relies on
- **AND** a manifest carrying any entry whose `stage` is empty or missing SHALL be reported via `log.error` and that entry dropped; remaining well-formed entries SHALL still be processed (a single malformed entry SHALL NOT abort the plugin load by itself, but failing the consistency check downstream still can)

#### Scenario: Parallel-dispatch field constraints (v1)

- **WHEN** a `hooks[]` entry declares parallel-dispatch fields (`parallel`, `readOnly`, `concurrency`, `dependsOn`)
- **THEN** those fields SHALL only be meaningful for entries whose `stage` is in `PARALLEL_ALLOWED`; on other stages `parallel: true` SHALL be coerced to `false` with `log.warn` containing `parallel:true is only allowed for stages in PARALLEL_ALLOWED`, and Track B auto-promotion (`readOnly:true` without `parallel` → `parallel:true`) SHALL only apply to PARALLEL_ALLOWED stages (full normative semantics live in the `hook-parallel-dispatch` capability)
- **AND** `parallel: true` SHALL require `readOnly: true` on the same entry: for `prompt-assembly` and `post-response`, a missing `readOnly` SHALL coerce `parallel` to `false` with `log.warn`; for `response-stream`, it SHALL be **rejected** (`log.error`) and `parallel` SHALL be set to `false` (the plugin SHALL still load)
- **AND** `readOnly: true` with `parallel` undefined SHALL be treated as `parallel: true` (Track B default-on; `log.debug`, not warn)
- **AND** `parallel: true` with `priority < 100` SHALL trigger a `log.warn` reminding the author that parallel handlers run after all serial handlers regardless of priority
- **AND** `concurrency` SHALL be an integer `>= 1`; non-integer or `<1` values SHALL be coerced to `undefined` with `log.warn`
- **AND** `dependsOn` SHALL be an array of plugin names; after all plugins have completed loading, the manager SHALL build a per-stage `(stage, plugin)` DAG, and cycles or any unknown plugin name on a given stage SHALL cause **every** `dependsOn` declaration on that stage to be ignored (`log.error`), with that stage's parallel bucket falling back to priority-only ordering (stage-wide conservative fallback)

#### Scenario: hooks array JSON schema fragment

- **WHEN** the plugin manager validates `hooks[]` against its JSON schema fragment
- **THEN** the fragment SHALL enforce the field shape below, with the `stage` field accepting any non-empty string rather than an enum:

```json
{
  "type": "array",
  "items": {
    "type": "object",
    "required": ["stage"],
    "properties": {
      "stage": {
        "type": "string",
        "minLength": 1
      },
      "priority": { "type": "integer", "minimum": 0, "maximum": 1000 },
      "reads": { "type": "array", "items": { "type": "string", "minLength": 1 } },
      "writes": { "type": "array", "items": { "type": "string", "minLength": 1 } },
      "note": { "type": "string", "maxLength": 200 },
      "parallel": { "type": "boolean" },
      "readOnly": { "type": "boolean" },
      "concurrency": { "type": "integer", "minimum": 1 },
      "dependsOn": { "type": "array", "items": { "type": "string", "minLength": 1 }, "uniqueItems": true }
    }
  }
}
```

#### Scenario: Valid full-stack plugin manifest

- **WHEN** a plugin directory contains a `plugin.json` with `name`, `displayName`, `promptFragments`, `backendModule`, `frontendModule`, and `hooks` (as an array of declaration objects with valid `stage` values)
- **THEN** the loader SHALL parse the manifest and register the plugin with all declared capabilities

#### Scenario: Minimal prompt-only plugin manifest

- **WHEN** a plugin directory contains a `plugin.json` with only `name`, `displayName`, and `promptFragments`
- **THEN** the loader SHALL register the plugin without styles, action buttons, settings, or modules

#### Scenario: Invalid manifest missing required fields

- **WHEN** a plugin directory contains a `plugin.json` without a `name` or `displayName` field
- **THEN** the loader SHALL log a warning identifying the plugin directory and the missing field, and SHALL skip loading that plugin

#### Scenario: YAML manifest format

- **WHEN** a plugin directory contains a `plugin.yaml` but no `plugin.json`
- **THEN** the loader SHALL skip the directory like any other without a `plugin.json`

#### Scenario: Manifest declares frontendStyles

- **WHEN** a plugin directory contains a `plugin.json` with `"frontendStyles": ["styles.css"]` and the file exists within the plugin directory
- **THEN** the loader SHALL parse the manifest, record the CSS asset, and register the plugin with its declared stylesheets available for frontend injection

#### Scenario: hooks array carries reads and writes

- **WHEN** a plugin manifest contains `"hooks": [{"stage": "prompt-assembly", "priority": 50, "reads": [], "writes": ["previousContext"], "note": "Compacts older chapters"}]`
- **THEN** the manifest validator SHALL accept the field and the entry SHALL be returned by `GET /api/plugin-introspection/hooks` in the `manifestDeclarations` array

#### Scenario: hooks entry with duplicate stage is rejected

- **WHEN** a plugin manifest contains `"hooks": [{"stage": "prompt-assembly", "writes": ["foo"]}, {"stage": "prompt-assembly", "writes": ["bar"]}]`
- **THEN** the manifest validator SHALL reject the manifest and log an error identifying the duplicate `stage` value, because the one-handler-per-`(plugin, stage)` invariant is required for unambiguous conflict detection

#### Scenario: hooks entry missing stage rejected

- **WHEN** a plugin manifest contains `"hooks": [{"priority": 50, "writes": ["foo"]}]`
- **THEN** the manifest validator SHALL reject the manifest and log an error identifying the missing `stage` field

#### Scenario: hooks entry with non-PARALLEL_ALLOWED stage and parallel:true is coerced

- **WHEN** a plugin manifest contains `"hooks": [{"stage": "pre-write", "parallel": true, "readOnly": true}]` or `"hooks": [{"stage": "chapter:dom:ready", "parallel": true}]`
- **THEN** the manifest validator SHALL accept the entry (it is valid for introspection annotations)
- **AND** the validator SHALL coerce `parallel` to `false` with `log.warn` containing `parallel:true is only allowed for stages in PARALLEL_ALLOWED`
- **AND** the entry SHALL appear in `GET /api/plugins`'s `hooks` array and in the hook-inspector's `manifestDeclarations`
- **AND** the plugin SHALL proceed to load normally

#### Scenario: Plugin with settingsSchema is discovered

- **WHEN** the plugin manager loads a plugin whose manifest contains a valid `settingsSchema` object
- **THEN** the plugin SHALL be flagged as having settings, and `GET /api/plugins` SHALL include `hasSettings: true` in that plugin's metadata

#### Scenario: Plugin without settingsSchema has no settings endpoints

- **WHEN** a client requests `GET /api/plugins/no-settings-plugin/settings`
- **THEN** the server SHALL respond with 404

#### Scenario: Plugin backend module registers custom routes

- **WHEN** a plugin's backend module exports a `registerRoutes(app, basePath)` function
- **THEN** the plugin manager SHALL call it during plugin loading, mounting routes at `/api/plugins/<pluginName>/`

#### Scenario: GET /api/plugins exposes hooks declarations

- **WHEN** a client requests `GET /api/plugins` and a plugin's manifest contains a non-empty `hooks` array
- **THEN** that plugin's entry in the response SHALL include the `hooks` array verbatim (including the v1-added `parallel`, `readOnly`, `concurrency`, and `dependsOn` fields when present) so the frontend can correlate manifest declarations with `frontendHooks.introspect()` results

#### Scenario: `HandlerIntrospection` includes `parallel` field

- **WHEN** a client calls `HookDispatcher.introspect()` on a stage with registered handlers
- **THEN** each `HandlerIntrospection` entry SHALL include a `parallel: boolean` field indicating whether the handler runs in the parallel bucket (`true`) or the serial bucket (`false`)

#### Scenario: parallel:true on a non-allowed stage is coerced

- **WHEN** a manifest declares `hooks: [{ stage: "pre-write", parallel: true, readOnly: true }]`
- **THEN** the validator SHALL coerce `parallel` to `false` with `log.warn` containing `parallel:true is only allowed for stages in PARALLEL_ALLOWED`
- **AND** the entry SHALL be accepted for introspection annotations (reads/writes/note are preserved)
- **AND** no parallel dispatch SHALL occur for that stage

#### Scenario: parallel:true without readOnly:true is coerced on prompt-assembly and post-response

- **WHEN** a manifest declares `hooks: [{ stage: "post-response", parallel: true }]` (no `readOnly`)
- **THEN** the validator SHALL coerce the entry to `parallel: false` and emit `log.warn` containing the phrase `parallel:true requires readOnly:true`

#### Scenario: parallel:true without readOnly:true on response-stream is rejected

- **WHEN** a manifest declares `hooks: [{ stage: "response-stream", parallel: true }]` (no `readOnly`)
- **THEN** the validator SHALL emit `log.error` containing the phrase `response-stream + parallel:true requires readOnly:true` and SHALL drop the parallel flag (the entry registers as `parallel: false`)
- **AND** the plugin SHALL still load successfully

#### Scenario: readOnly:true without parallel is auto-promoted (Track B)

- **WHEN** a manifest declares `hooks: [{ stage: "post-response", readOnly: true }]`
- **THEN** the validator SHALL record the entry with effective `parallel: true` (Track B default-on)
- **AND** the validator SHALL NOT emit a `log.warn` for this auto-promotion (a `log.debug` is sufficient)

#### Scenario: parallel:true with priority < 100 triggers a warn

- **WHEN** a manifest declares `hooks: [{ stage: "post-response", parallel: true, readOnly: true, priority: 50 }]`
- **THEN** the validator SHALL emit `log.warn` containing the phrase `parallel handlers run after all serial handlers regardless of priority`
- **AND** the entry SHALL still be registered with `parallel: true` (the warn is advisory)

#### Scenario: concurrency:0 is coerced to undefined

- **WHEN** a manifest declares `hooks: [{ stage: "post-response", parallel: true, readOnly: true, concurrency: 0 }]`
- **THEN** the validator SHALL coerce `concurrency` to `undefined` and emit `log.warn` naming the plugin, stage, and rejected value
- **AND** the entry SHALL still register with `parallel: true`

#### Scenario: dependsOn cycle across plugins triggers stage-wide priority-only fallback

- **GIVEN** plugin `a` declares `hooks: [{ stage: "post-response", parallel: true, readOnly: true, dependsOn: ["b"] }]`, plugin `b` declares `hooks: [{ stage: "post-response", parallel: true, readOnly: true, dependsOn: ["a"] }]`, and plugin `c` declares `hooks: [{ stage: "post-response", parallel: true, readOnly: true, dependsOn: ["a"] }]` (well-formed edge)
- **WHEN** all plugins have finished loading and the manager finalises the dependency graph
- **THEN** the manager SHALL emit `log.error` identifying the cycle between `a` and `b`
- **AND** **every** `dependsOn` declaration on `post-response` (including `c`'s well-formed `c → a` edge) SHALL be ignored
- **AND** all three entries SHALL continue to register with `parallel: true` (the parallel flag is retained; only the dependency edges are dropped)
- **AND** dispatch ordering for `post-response`'s parallel bucket SHALL fall back to priority-asc only

#### Scenario: dependsOn referencing an unknown plugin triggers stage-wide priority-only fallback

- **GIVEN** plugin `a` declares `dependsOn: ["ghost"]` (no plugin `ghost` exists), and plugin `c` on the same stage declares a well-formed `dependsOn: ["b"]`
- **WHEN** the manager finalises the dependency graph
- **THEN** the manager SHALL emit `log.error` identifying plugin `a` and the unknown name `ghost`
- **AND** **every** `dependsOn` declaration for that stage (including `c → b`) SHALL be ignored
- **AND** all affected entries SHALL retain `parallel` / `readOnly`; the stage's parallel bucket SHALL run in priority-asc order only

#### Scenario: Frontend stage name in hooks[] is accepted for introspection

- **WHEN** a manifest declares `hooks: [{ stage: "chapter:dom:ready", reads: ["container"], note: "Annotates DOM nodes" }]` or `hooks: [{ stage: "chapter:dom:ready", parallel: true, readOnly: true }]`
- **THEN** the manifest validator SHALL accept the entry for introspection annotations (reads/writes/note are available to the hook-inspector)
- **AND** if `parallel: true` is present, it SHALL be coerced to `false` with `log.warn` (since `chapter:dom:ready` is not in PARALLEL_ALLOWED)
- **AND** the plugin's frontend hook subscription (if any) continues to be enforced at SPA boot by `FrontendHookDispatcher.finalizeBoot()`

### Requirement: Plugin discovery and loading

The server SHALL scan the built-in `plugins/` directory at startup, plus an external plugin path from the `PLUGIN_DIR` environment variable when set. The frontend SHALL discover available plugins through a `GET /api/plugins` endpoint returning manifest metadata, and frontend plugin loading SHALL be managed by a `usePlugins()` composable handling discovery, dynamic import of `frontend.js` modules, and hook registration.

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
- **THEN** the composable SHALL fetch the plugin list from `GET /api/plugins`, dynamically import the frontend module of each plugin that has one, and call `register(frontendHooks)` for each module, preserving the existing plugin contract

#### Scenario: Plugin contract preserved
- **WHEN** an existing plugin's `frontend.js` module exports `function register(hooks)` and the `usePlugins()` composable loads it
- **THEN** the composable SHALL call `register(frontendHooks)` with the `FrontendHookDispatcher` instance, maintaining full backward compatibility

#### Scenario: PLUGIN_DIR not set
- **WHEN** the `PLUGIN_DIR` environment variable is not set
- **THEN** the server SHALL load only built-in plugins from `plugins/` without error

#### Scenario: Frontend plugin discovery via API
- **WHEN** the frontend sends `GET /api/plugins`
- **THEN** the server SHALL return a JSON array of objects, each containing the plugin's `name`, `displayName`, `version`, `description`, `type`, `tags`, `hasSettings`, `settings`, `hasFrontendModule`, `displayStripTags`, `frontendStyles`, `actionButtons`, and `hooks`

#### Scenario: Plugin directory with no valid manifest
- **WHEN** a subdirectory in `plugins/` contains no `plugin.json`
- **THEN** the loader SHALL skip it without a log entry and without affecting other plugins

#### Scenario: Plugin directory with an unusable manifest
- **WHEN** the `plugin.json` of a subdirectory is no valid JSON object, or its `name` differs from the name of the directory
- **THEN** the loader SHALL log a warning and skip it without affecting other plugins

### Requirement: Plugin manifest declares a human-readable displayName

Each plugin's `plugin.json` manifest SHALL include a required `displayName` field: a non-empty string serving as a short, human-readable label for the reader UI. The loader SHALL reject and skip any manifest whose `displayName` is missing, not a `string`, or empty after `String.prototype.trim()`, emitting a `log.warn`; the rejected plugin SHALL NOT appear in the registry or `GET /api/plugins` and SHALL have no backend hooks or routes registered.

#### Scenario: displayName purpose and distinctness

- **WHEN** the `displayName` field is used
- **THEN** its value SHALL be a short, human-readable label for reader UI surfaces such as sidebar navigation, drawer menus, and future plugin pickers
- **AND** it SHALL be distinct from `name` (the kebab-case slug, URL parameter, settings-storage key, and impersonation-guard match against the plugin directory name) and from `description` (a paragraph-shaped blurb)

#### Scenario: displayName rejection details and schema limits

- **WHEN** the manifest loader (`writer/lib/plugin-loader-manifest.ts::parseManifestFile`) rejects a manifest
- **THEN** the `log.warn` (consistent with the existing missing-`name` rejection log) SHALL identify the plugin directory path and the reason
- **AND** the validator SHALL NOT impose an upper length bound, a character-class constraint (no zh-TW-only check), or a uniqueness check across plugins
- **AND** cosmetic concerns (truncation, duplicate labels) SHALL be surfaced through UI styling and operator review, not the schema
- **AND** the TypeScript `PluginManifest` interface in `writer/types/plugin.ts` SHALL declare `displayName` as a required (non-optional) `readonly string` property

#### Scenario: Manifest with non-empty displayName loads successfully

- **WHEN** a plugin directory contains a `plugin.json` whose `name` matches the directory and whose `displayName` is a non-empty string after trim (e.g. `"displayName": "章節書籤"`)
- **THEN** the loader SHALL parse the manifest, retain the `displayName` value verbatim on the in-memory plugin record, and register the plugin
- **AND** `pluginManager.getPlugins()` SHALL include this plugin in its result

#### Scenario: Manifest missing displayName is rejected

- **WHEN** a plugin directory contains a `plugin.json` with a valid `name` field but no `displayName` field
- **THEN** the loader SHALL emit a `log.warn` identifying the plugin directory and the missing `displayName` field
- **AND** the loader SHALL return `null` from `parseManifestFile`, causing the plugin to be skipped
- **AND** the plugin SHALL NOT appear in `pluginManager.getPlugins()` or in `GET /api/plugins`

#### Scenario: Manifest with non-string displayName is rejected

- **WHEN** a plugin directory contains a `plugin.json` whose `displayName` is not a string (e.g. `"displayName": 123`, `"displayName": null`, `"displayName": ["章節書籤"]`, or `"displayName": { "zh-TW": "章節書籤" }`)
- **THEN** the loader SHALL emit a `log.warn` identifying the plugin directory and reject the manifest
- **AND** the plugin SHALL NOT be loaded

#### Scenario: Manifest with empty or whitespace-only displayName is rejected

- **WHEN** a plugin directory contains a `plugin.json` whose `displayName` is `""`, `"   "`, `"\t"`, or any string whose `trim()` length is 0
- **THEN** the loader SHALL emit a `log.warn` identifying the plugin directory and reject the manifest
- **AND** the plugin SHALL NOT be loaded

#### Scenario: displayName is not coerced from the slug

- **WHEN** the loader processes any manifest, regardless of whether the `name` slug would form a plausible human-readable string
- **THEN** the loader SHALL NOT synthesise a `displayName` value from `name`, `description`, or any other field as a fallback
- **AND** the only path to a loaded plugin SHALL be an explicit, valid `displayName` field present in the manifest itself

#### Scenario: displayName accepts arbitrary scripts and punctuation

- **WHEN** a plugin manifest sets `displayName` to a value containing CJK characters, Latin characters, emoji, punctuation, or any mix thereof (e.g. `"章節書籤"`, `"SD WebUI 圖像生成"`, `"OpenRouter"`, `"🪝 Hook Inspector Logger"`)
- **THEN** the loader SHALL accept the value verbatim
- **AND** the validator SHALL NOT impose a script, length, or uniqueness constraint at this layer

### Requirement: usePlugins composable

The `usePlugins()` composable SHALL manage the frontend plugins and share one state among all components. It SHALL expose the refs `plugins`, `pluginsReady` and `pluginsSettled` and the functions `initPlugins()`, `applyDisplayStrip()` and `getPluginSettingsSync()`. `initPlugins()` SHALL fetch `GET /api/plugins`, dynamically import the module of each plugin that has one, and call its `register()` with the dispatcher `frontendHooks` from `reader-src/src/lib/plugin-hooks.ts`.

#### Scenario: Composable initializes plugins on first use
- **WHEN** `initPlugins()` is called for the first time
- **THEN** it SHALL fetch the plugin list, dynamically import the frontend modules, and call `register(frontendHooks)` for each
- **AND** `plugins` SHALL then contain the list of loaded plugins, and `pluginsReady` and `pluginsSettled` SHALL change as the requirement "Plugin readiness signals" of `plugin-hooks` describes

#### Scenario: Subsequent calls return shared state
- **WHEN** `usePlugins()` is called from multiple components
- **THEN** all components SHALL receive the same reactive refs, and a further `initPlugins()` SHALL NOT load the plugins again

#### Scenario: Plugin loading error does not crash app
- **WHEN** a plugin's `frontend.js` module fails to import or its `register()` throws
- **THEN** the composable SHALL log the error and continue loading remaining plugins

## ADDED Requirements

### Requirement: Loading of plugins at startup

The server SHALL load every plugin with a valid manifest at startup, and its hook handlers SHALL stay registered until the process ends. A plugin whose backend module cannot be loaded SHALL be removed from the registry together with everything that it had registered.

#### Scenario: Plugin with a backend module
- **WHEN** the server starts and the `register()` function of a plugin returns without an error
- **THEN** the hook handlers that it registered SHALL be active

#### Scenario: Backend module fails
- **WHEN** the backend module of a plugin throws while it is imported or while its `register()` runs
- **THEN** the server SHALL log the error and continue loading the other plugins
- **AND** `GET /api/plugins` SHALL NOT contain the plugin, and none of its hook handlers SHALL run

### Requirement: Plugin type is a label

The optional manifest field `type` SHALL be a label for people, with `full-stack`, `prompt-only`, `frontend-only` and `hook-only` as the usual values. The fields that a manifest declares SHALL decide what the plugin contributes, whatever its `type` says.

#### Scenario: Type and fields disagree
- **WHEN** a manifest has `type: "prompt-only"` and also declares a `frontendModule`
- **THEN** the server SHALL serve the frontend module
