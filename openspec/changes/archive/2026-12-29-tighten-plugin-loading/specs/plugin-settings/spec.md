# plugin-settings

## ADDED Requirements

### Requirement: Settings rules belong to the loaded manifest

The rules that the plugin manager derives from a `settingsSchema` (schema version, `x-previous-names`, `x-legacy` and `writeOnly` fields) SHALL come from the manifest that is loaded under the name of the plugin. A manifest that is refused or replaced SHALL have no effect on them.

#### Scenario: Refused external plugin
- **GIVEN** a built-in plugin with a valid `settingsSchema`, and an external plugin of the same name whose schema declares another `x-schema-version`
- **WHEN** the external manifest is refused because of its `hooks`
- **THEN** the built-in plugin SHALL stay loaded, and its settings SHALL be read and saved by its own schema

#### Scenario: Replacing plugin without a usable schema
- **WHEN** an external plugin replaces a built-in one, and its manifest has no `settingsSchema` or one that is refused
- **THEN** the rules of the built-in schema SHALL no longer apply

#### Scenario: Missing schema version in both manifests
- **WHEN** a built-in plugin and the external plugin that replaces it both omit `x-schema-version`
- **THEN** the system SHALL log the warning for each of the two manifests

## MODIFIED Requirements

### Requirement: Mandatory `x-schema-version`

A plugin's `settingsSchema` SHALL declare a top-level `x-schema-version` integer. Phase 1 SHALL accept only `1`. Manifests that omit the keyword SHALL be auto-migrated to `1` at load time with a warning; manifests that declare any other value SHALL degrade the plugin's settings to schema defaults with `GET /settings` returning the defaults and `PUT /settings` responding `409` with `messageKey: "schema_version_mismatch"`.

#### Scenario: Missing `x-schema-version` auto-migrates with a warning

- **GIVEN** a plugin manifest's `settingsSchema` does NOT declare `x-schema-version`
- **WHEN** the plugin manager loads the manifest
- **THEN** the manager SHALL treat the schema as `x-schema-version: 1`
- **AND** log one warning for the manifest that names the plugin

#### Scenario: Unsupported `x-schema-version` degrades settings to defaults

- **WHEN** a plugin declares `x-schema-version: 2`
- **THEN** the plugin SHALL continue to load (other lifecycle hooks unaffected)
- **AND** `GET /api/plugins/:name/settings` SHALL respond `200` with the schema's default values
- **AND** `PUT /api/plugins/:name/settings` SHALL respond `409` with a structured envelope whose first error has `messageKey: "schema_version_mismatch"`
