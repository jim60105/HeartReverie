# Plugin Core

## Purpose

Plugin manifest format, loader, registry, and lifecycle management for extending the story system with modular capabilities.

## Requirements

### Requirement: Plugin manifest format

Each plugin SHALL have a `plugin.json` manifest in its root directory with a required `name` and `displayName`. All other fields SHALL be optional, among them `version`, `description`, `type`, `tags`, `parameters`, `promptFragments`, `promptStripTags`, `displayStripTags`, `backendModule`, `frontendModule`, `frontendImports`, `frontendStyles`, `actionButtons`, `settingsSchema`, and `hooks`. The scenarios below specify the shape and validation of `hooks` entries.

#### Scenario: Manifest field types and defaults

- **WHEN** a manifest's fields are inspected
- **THEN** `name` SHALL be the name of the plugin directory and `displayName` a non-empty string, both required
- **AND** `version`, `description` and `type` SHALL be optional strings that `GET /api/plugins` returns as written; the loader SHALL NOT check or default them
- **AND** `promptFragments` SHALL list prompt files, each with an optional `variable` that it provides, `backendModule` and `frontendModule` SHALL be relative paths to one module each (the reader imports the frontend module only from `frontend.js`), `frontendImports` SHALL list the modules that the frontend module imports, and `frontendStyles` SHALL list CSS files to inject into the frontend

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
- **AND** any stage name except `strip-tags` MAY appear in `hooks[]`, while frontend hook subscriptions are enforced at SPA boot by `FrontendHookDispatcher.finalizeBoot()` (see the `plugin-hooks` capability)

#### Scenario: hooks omission and declaration consistency

- **WHEN** the `hooks` field is omitted or supplied as `[]`
- **THEN** the plugin SHALL be treated as "undeclared" for conflict analysis and for parallel dispatch (see the requirement "Parallel hook dispatch (opt-in + readOnly default-on, backend-only)" of `hook-parallel-dispatch`)
- **AND** when the field is present, entries MAY target any stage except `strip-tags`, and, even for `[]`, the plugin's manifest declaration set for PARALLEL_ALLOWED stages MUST match the subset of its actual `register()` calls that target PARALLEL_ALLOWED stages (see the "Declared hooks match the registered handlers" requirement)
- **AND** non-PARALLEL_ALLOWED entries in `hooks[]` SHALL be informational (for hook-inspector annotations) and excluded from the consistency cross-check
- **AND** the previous schema describing `hooks` as `object mapping hook stage names to handler file paths` SHALL be removed; that shape was never implemented and is replaced by the imperative `register()` + declarative-metadata pattern

#### Scenario: hooks entry validation rules

- **WHEN** an entry of `hooks[]` lacks a non-empty `stage`, declares `strip-tags`, repeats the `stage` of another entry, has a `note` longer than 200 characters, or has a field of another type than in `PluginHookDeclaration`
- **THEN** the loader SHALL log an error and SHALL NOT load the plugin, even when the other entries are correct

#### Scenario: Parallel-dispatch field constraints (v1)

- **WHEN** a `hooks[]` entry declares parallel-dispatch fields (`parallel`, `readOnly`, `concurrency`, `dependsOn`)
- **THEN** those fields SHALL only be meaningful for entries whose `stage` is in `PARALLEL_ALLOWED`; on other stages `parallel: true` SHALL be coerced to `false` with `log.warn` containing `parallel:true is only allowed for stages in PARALLEL_ALLOWED`, and Track B auto-promotion (`readOnly:true` without `parallel` → `parallel:true`) SHALL only apply to PARALLEL_ALLOWED stages (full normative semantics live in the `hook-parallel-dispatch` capability)
- **AND** `parallel: true` SHALL require `readOnly: true` on the same entry: for `prompt-assembly`, `post-response` and `pre-llm-fetch`, a missing `readOnly` SHALL coerce `parallel` to `false` with `log.warn`; for `response-stream`, it SHALL be **rejected** (`log.error`) and `parallel` SHALL be set to `false` (the plugin SHALL still load)
- **AND** `readOnly: true` with `parallel` undefined SHALL be treated as `parallel: true` (Track B default-on; `log.debug`, not warn)
- **AND** `parallel: true` with `priority < 100` SHALL trigger a `log.warn` reminding the author that parallel handlers run after all serial handlers regardless of priority
- **AND** `concurrency` SHALL be an integer `>= 1`; non-integer or `<1` values SHALL be coerced to `undefined` with `log.warn`
- **AND** `dependsOn` SHALL be an array of plugin names; after all plugins have completed loading, the manager SHALL build a per-stage `(stage, plugin)` DAG, and cycles or any unknown plugin name on a given stage SHALL cause **every** `dependsOn` declaration on that stage to be ignored (`log.error`), with that stage's parallel bucket falling back to priority-only ordering (stage-wide conservative fallback)

#### Scenario: hooks array JSON schema fragment

- **WHEN** a plugin author writes `hooks[]`
- **THEN** the loader SHALL accept entries of the shape below, except that it refuses the stage `strip-tags` and a second entry for the same stage; the `stage` field takes any other non-empty string rather than an enum
- **AND** an invalid `concurrency` number SHALL be dropped with a warning instead of refusing the plugin:

