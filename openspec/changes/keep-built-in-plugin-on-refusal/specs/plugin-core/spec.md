# Plugin core

## ADDED Requirements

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

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Registry of loaded plugins

**Reason**: A built-in plugin now stays loaded whenever the external plugin of its name is refused, so the scenario that says the opposite no longer applies.

**Migration**: None. The requirement "Registry and precedence of plugins" takes its place.
