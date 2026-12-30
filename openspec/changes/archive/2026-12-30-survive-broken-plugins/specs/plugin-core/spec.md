# Spec delta: plugin-core

## ADDED Requirements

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
