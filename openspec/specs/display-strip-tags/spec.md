# Display Strip Tags

## Purpose

Declarative frontend tag stripping via the `displayStripTags` manifest field, replacing the `frontend-strip` hook stage with a configuration-driven approach.

## Requirements

### Requirement: Declarative frontend strip tag support


The plugin system SHALL support an optional `displayStripTags` string array in `plugin.json`, formatted like `promptStripTags`: a plain tag name SHALL be auto-wrapped as the case-insensitive pattern `<tagName>[\s\S]*?</tagName>`, and a string starting with `/` SHALL be parsed as a regex with its flags. `usePlugins()` SHALL compile all loaded plugins' patterns into one combined regex and expose typed `applyDisplayStrip`, replacing the module-scoped compilation in `plugin-loader.js`.

#### Scenario: Plain tag name in displayStripTags
- **WHEN** a plugin declares `"displayStripTags": ["disclaimer"]` in its `plugin.json`
- **THEN** the frontend rendering pipeline SHALL remove all `<disclaimer>...</disclaimer>` blocks (case-insensitive) from the rendered output

#### Scenario: Regex pattern in displayStripTags
- **WHEN** a plugin declares `"displayStripTags": ["/<T-task\\b[^>]+>[\\s\\S]*?<\\/T-task>/g"]` in its `plugin.json`
- **THEN** the frontend rendering pipeline SHALL remove all blocks matching the regex pattern from the rendered output

#### Scenario: Multiple plugins contribute displayStripTags
- **WHEN** plugin A declares `"displayStripTags": ["imgthink"]` and plugin B declares `"displayStripTags": ["disclaimer"]`
- **THEN** both `<imgthink>...</imgthink>` and `<disclaimer>...</disclaimer>` blocks SHALL be removed from the rendered output

#### Scenario: Plugin with no displayStripTags
- **WHEN** a plugin does not declare `displayStripTags` in its `plugin.json`
- **THEN** that plugin SHALL not contribute any frontend strip patterns

#### Scenario: Invalid regex in displayStripTags
- **WHEN** a plugin declares a `displayStripTags` entry with `/` prefix but invalid regex syntax
- **THEN** the frontend SHALL skip that entry without crashing and process remaining entries normally

#### Scenario: Unsafe regex in displayStripTags (ReDoS)
- **WHEN** a plugin declares a `displayStripTags` regex pattern that exhibits catastrophic backtracking
- **THEN** the frontend SHALL detect the unsafe pattern via a probe test during compilation and skip the entry with a console warning

#### Scenario: applyDisplayStrip is a typed TypeScript function
- **WHEN** the `applyDisplayStrip()` function is inspected
- **THEN** it SHALL have a TypeScript signature of `(content: string) => string` and SHALL be exported from the `usePlugins()` composable or a dedicated utility module

#### Scenario: Compilation occurs in usePlugins composable
- **WHEN** the `usePlugins()` composable initializes after fetching plugin metadata
- **THEN** it SHALL compile all `displayStripTags` patterns into a combined regex, replacing the previous module-scoped compilation in `plugin-loader.js`
- **AND** the compiled regex and `applyDisplayStrip()` SHALL be exposed as typed TypeScript exports from the composable

#### Scenario: applyDisplayStrip is consumed by the markdown strip phase

- **WHEN** the markdown rendering composable runs its strip phase
- **THEN** it SHALL call the `applyDisplayStrip()` exported from the `usePlugins()` composable (or its dedicated utility module)
- **AND** the function SHALL accept a `string` and return a `string` with every matching block removed

#### Scenario: plain tag wrapping and module placement

- **WHEN** a plugin declares a plain tag name `(e.g.,` `"disclaimer"`) in `displayStripTags`
- **THEN** the frontend SHALL auto-wrap it as the case-insensitive pattern `<tagName>[\s\S]*?</tagName>`
- **AND** `applyDisplayStrip()` and the compiled regex SHALL be exposed from the `usePlugins()` composable or a dedicated `composable/utility` module

### Requirement: Backend API exposes displayStripTags

The `GET /api/plugins` endpoint SHALL include the `displayStripTags` array from each plugin's manifest in the response metadata. The backend SHALL pass through the raw string array without validation or compilation.

#### Scenario: Plugin metadata includes displayStripTags
- **WHEN** the frontend fetches `GET /api/plugins`
- **THEN** each plugin object in the response SHALL include a `displayStripTags` field containing the array from the plugin's manifest (or an empty array if not declared)

#### Scenario: Backend passes through patterns without validation
- **WHEN** a plugin declares `displayStripTags` with any string values
- **THEN** the backend SHALL include them verbatim in the API response without attempting regex compilation or validation

