# Display Strip Tags

## Purpose

Declarative frontend tag stripping via the `displayStripTags` manifest field, replacing the `frontend-strip` hook stage with a configuration-driven approach.

## Requirements

### Requirement: Declarative frontend strip tag support

The plugin system SHALL support an optional `displayStripTags` string array in `plugin.json`, formatted like `promptStripTags`: a plain tag name SHALL be auto-wrapped as the case-insensitive pattern `<tagName>[\s\S]*?</tagName>`, and a string starting with `/` SHALL be parsed as a regex. The flags `i`, `m` and `s` of a pattern SHALL apply to that pattern only. Every match SHALL be removed, with or without `g`.

#### Scenario: Plain tag name in displayStripTags
- **WHEN** a plugin declares `"displayStripTags": ["disclaimer"]` in its `plugin.json`
- **THEN** the frontend rendering pipeline SHALL remove all `<disclaimer>...</disclaimer>` blocks (case-insensitive) from the rendered output

#### Scenario: Regex pattern in displayStripTags
- **WHEN** a plugin declares `"displayStripTags": ["/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"]` in its `plugin.json`
- **THEN** the frontend rendering pipeline SHALL remove all blocks matching the regex pattern from the rendered output
- **AND** a block written as `<Task …>…</Task>` SHALL stay, because the pattern has no `i` flag

#### Scenario: Flags apply only to their own pattern
- **WHEN** one plugin declares `"/<a>.*?<\\/a>/i"` and another declares `"/<b>.*?<\\/b>/s"`
- **THEN** `<A>x</A>` and a `<b>` block that spans lines SHALL be removed
- **AND** `<B>x</B>` and an `<a>` block that spans lines SHALL stay

#### Scenario: Multiple plugins contribute displayStripTags
- **WHEN** plugin A declares `"displayStripTags": ["imgthink"]` and plugin B declares `"displayStripTags": ["disclaimer"]`
- **THEN** both `<imgthink>...</imgthink>` and `<disclaimer>...</disclaimer>` blocks SHALL be removed from the rendered output

#### Scenario: Plugin with no displayStripTags
- **WHEN** a plugin does not declare `displayStripTags` in its `plugin.json`
- **THEN** that plugin SHALL not contribute any frontend strip patterns

#### Scenario: Invalid regex in displayStripTags
- **WHEN** a plugin declares an entry with an empty pattern, invalid regex syntax, a repeated flag, a numbered back-reference, or a flag other than `g`, `i`, `m` and `s`
- **THEN** the frontend SHALL skip that entry with a console warning and process the remaining entries normally

#### Scenario: Unsafe regex in displayStripTags (ReDoS)
- **WHEN** a plugin declares a `displayStripTags` regex pattern that exhibits catastrophic backtracking
- **THEN** the frontend SHALL detect the unsafe pattern via a probe test during compilation and skip the entry with a console warning

#### Scenario: applyDisplayStrip is a typed TypeScript function
- **WHEN** the `applyDisplayStrip()` function is inspected
- **THEN** it SHALL have a TypeScript signature of `(content: string) => string` and SHALL be exported from the `usePlugins()` composable or a dedicated utility module

#### Scenario: Compilation occurs in usePlugins composable
- **WHEN** the `usePlugins()` composable initializes after fetching plugin metadata
- **THEN** it SHALL compile the `displayStripTags` patterns of all loaded plugins once
- **AND** `applyDisplayStrip()` SHALL be exposed as a typed TypeScript export from the composable

#### Scenario: applyDisplayStrip is consumed by the markdown strip phase

- **WHEN** the markdown rendering composable runs its strip phase
- **THEN** it SHALL call the `applyDisplayStrip()` exported from the `usePlugins()` composable (or its dedicated utility module)
- **AND** the function SHALL accept a `string` and return a `string` with every matching block removed

#### Scenario: plain tag wrapping and module placement

- **WHEN** a plugin declares a plain tag name `(e.g.,` `"disclaimer"`) in `displayStripTags`
- **THEN** the frontend SHALL auto-wrap it as the case-insensitive pattern `<tagName>[\s\S]*?</tagName>`
- **AND** `applyDisplayStrip()` SHALL be exposed from the `usePlugins()` composable

### Requirement: Backend API exposes displayStripTags

The `GET /api/plugins` endpoint SHALL include the `displayStripTags` array from each plugin's manifest in the response metadata. The backend SHALL pass through the raw string array without validation or compilation.

#### Scenario: Plugin metadata includes displayStripTags
- **WHEN** the frontend fetches `GET /api/plugins`
- **THEN** each plugin object in the response SHALL include a `displayStripTags` field containing the array from the plugin's manifest (or an empty array if not declared)

#### Scenario: Backend passes through patterns without validation
- **WHEN** a plugin declares `displayStripTags` with any string values
- **THEN** the backend SHALL include them verbatim in the API response without attempting regex compilation or validation
