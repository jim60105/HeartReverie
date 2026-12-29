# plugin-core

## MODIFIED Requirements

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