```json
{
  "type": "array",
  "items": {
    "type": "object",
    "required": ["stage"],
    "properties": {
      "stage": { "type": "string", "minLength": 1 },
      "priority": { "type": "number" },
      "reads": { "type": "array", "items": { "type": "string" } },
      "writes": { "type": "array", "items": { "type": "string" } },
      "note": { "type": "string", "maxLength": 200 },
      "parallel": { "type": "boolean" },
      "readOnly": { "type": "boolean" },
      "concurrency": { "type": "integer", "minimum": 1 },
      "dependsOn": { "type": "array", "items": { "type": "string" } }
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

- **WHEN** a plugin's backend module exports a `registerRoutes(context)` function
- **THEN** the server SHALL call it once while it creates the application, with the Hono instance as `context.app` and `/api/plugins/<pluginName>` as `context.basePath`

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

### Requirement: `hooks.register()` options-object overload

The plugin context's `hooks.register()` SHALL accept a third `priorityOrOptions` argument of type `number | RegisterOptions | undefined`. Only `priority` and `dependsOn` of the options SHALL count; `dependsOn` SHALL be unioned with the list in the manifest. `parallel`, `readOnly` and `concurrency` SHALL come from the `hooks[]` entry of the manifest for this stage, so that the hook inspector and the checks at load time see them; in the options they SHALL have no effect.

#### Scenario: register signature

- **WHEN** the plugin context's `hooks.register()` signature is inspected
- **THEN** it SHALL be:

```ts
type RegisterOptions = {
  priority?: number;                  // default 100
  parallel?: boolean;                 // no effect here; HookDispatcher.register() uses the same type
  readOnly?: boolean;                 // no effect here; HookDispatcher.register() uses the same type
  dependsOn?: readonly string[];      // unioned with the manifest entry's `dependsOn` (never replaces)
};

