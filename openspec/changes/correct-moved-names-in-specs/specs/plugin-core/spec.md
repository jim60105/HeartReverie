# Spec Delta

## MODIFIED Requirements

### Requirement: Plugin frontend.js path compatibility

Plugin `frontend.js` modules SHALL be served at `/plugins/{name}/frontend.js` in both dev and production modes, and the Vite dev server proxy SHALL forward `/plugins/*` requests to the backend. After the Vite migration, built-in plugin modules SHALL drop their `/js/*` imports and obtain utilities such as `escapeHtml` by other means, which is a **BREAKING** change for third-party plugins importing from `/js/*` paths.

#### Scenario: Vite migration retires /js/* paths

- **WHEN** the Vite migration is complete
- **THEN** raw source files SHALL no longer be served at `/js/*` paths, because build output goes to `reader-dist/` with hashed filenames
- **AND** built-in plugin modules SHALL receive needed utilities (e.g. `escapeHtml`) via inline implementation, shared module re-export, or hook context injection
- **AND** no additional `/js/*` proxy route SHALL be required because built-in plugins are updated to remove those imports

#### Scenario: Built-in plugin `/js/*` imports removed
- **WHEN** the Vue/TypeScript migration is complete
- **THEN** the `frontend.js` modules of all built-in plugins SHALL NOT import from `/js/utils.js`, `/js/chat-input.js`, or any other `/js/*` path

#### Scenario: Plugin frontend.js served at existing URL
- **WHEN** the frontend requests `import('/plugins/{name}/frontend.js')` in production (serving from `reader-dist/`)
- **THEN** the backend SHALL serve the plugin module from the `plugins/` directory at the same URL path as before

#### Scenario: Third-party plugin breakage documented
- **WHEN** a third-party plugin's `frontend.js` imports from `/js/utils.js` or other `/js/*` paths
- **THEN** the import SHALL fail with a 404 error; this is documented as a known breaking change in the migration

## REMOVED Requirements

### Requirement: Plugin name identity preservation
**Reason**: It fixes the plugin names during the former move to Vue. Most of the listed plugins are not part of this repository.
**Migration**: None. `start-hints-plugin` describes the `start-hints` plugin.
