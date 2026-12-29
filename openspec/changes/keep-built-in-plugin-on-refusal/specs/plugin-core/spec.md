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

## REMOVED Requirements

### Requirement: Registry of loaded plugins

**Reason**: A built-in plugin now stays loaded whenever the external plugin of its name is refused, so the scenario that says the opposite no longer applies.

**Migration**: None. The requirement "Registry and precedence of plugins" takes its place.