function register(
  stage: HookStage,
  handler: HookHandler,
  priorityOrOptions?: number | RegisterOptions,
): void;
```

#### Scenario: Third-argument semantics

- **WHEN** the dispatcher processes the third argument
- **THEN** `undefined` SHALL be equivalent to `{ priority: 100 }`
- **AND** a `number` SHALL be equivalent to `{ priority: number }`
- **AND** a `priority` in the manifest entry SHALL be informational and SHALL NOT replace a missing one
- **AND** `dependsOn` SHALL order only the handlers in the parallel bucket

#### Scenario: number form is equivalent to today's register API

- **GIVEN** a plugin calls `ctx.hooks.register("post-response", handler, 50)`
- **WHEN** the plugin manager wraps the registration
- **THEN** the resulting `HandlerEntry` SHALL have `priority: 50` and SHALL otherwise inherit `parallel` / `readOnly` / `dependsOn` from the manifest `hooks[]` entry (if any)
- **AND** dispatch behaviour SHALL be byte-identical to the legacy implementation when no manifest `hooks[]` entry exists

#### Scenario: Options object overrides manifest parallel default

- **GIVEN** the manifest declares `hooks: [{ stage: "post-response", readOnly: true }]` (Track B → effective `parallel: true`)
- **AND** the plugin calls `ctx.hooks.register("post-response", handler, { parallel: false })`
- **WHEN** the handler is dispatched
- **THEN** the handler SHALL run in the parallel bucket, because the option `parallel: false` has no effect; the manifest entry needs `parallel: false` for that

#### Scenario: Options object dependsOn is unioned with manifest dependsOn

- **GIVEN** the manifest entry declares `dependsOn: ["b"]` for stage `post-response`
- **AND** the plugin calls `ctx.hooks.register("post-response", handler, { parallel: true, readOnly: true, dependsOn: ["c"] })`
- **WHEN** the dependency graph is built
- **THEN** the resulting `HandlerEntry.dependsOn` SHALL be the set `{"b", "c"}`

#### Scenario: Options-object violation of allowlist coerces parallel:false

- **GIVEN** the plugin calls `ctx.hooks.register("pre-write", handler, { parallel: true, readOnly: true })`
- **WHEN** `register()` processes the options
- **THEN** it SHALL ignore both fields without a log entry
- **AND** the resulting `HandlerEntry` SHALL have `parallel: false`

#### Scenario: Options-object violation on response-stream rejects (not coerces)

- **GIVEN** a plugin without `hooks` in its manifest calls `ctx.hooks.register("response-stream", handler, { parallel: true })` (no `readOnly`)
- **WHEN** `register()` processes the options
- **THEN** it SHALL ignore the field without a log entry
- **AND** the resulting `HandlerEntry` SHALL have `parallel: false`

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

### Requirement: Built-in vs external plugins

Built-in plugins SHALL ship with the project in the `plugins/` directory. External plugins SHALL be loaded from the path specified by the `PLUGIN_DIR` environment variable. Both built-in and external plugins SHALL use an identical manifest format and registration process. Built-in plugins SHALL be loaded before external plugins to establish baseline functionality.

#### Scenario: Built-in plugins load first
- **WHEN** both built-in and external plugins are present
- **THEN** built-in plugins from `plugins/` SHALL be loaded and registered before external plugins from `PLUGIN_DIR`

#### Scenario: External plugin extends functionality
- **WHEN** an external plugin at `PLUGIN_DIR` has a valid manifest
- **THEN** it SHALL be loaded and registered using the same process as built-in plugins

#### Scenario: External plugin depends on built-in plugin
- **WHEN** a `hooks[]` entry of an external plugin for a parallel stage names a built-in plugin in `dependsOn`, and both handlers are in the parallel bucket
- **THEN** the handler of the built-in plugin SHALL run first; a manifest has no field for dependencies between whole plugins

### Requirement: Plugin isolation

Plugins SHALL NOT modify global state directly and SHALL interact with the system exclusively through the hook system and registry API. Plugin frontend scripts SHALL load as ES modules with their own scope — standard ES modules, not Vue components, preserving the existing `register(hooks)` contract — and plugin prompt fragments SHALL reach the prompt as template variables rather than by directly modifying the system prompt template.

#### Scenario: Plugin uses hook system for interaction
- **WHEN** a plugin needs to contribute to prompt assembly
- **THEN** it SHALL declare `promptFragments`, export `getDynamicVariables()`, or register a `prompt-assembly` hook handler that changes `previousContext`, rather than directly modifying template files

#### Scenario: Plugin frontend scripts are scoped
- **WHEN** a plugin's frontend scripts are loaded by the `usePlugins()` composable
- **THEN** they SHALL be loaded as ES modules via dynamic `import()` and SHALL NOT pollute the global `window` namespace with unexported variables

#### Scenario: Plugin cannot directly modify registry internals
- **WHEN** a plugin attempts to modify another plugin's state
- **THEN** it SHALL only be able to do so through the registry's public API methods, not by direct object mutation

### Requirement: Strip tag pattern support

The system SHALL support both plain tag names and regex pattern strings of the form `/pattern/flags` in the `promptStripTags` and `displayStripTags` manifest fields. Both fields SHALL follow the same rules: the flags `i`, `m` and `s` apply only to the pattern that declares them, `g` is optional because every match is removed, and an entry that cannot be used is skipped with a warning. The frontend SHALL also skip a `displayStripTags` pattern that takes too long to match.

#### Scenario: Plain tag name (existing behavior)
- **WHEN** a `promptStripTags` entry is a plain string (no leading `/`)
- **THEN** the system SHALL remove every `<tagName>…</tagName>` block, whatever the letter case of the tag

#### Scenario: Regex pattern string
- **WHEN** a `promptStripTags` entry starts with `/` (e.g., `"/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"`)
- **THEN** the system SHALL remove every match of the pattern between the first and the last `/`
- **AND** a block written as `<Task …>…</Task>` SHALL stay, because the pattern has no `i` flag

#### Scenario: Flags apply only to their own pattern
- **WHEN** one entry is `"/<a>.*?<\\/a>/i"` and another is `"/<b>.*?<\\/b>/s"`
- **THEN** `<A>x</A>` and a `<b>` block that spans lines SHALL be removed
- **AND** `<B>x</B>` and an `<a>` block that spans lines SHALL stay

#### Scenario: Back-references
- **WHEN** `"/(?<tag>P|Q)-\\k<tag>/"` and `"/(?<tag>R|S)-\\k<tag>/"` are entries of `promptStripTags`
- **THEN** `P-P` and `R-R` SHALL be removed, and `P-Q` SHALL stay
- **AND** an entry in either field with a numbered back-reference such as `\\1` SHALL be skipped with a warning, because the server joins all patterns into one
- **AND** an entry in either field that uses `\\k<name>` without a group of that name SHALL be skipped with a warning, and the remaining entries SHALL still work

#### Scenario: Invalid regex pattern
- **WHEN** an entry has an empty pattern, invalid regex syntax, a repeated flag, or a flag other than `g`, `i`, `m` and `s`
- **THEN** the system SHALL log a warning, skip the entry and process the remaining entries

#### Scenario: applyDisplayStrip typed function
- **WHEN** `applyDisplayStrip()` is called from a Vue component or composable
- **THEN** the function SHALL accept the text as a `string` and return the stripped text as a `string`

### Requirement: usePlugins composable

The `usePlugins()` composable SHALL manage the frontend plugins and share one state among all components. It SHALL expose the refs `plugins`, `pluginsReady` and `pluginsSettled` and the functions `initPlugins()`, `applyDisplayStrip()` and `getPluginSettingsSync()`. `initPlugins()` SHALL load the plugins and let them register their handlers on the dispatcher `frontendHooks` from `reader-src/src/lib/plugin-hooks.ts`.

#### Scenario: Composable initializes plugins on first use
- **WHEN** `initPlugins()` is called for the first time
- **THEN** it SHALL fetch `GET /api/plugins`, dynamically import `/plugins/<name>/frontend.js` for each plugin with a `frontendModule`, and call `register(hooks, { getSettings, notify })` of each module
- **AND** `hooks` SHALL be a proxy of `frontendHooks` that records the plugin as the origin of its handlers
- **AND** `plugins` SHALL then contain the list of loaded plugins, and `pluginsReady` and `pluginsSettled` SHALL change as the requirement "Plugin readiness signals" of `plugin-hooks` describes

#### Scenario: Subsequent calls return shared state
- **WHEN** `usePlugins()` is called from multiple components
- **THEN** all components SHALL receive the same reactive refs, and a further `initPlugins()` SHALL NOT load the plugins again

#### Scenario: Plugin loading error does not crash app
- **WHEN** a plugin's `frontend.js` module fails to import or its `register()` throws
- **THEN** the composable SHALL log the error and continue loading remaining plugins

### Requirement: Frontend module serving

The plugin routes SHALL serve frontend modules for registered plugins at `/plugins/${name}/${path}`. Additionally, the plugin routes SHALL serve shared utility modules from the `_shared` directory at `/plugins/_shared/*`, restricted to `.js` files with path containment enforcement. The shared module route SHALL be registered alongside plugin frontend module routes in `registerPluginRoutes()`.

#### Scenario: Serve plugin frontend module
- **WHEN** a registered plugin declares a `frontendModule` in its manifest
- **THEN** the server SHALL create a route at `/plugins/${plugin.name}/${routePath}` serving the module file with `Content-Type: application/javascript`

#### Scenario: Serve shared utility module
- **WHEN** the `_shared` directory exists under the built-in plugins directory
- **THEN** the server SHALL register a wildcard route at `/plugins/_shared/:path{.+}` serving `.js` files from that directory

#### Scenario: Containment check for shared modules
- **WHEN** a request to `/plugins/_shared/*` resolves to a path outside the `_shared` directory
- **THEN** the server SHALL respond with 404 and NOT serve the file

### Requirement: Plugin manifest action buttons field

Plugin manifests SHALL accept an optional `actionButtons` field (default `[]`) holding `ActionButtonDescriptor` objects, each requiring a unique kebab-case `id` matching `^[a-z0-9-]+$` and `label` (non-empty, 1..40 characters), plus optional `icon`, `tooltip`, `priority`, and `visibleWhen` fields. Invalid entries SHALL be dropped individually with a logged warning while the rest of the plugin still loads, and duplicate `id` values within one plugin's array SHALL keep the first occurrence.

#### Scenario: ActionButtonDescriptor field constraints

- **WHEN** an `actionButtons` descriptor is validated
- **THEN** `label` SHALL be non-empty with 1..40 characters after trim
- **AND** `icon` SHALL be a short emoji or symbol prefix
- **AND** `tooltip` SHALL be a string of up to 200 characters
- **AND** `priority` SHALL be a finite number defaulting to 100, with lower values rendering first
- **AND** `visibleWhen` SHALL be one of the literal strings `"last-chapter-backend"` or `"backend-only"`, defaulting to `"last-chapter-backend"`

#### Scenario: Manifest declares actionButtons
- **WHEN** a plugin directory contains a `plugin.json` with `"actionButtons": [{ "id": "recompute-state", "label": "🧮 重算狀態" }]`
- **THEN** the loader SHALL parse the manifest, record the descriptor with defaults filled (`priority: 100`, `visibleWhen: "last-chapter-backend"`), and surface the descriptor on the plugin record so the `GET /api/plugins` payload includes it

#### Scenario: Manifest omits actionButtons
- **WHEN** a plugin directory contains a `plugin.json` without an `actionButtons` field
- **THEN** the loader SHALL default `actionButtons` to `[]` on the parsed plugin record and `GET /api/plugins` SHALL serialise `"actionButtons": []` for that plugin

#### Scenario: Invalid actionButtons entry is dropped per-entry
- **WHEN** a plugin's `actionButtons` array contains one valid entry and one entry whose `id` violates the kebab-case regex
- **THEN** the loader SHALL register the valid entry, drop the invalid one with a logged warning, and continue loading the rest of the plugin

#### Scenario: Duplicate id within actionButtons
- **WHEN** a plugin's `actionButtons` array declares two entries with the same `id`
- **THEN** the loader SHALL register only the first occurrence, drop subsequent duplicates, and log a warning

#### Scenario: Unknown visibleWhen value rejected
- **WHEN** an `actionButtons` entry sets `"visibleWhen": "always"` or any other value outside the v1 enum
- **THEN** the loader SHALL drop that entry with a warning and SHALL NOT default it silently to a different value

### Requirement: Plugin route registration

The plugin system SHALL allow backend modules to register custom HTTP routes by exporting a `registerRoutes(context: PluginRouteContext)` function. Routes MUST be registered as `ctx.app.<method>(\`${ctx.basePath}/<path>\`, handler)` so they stay under the `/api/plugins/<name>/` namespace prefix and inherit the global passphrase middleware the core applies to all `/api/*` routes except explicitly exempted paths, and plugin routes SHALL NOT escape that prefix.

#### Scenario: PluginRouteContext fields

- **WHEN** a plugin's `registerRoutes(context)` is invoked
- **THEN** the context SHALL provide `app` (a Hono instance), `basePath` (computed as `/api/plugins/<name>`), `logger`, `getSettings`, `saveSettings`, and `config`

#### Scenario: Plugin route responds to request

- **WHEN** a plugin named `sd-webui-image-gen` registers a route handler for `GET /proxy/sd-models` using `app.get(\`${basePath}/proxy/sd-models\`, handler)`
- **THEN** the route SHALL be accessible at `GET /api/plugins/sd-webui-image-gen/proxy/sd-models` with passphrase protection

#### Scenario: Plugin route isolated to namespace

- **WHEN** a plugin attempts to register a route at a path outside its namespace
- **THEN** the plugin manager SHALL prevent the route from being accessible outside `/api/plugins/<pluginName>/`

#### Scenario: Route without basePath prefix is unprotected

- **WHEN** a plugin registers `app.put("/custom-path", handler)` without using `basePath`
- **THEN** the route SHALL NOT require passphrase authentication (this is a plugin authoring error)

### Requirement: SPA fallback does not shadow async plugin routes

The SPA fallback (`app.get("*")` serving `index.html`) SHALL be registered only AFTER all async plugin routes are initialized via `initPluginRoutes()`. This ensures plugin GET routes registered during async `registerRoutes()` (which may use dynamic imports) take precedence over the catch-all fallback.

#### Scenario: Async plugin GET route takes precedence

- **GIVEN** a plugin whose `registerRoutes()` awaits a dynamic import before registering `GET /api/plugins/example/data`
- **WHEN** `initPluginRoutes(app)` completes and `registerSpaFallback(app, config)` is called afterward
- **THEN** `GET /api/plugins/example/data` returns the plugin's response (not 404 or index.html)

#### Scenario: Plugin POST routes unaffected (no regression)

- **GIVEN** plugin POST routes (which were never shadowed by GET catch-all)
- **WHEN** the SPA fallback is registered
- **THEN** POST routes continue to work as before

#### Scenario: Non-API paths still serve SPA

- **WHEN** a GET request is made to a non-API, non-asset path (e.g., `/settings/plugins/foo`)
- **THEN** the SPA fallback serves `index.html`

#### Scenario: Missing API routes return proper errors

- **WHEN** a GET request is made to an API-prefixed path that no route handles
- **THEN** the response is determined by Hono's notFound handler (not the SPA fallback serving index.html for API paths)

### Requirement: registerSpaFallback is a separate exported function

The SPA fallback registration SHALL be extracted from `createApp()` into an independently-callable `registerSpaFallback(app, config)` function exported from `writer/app.ts`.

#### Scenario: Called after initPluginRoutes in server.ts

- **GIVEN** the server startup sequence in `server.ts`
- **THEN** `registerSpaFallback(app, config)` is called after `await initPluginRoutes(app)` completes

### Requirement: Pending async plugin route registrations tracked in a WeakMap

`writer/app.ts` SHALL track the async plugin route registrations from `createApp()` in a module-level `WeakMap<Hono, Promise<unknown>[]>` keyed by the app instance, rather than via a `_pendingPluginInits` property on the Hono instance. `createApp()` SHALL append each async `registerRoutes()` promise to that instance's array, and `initPluginRoutes(app)` SHALL read, await with `Promise.all`, and then delete that app's entry. App-instance keying SHALL keep concurrent `createApp()` calls isolated.

#### Scenario: Async registrars are collected and awaited per app instance

- **GIVEN** a plugin whose `registerRoutes()` returns a promise during `createApp()`
- **WHEN** `initPluginRoutes(app)` is called for that app
- **THEN** the promise SHALL be awaited (looked up by the app instance in the WeakMap) before `initPluginRoutes` resolves, and the WeakMap entry for that app SHALL be deleted afterward

#### Scenario: Concurrent createApp calls do not share pending state

- **WHEN** two `createApp()` calls run concurrently (e.g. two test app instances)
- **THEN** each app's pending async registrations SHALL be tracked under its own WeakMap key and `initPluginRoutes` SHALL await only the promises registered for the app passed to it
- **AND** each WeakMap entry SHALL be eligible for garbage collection together with its app

#### Scenario: SPA fallback still registers after async plugin routes

- **GIVEN** a plugin whose `registerRoutes()` awaits a dynamic import before registering `GET /api/plugins/example/data`
- **WHEN** `initPluginRoutes(app)` completes and `registerSpaFallback(app, config)` is called afterward
- **THEN** `GET /api/plugins/example/data` SHALL return the plugin's response (not 404 or index.html), preserving the existing non-shadowing guarantee

#### Scenario: No property smuggling remains

- **WHEN** `writer/app.ts` is searched for `_pendingPluginInits`
- **THEN** no matches SHALL be returned

### Requirement: Async plugin initialization remains behavior-preserving

The `createApp → initPluginRoutes → registerSpaFallback` ordering contract and the guarantee that the SPA fallback is registered only after all async plugin routes are initialized SHALL be unchanged. The public signatures of `createApp`, `initPluginRoutes`, and `registerSpaFallback` SHALL be unchanged, and `writer/server.ts`'s call sequence SHALL be untouched.

#### Scenario: Public signatures and call sequence unchanged

- **WHEN** the WeakMap-based tracking is applied
- **THEN** the public signatures of `createApp`, `initPluginRoutes`, and `registerSpaFallback` SHALL be unchanged
- **AND** `writer/server.ts`'s call sequence SHALL be untouched
- **AND** the SPA fallback SHALL still be registered only after all async plugin routes are initialized

### Requirement: Plugin promptFragments validate against SSTI whitelist at load time

At startup, the engine SHALL read each `promptFragments[].file` source and invoke `validateTemplate(fragmentSource)`. Any forbidden token SHALL fail the plugin's load: the manager SHALL log an `error`-level message naming the plugin, the offending fragment file, and the offending expressions, and SHALL NOT register the plugin's hooks, settings, or fragments. Other plugins SHALL remain unaffected, and a built-in plugin of the same name SHALL be loaded if it passes its own checks.

#### Scenario: Plugin with unsafe fragment fails to load

- **GIVEN** a plugin manifest with `promptFragments[0].file` containing `{{> jsExpression }}`
- **WHEN** the plugin manager initializes
- **THEN** that plugin is not present in the active list; a built-in plugin that it replaced is, if it passes its own checks
- **AND** an `error`-level log entry is emitted naming the plugin, file, and the unsafe fragment
- **AND** the plugin's hooks, settings, and fragment variables are NOT registered
- **AND** validation SHALL occur before any hook is registered, so the failed plugin leaves no observable side effects (no orphaned hooks, no settings entries, no introspection records)

#### Scenario: Sibling plugins remain active

- **GIVEN** plugin A has an unsafe fragment and plugin B is clean
- **WHEN** the plugin manager initializes
- **THEN** plugin B is loaded and functions normally
- **AND** plugin B's hooks register and dispatch as usual

### Requirement: Plugin promptFragments revalidate before each render

The engine SHALL invoke `validateTemplate(fragmentSource)` again immediately before composing each `promptFragments[]` source into the system prompt at render time, catching fragment files edited on disk between plugin load and the current render (e.g. a plugin author saving from their own editor, or a deployment hot-swap). If forbidden tokens are detected, the render SHALL skip that fragment, log a warning naming the plugin and file, and continue with remaining fragments.

#### Scenario: Fragment edited on disk after load is caught

- **GIVEN** a plugin loaded successfully with a clean fragment
- **AND** the fragment file is subsequently modified on disk to contain `{{ include "./x.md" }}`
- **WHEN** `renderSystemPrompt()` is invoked
- **THEN** the render skips that fragment
- **AND** a warning log entry names the plugin and the offending fragment
- **AND** the rest of the prompt renders without error

### Requirement: Plugin promptFragments are not writable from the template editor

The `PUT /api/templates` endpoint SHALL refuse any `templatePath` beginning with `plugin:` with status `403`. The plugin manifest contract SHALL state that plugin promptFragments are owned by the plugin author and MUST be edited in the plugin's source repository. The engine SHALL NOT provide any UI affordance for saving plugin-fragment overrides.

#### Scenario: PUT to plugin: path returns 403

- **WHEN** the caller posts `PUT /api/templates` with `templatePath: "plugin:any-plugin:any-file.md"`
- **THEN** the response status is `403`
- **AND** no plugin file is modified

#### Scenario: Template editor UI hides save button for plugin entries

- **WHEN** the user selects a plugin-fragment entry in the template editor's left pane
- **THEN** the entry shows a "唯讀" (read-only) badge
- **AND** the save button is not rendered for that entry

### Requirement: Plugin data directory convention

Plugins MAY create persistent data directories under `${PLAYGROUND_DIR}/_plugins/<plugin-name>/` for runtime data (e.g., progress files, caches, user-generated content). The engine SHALL NOT manage or clean up these directories automatically. The engine already creates `${PLAYGROUND_DIR}/_plugins/` at startup for plugin settings storage (`config.json`); plugins storing additional data SHALL create subdirectories within their own `_plugins/<name>/` namespace.

#### Scenario: Data directory documentation

- **WHEN** plugin documentation is written
- **THEN** it SHALL specify the data directory path and how to remove it for complete data cleanup

#### Scenario: Plugin creates data directory at startup

- **WHEN** a plugin's `registerRoutes` function creates `${PLAYGROUND_DIR}/_plugins/<plugin-name>/data/`
- **THEN** the directory SHALL be created with `{ recursive: true }` and persist across restarts

#### Scenario: Data directory independent of plugin lifecycle

- **WHEN** a plugin is disabled or removed
- **THEN** its data directory under `_plugins/` SHALL remain until manually deleted by the user

### Requirement: Plugin manifest `frontendImports` field

The plugin manifest schema SHALL accept an optional `frontendImports: readonly string[]` field, each entry a relative path to a sibling `.js` ES module, defaulting to `[]` when absent. The loader SHALL pass it through `validateFrontendImports(manifest, pluginDir)` (defined in the `plugin-asset-allowlist` capability) and store the normalized, deduplicated result as `validatedImports: readonly string[]`, dropping invalid entries with `log.warn`.

#### Scenario: frontendImports type declaration and no-op behaviour

- **WHEN** `writer/types/plugin.ts` is inspected
- **THEN** the `PluginManifest` type SHALL declare `readonly frontendImports?: readonly string[];`
- **AND** each entry SHALL be a relative path, either forward-slash or `./`-prefixed
- **AND** each entry SHALL point to a sibling `.js` ES module that the plugin's `frontendModule` statically imports and which the SPA needs to fetch over HTTP
- **AND** the field SHALL NOT change any existing behaviour for plugins that do not ship sibling import targets

#### Scenario: Manifest without `frontendImports` loads normally

- **GIVEN** a `plugin.json` with `name`, `version`, and `frontendModule: "./frontend.js"` but no `frontendImports` field
- **WHEN** the loader parses the manifest
- **THEN** the plugin SHALL load successfully and `validatedImports` SHALL equal `[]`

#### Scenario: Valid `frontendImports` are stored on the plugin entry

- **GIVEN** a `plugin.json` with `frontendImports: ["./lightbox.js", "sub/helper.js"]` and both files exist on disk inside the plugin directory
- **WHEN** the loader parses the manifest
- **THEN** the plugin's `validatedImports` SHALL equal `["lightbox.js", "sub/helper.js"]` (normalized, leading `./` stripped, deduplicated)

#### Scenario: Invalid `frontendImports` entries are dropped, not fatal

- **GIVEN** a `plugin.json` with `frontendImports: ["good.js", "../escape.js", "bad.txt"]` and only `good.js` exists on disk
- **WHEN** the loader parses the manifest
- **THEN** the plugin SHALL load successfully, `validatedImports` SHALL equal `["good.js"]`, and two `log.warn` events SHALL be emitted (one per dropped entry)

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

### Requirement: GET /api/plugins exposes displayName

The `GET /api/plugins` endpoint SHALL include a `displayName: string` field on every returned plugin record, whose value SHALL be the verbatim `displayName` string from the plugin's manifest as accepted by the loader, with no normalisation, trimming, or transformation. Because the loader's validation guarantees a non-empty `displayName`, this field SHALL always be present and non-empty for every record, so clients MAY rely on it without a defined-and-non-empty guard.

#### Scenario: displayName field placement and route

- **WHEN** the plugin list response is produced
- **THEN** the endpoint registered in `writer/routes/plugins.ts` SHALL expose `displayName` at the top level of each plugin record (a peer of `name`, `version`, `description`, `type`, `tags`, `hasSettings`, etc.)
- **AND** it SHALL NOT be nested inside `description` or any other field

#### Scenario: API response includes displayName for every plugin

- **WHEN** a client requests `GET /api/plugins`
- **THEN** the response SHALL be a JSON array
- **AND** every element SHALL contain a `displayName` field whose value is a non-empty string
- **AND** the value SHALL be exactly the value declared in that plugin's `plugin.json` manifest

#### Scenario: API response separates slug and label

- **WHEN** a client requests `GET /api/plugins` and inspects a single plugin record
- **THEN** the record SHALL contain both a `name` field (the slug, e.g. `"chapter-bookmark"`) and a `displayName` field (the label, e.g. `"章節書籤"`) as distinct top-level string fields
- **AND** the two fields SHALL be independent — modifying `displayName` in the manifest SHALL NOT affect the response's `name`, and vice versa

### Requirement: Plugin frontend modules and the legacy utils path

Plugin `frontend.js` modules SHALL be served at `/plugins/{name}/frontend.js`, and the Vite dev server SHALL forward `/plugins/*` and `/js/*` to the backend. For third-party plugins, the backend SHALL serve a module with `escapeHtml()` at `/js/utils.js`, and no other source file below `/js/`. Built-in plugins SHALL NOT import from `/js/`.

#### Scenario: Plugin module is requested
- **WHEN** the frontend imports `/plugins/{name}/frontend.js` of a loaded plugin
- **THEN** the backend SHALL serve the module from the directory of the plugin

#### Scenario: Third-party plugin imports the legacy utils module
- **WHEN** a third-party plugin imports `escapeHtml` from `/js/utils.js`
- **THEN** the import SHALL succeed
- **AND** an import from another path below `/js/`, such as `/js/chat-input.js`, SHALL NOT return a module

### Requirement: Declared hooks match the registered handlers

When a plugin has a backend module with `register(ctx)` and a manifest with a `hooks` array, even an empty one, the loader SHALL compare the PARALLEL_ALLOWED entries with the PARALLEL_ALLOWED stages on which `register(ctx)` registers handlers, and SHALL refuse the plugin on any symmetric difference. `ctx.hooks.register(stage, …)` calls SHALL be staged in a per-plugin buffer during `register(ctx)` and committed to the live `HookDispatcher` only after the check passes.

#### Scenario: Consistency comparison terms

- **WHEN** `register(ctx)` of a plugin with a `hooks` array has returned and the consistency check runs
- **THEN** `declaredParallelAllowed` SHALL be `manifest.hooks.filter(h => PARALLEL_ALLOWED.has(h.stage)).map(h => h.stage)`, with only PARALLEL_ALLOWED entries participating
- **AND** `registeredParallelAllowed` SHALL be the stages in `PARALLEL_ALLOWED` on which `ctx.hooks.register(stage, …)` was called during `register(ctx)`
- **AND** a mismatch SHALL exist when `symmetricDifference(declaredParallelAllowed, registeredParallelAllowed)` is non-empty

#### Scenario: Non-PARALLEL_ALLOWED and frontend stages excluded

- **WHEN** `hooks[]` contains backend stages outside `PARALLEL_ALLOWED` (e.g. `pre-write`) or frontend stages
- **THEN** they MAY appear in `hooks[]` for introspection annotations but SHALL be excluded from this consistency check entirely
- **AND** frontend stage declarations SHALL be excluded from this backend check
- **AND** frontend `register()` cross-checking SHALL still be performed at SPA boot by `FrontendHookDispatcher.finalizeBoot()` as specified in the `plugin-hooks` capability. Frontend `finalizeBoot` SHALL flag `registeredOnly` mismatches only when the plugin declares at least one frontend stage in `hooks[]` (no false alarms when `hooks[]` has only backend stages)

#### Scenario: Mismatch error contents

- **WHEN** the consistency check finds a mismatch
- **THEN** loading the plugin SHALL fail with an error whose message names the plugin, and the server SHALL log this message and load the other plugins
- **AND** the message SHALL list every PARALLEL_ALLOWED stage declared in the manifest but not registered (`declaredOnly`)
- **AND** it SHALL list every PARALLEL_ALLOWED stage registered but not declared (`registeredOnly`)

#### Scenario: Failed load discards staged registrations

- **WHEN** the consistency check fails or `register(ctx)` throws any other error
- **THEN** the per-plugin staging buffer SHALL be discarded so that **no** backend handlers from the failing plugin appear in `HookDispatcher.introspect()`
- **AND** the plugin SHALL NOT appear in the central plugin registry exposed by `GET /api/plugins`, unless it replaced a built-in one

#### Scenario: Plugins omitting hooks are exempt from cross-checking

- **WHEN** a manifest omits the `hooks` field entirely
- **THEN** the plugin SHALL be exempt from this check, treated as "undeclared", and load without cross-checking

#### Scenario: Empty hooks array is checked
- **WHEN** a manifest contains `hooks: []` and the backend `register(ctx)` calls `ctx.hooks.register("post-response", ...)`
- **THEN** loading the plugin SHALL fail with an error that lists `registeredOnly: [post-response]`

#### Scenario: Manifest declares hooks matching registrations
- **WHEN** a plugin's manifest declares `hooks: [{stage: "prompt-assembly"}, {stage: "post-response"}]` and its backend `register(ctx)` calls `ctx.hooks.register("prompt-assembly", ...)` and `ctx.hooks.register("post-response", ...)`
- **THEN** plugin loading SHALL succeed and both handlers SHALL appear in `HookDispatcher.introspect()`

#### Scenario: Manifest declares stage not registered
- **WHEN** a plugin's manifest declares `hooks: [{stage: "prompt-assembly"}, {stage: "post-response"}]` but its backend only calls `ctx.hooks.register("prompt-assembly", ...)`
- **THEN** loading the plugin SHALL fail with an error that names the plugin and lists `declaredOnly: [post-response]`, the plugin SHALL NOT appear in the plugin registry unless it replaced a built-in one, and `HookDispatcher.introspect()["prompt-assembly"]` SHALL NOT contain any handler from this plugin (the staged `prompt-assembly` registration is discarded)

#### Scenario: Plugin registers PARALLEL_ALLOWED stage not declared
- **WHEN** a plugin's manifest declares `hooks: [{stage: "prompt-assembly"}]` but its backend calls `ctx.hooks.register("prompt-assembly", ...)` AND `ctx.hooks.register("response-stream", ...)`
- **THEN** loading the plugin SHALL fail with an error that names the plugin and lists `registeredOnly: [response-stream]`, the plugin SHALL NOT appear in the plugin registry unless it replaced a built-in one, and no handlers from this plugin SHALL appear in `HookDispatcher.introspect()`

#### Scenario: Plugin omits hooks entirely is exempt
- **WHEN** a plugin's manifest has no `hooks` field and its backend `register(ctx)` calls `ctx.hooks.register("post-response", ...)`
- **THEN** plugin loading SHALL succeed without cross-checking and the handler SHALL be committed

#### Scenario: Full-stack plugin registering non-PARALLEL_ALLOWED backend stage is unaffected
- **WHEN** a plugin's manifest declares `hooks: [{stage: "prompt-assembly"}]` and its backend `register(ctx)` calls `ctx.hooks.register("prompt-assembly", ...)` AND `ctx.hooks.register("pre-write", ...)` (where `pre-write` is a known backend stage NOT in PARALLEL_ALLOWED)
- **THEN** the consistency check SHALL ignore the `pre-write` registration (it is outside PARALLEL_ALLOWED)
- **AND** the check SHALL pass because `declaredParallelAllowed = ["prompt-assembly"]` matches `registeredParallelAllowed = ["prompt-assembly"]`
- **AND** the plugin SHALL load successfully with both handlers committed to `HookDispatcher.introspect()`

#### Scenario: Manifest declares frontend stage in hooks[] — excluded from consistency check
- **WHEN** a plugin's manifest declares `hooks: [{stage: "prompt-assembly"}, {stage: "chapter:dom:ready", reads: ["container"]}]` and its frontend ES module subscribes to `chapter:dom:ready`
- **THEN** the consistency check SHALL exclude the `chapter:dom:ready` entry (it is not in PARALLEL_ALLOWED) and operate only on `declaredParallelAllowed = ["prompt-assembly"]`; if the backend `register(ctx)` registers `prompt-assembly`, plugin loading SHALL succeed
- **AND** the `chapter:dom:ready` entry SHALL remain in the manifest's `hooks` array for hook-inspector introspection
- **AND** the frontend `chapter:dom:ready` subscription SHALL be enforced separately by `FrontendHookDispatcher.finalizeBoot()` (the consistency check at backend plugin load has no opinion on frontend handlers)

#### Scenario: strip-tags declared in hooks[] is refused
- **WHEN** a plugin's manifest declares `hooks: [{stage: "strip-tags", note: "Strips custom tags"}]`
- **THEN** the loader SHALL log an error that points to `promptStripTags` and `displayStripTags`, and SHALL NOT load the plugin

#### Scenario: Unknown stage declared in hooks[] is accepted for introspection
- **WHEN** a plugin's manifest declares `hooks: [{stage: "future-experimental-stage", writes: ["foo"]}, {stage: "prompt-assembly"}]`
- **THEN** the manifest validator SHALL accept both entries
- **AND** the `future-experimental-stage` entry SHALL be available for hook-inspector introspection but excluded from the consistency check (not in PARALLEL_ALLOWED)
- **AND** the consistency check SHALL operate only on `declaredParallelAllowed = ["prompt-assembly"]`

### Requirement: Loading of plugins at startup

The server SHALL load every plugin whose manifest, hook declarations and prompt fragments pass their checks at startup, and its hook handlers SHALL stay registered until the process ends, whatever the setting `enabled` of the plugin says. A plugin whose backend module cannot be loaded SHALL be removed together with everything that it had registered. The requirement "Registry and precedence of plugins" tells which plugin takes its place.

#### Scenario: Unusable prompt fragment
- **WHEN** a file in `promptFragments` is unreadable, lies outside the directory of the plugin, or contains a forbidden template expression such as `{{ include "other.md" }}`
- **THEN** the server SHALL log an error that names the plugin and the file, and SHALL NOT load the backend module of the plugin
- **AND** `GET /api/plugins` SHALL NOT contain the plugin, unless it replaced a built-in one

#### Scenario: Plugin with a backend module
- **WHEN** the server starts and the `register()` function of a plugin returns without an error
- **THEN** the hook handlers that it registered SHALL be active

#### Scenario: Backend module fails
- **WHEN** the backend module of a plugin throws while it is imported or while its `register()` runs
- **THEN** the server SHALL log the error and continue loading the other plugins
- **AND** none of the hook handlers of the plugin SHALL run, and `GET /api/plugins` SHALL NOT contain the plugin, unless it replaced a built-in one

### Requirement: Plugin type is a label

The optional manifest field `type` SHALL be a label for people, with `full-stack`, `prompt-only`, `frontend-only` and `hook-only` as the usual values. The fields that a manifest declares SHALL decide what the plugin contributes, whatever its `type` says.

#### Scenario: Type and fields disagree
- **WHEN** a manifest has `type: "prompt-only"` and also declares a `frontendModule`
- **THEN** the server SHALL serve the frontend module

### Requirement: Registry and precedence of plugins

The server SHALL keep one registry of the loaded plugins, keyed by name. The built-in plugins SHALL be read first and those in `PLUGIN_DIR` second. An external plugin with the name of a built-in one SHALL replace it completely, and the server SHALL log a warning that names the plugin and the replaced directory. An external plugin that is refused at any point of the startup SHALL NOT take the place of the built-in one, which SHALL be loaded instead.

#### Scenario: Lookup plugin by name
- **WHEN** code asks the registry for the directory, the styles or the settings schema of a plugin that is not loaded
- **THEN** the registry SHALL answer with `null` or an empty collection

#### Scenario: List all registered plugins
- **WHEN** code asks the registry for all plugins
- **THEN** the registry SHALL return the manifests of all loaded plugins

#### Scenario: External plugin replaces a built-in one
- **WHEN** a built-in and an external plugin both declare `"name": "my-plugin"`
- **THEN** `GET /api/plugins` SHALL list `my-plugin` once, with the manifest of the external plugin
- **AND** the backend module of the built-in plugin SHALL NOT be loaded, unless the server refuses the external plugin

#### Scenario: Refused external plugin does not remove the built-in one
- **WHEN** an external plugin has the name of a built-in one and declares `hooks: [{stage: "strip-tags"}]`
- **THEN** `GET /api/plugins` SHALL list the plugin with the manifest of the built-in one

#### Scenario: Later failure of an external plugin
- **WHEN** an external plugin has the name of a built-in one, and one of its prompt fragments or its backend module cannot be used
- **THEN** `GET /api/plugins` SHALL list the plugin with the manifest of the built-in one, and the hook handlers, routes and dynamic variables of the built-in one SHALL be active
- **AND** none of the hook handlers, routes and dynamic variables of the external one SHALL be active
- **AND** the server SHALL log a warning that the built-in plugin stays loaded, with the name of the plugin and both directories

#### Scenario: Both plugins of a name fail
- **WHEN** neither the external nor the built-in plugin of a name can be loaded
- **THEN** `GET /api/plugins` SHALL contain no plugin of that name

### Requirement: Wrong types in a manifest refuse only their plugin

The loader SHALL refuse a plugin when its manifest has a `backendModule` or `frontendModule` that is no string, a `promptFragments` that is no array of objects or has an entry with a `file` or `variable` that is no string, or a `parameters` that is no array of objects with a string `name`. In these four fields and in `file` and `variable`, `null` SHALL count as absent. The server SHALL start with all other plugins.

#### Scenario: Wrong type
- **WHEN** the manifest of a plugin contains `"backendModule": 5`, `"promptFragments": [null]` or `"parameters": [{ "name": 5 }]`
- **THEN** the server SHALL start without this plugin
- **AND** the log SHALL contain an error with the name of the plugin, its directory and the name of the field

#### Scenario: Built-in plugin of the same name
- **WHEN** the refused plugin is an external one and a built-in plugin has the same name
- **THEN** the built-in plugin SHALL be loaded

#### Scenario: Directory in the errors about hooks
- **WHEN** the loader refuses a plugin because of its `hooks` field
- **THEN** the logged error SHALL contain the directory of the plugin

### Requirement: A failed route registration does not stop the server

When `registerRoutes()` of a plugin throws or returns a promise that rejects, the server SHALL log an error with the name and the directory of the plugin and the reason, and SHALL start. Every route below `/api/plugins/<name>/` that the plugin has registered SHALL then answer 404. The routes of the core and of the other plugins SHALL work.

#### Scenario: Error after the first route
- **WHEN** a plugin registers a route below its base path and `registerRoutes()` then throws or rejects
- **THEN** `initPluginRoutes()` SHALL resolve, and the route SHALL answer 404
- **AND** `GET /api/plugins/<name>/settings-schema` SHALL still answer for this plugin

#### Scenario: Other plugins
- **WHEN** another plugin registers its routes without an error
- **THEN** its routes SHALL answer
