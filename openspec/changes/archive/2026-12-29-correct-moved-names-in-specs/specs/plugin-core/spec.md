# Spec Delta

## ADDED Requirements

### Requirement: Plugin frontend modules and the legacy utils path

Plugin `frontend.js` modules SHALL be served at `/plugins/{name}/frontend.js`, and the Vite dev server SHALL forward `/plugins/*` and `/js/*` to the backend. For third-party plugins, the backend SHALL serve a module with `escapeHtml()` at `/js/utils.js`, and no other source file below `/js/`. Built-in plugins SHALL NOT import from `/js/`.

#### Scenario: Plugin module is requested
- **WHEN** the frontend imports `/plugins/{name}/frontend.js` of a loaded plugin
- **THEN** the backend SHALL serve the module from the directory of the plugin

#### Scenario: Third-party plugin imports the legacy utils module
- **WHEN** a third-party plugin imports `escapeHtml` from `/js/utils.js`
- **THEN** the import SHALL succeed
- **AND** an import from another path below `/js/`, such as `/js/chat-input.js`, SHALL NOT return a module

## REMOVED Requirements

### Requirement: Plugin frontend.js path compatibility
**Reason**: It describes the former move to Vite, names plugins that are not part of this repository, and denies the compatibility route for `/js/utils.js`.
**Migration**: "Plugin frontend modules and the legacy utils path" keeps what applies.

### Requirement: Plugin name identity preservation
**Reason**: It fixes the plugin names during the former move to Vue. Most of the listed plugins are not part of this repository.
**Migration**: None. `start-hints-plugin` describes the `start-hints` plugin.
