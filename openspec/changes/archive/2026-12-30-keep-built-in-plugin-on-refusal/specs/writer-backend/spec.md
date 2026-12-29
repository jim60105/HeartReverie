# Writer backend

## MODIFIED Requirements

### Requirement: Plugin loader initialization

The writer backend SHALL initialize the plugin loader at server startup. The loader SHALL scan the built-in `plugins/` directory and an optional external directory named by the `PLUGIN_DIR` environment variable, and for each discovered plugin SHALL read its `plugin.json`, validate it, add the plugin to the registry, and call the `register()` function of its backend module. A plugin that fails to load SHALL NOT crash the server.

#### Scenario: Built-in plugins loaded at startup
- **WHEN** the server starts and the `plugins/` directory contains valid plugin manifests
- **THEN** all valid plugins SHALL be loaded, registered, and initialized before HTTP routes become available

#### Scenario: External plugin directory loaded
- **WHEN** the `PLUGIN_DIR` environment variable is set to a valid directory path
- **THEN** plugins from that directory SHALL be loaded in addition to built-in plugins

#### Scenario: No external plugin directory configured
- **WHEN** the `PLUGIN_DIR` environment variable is not set
- **THEN** only built-in plugins from `plugins/` SHALL be loaded

#### Scenario: Plugin with invalid manifest
- **WHEN** a plugin directory contains a manifest with missing required fields or invalid syntax
- **THEN** the server SHALL log a warning identifying the plugin and the validation error, skip that plugin, and continue loading others

#### Scenario: Plugin init failure
- **WHEN** the `register()` function of a plugin throws an error
- **THEN** the server SHALL log the error, remove the plugin from the registry, and continue loading remaining plugins
- **AND** a built-in plugin that it replaced SHALL take its place, as the requirement "Registry and precedence of plugins" of `plugin-core` describes
