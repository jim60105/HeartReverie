# settings-migration-aids

## Purpose

Defines schema-level rename and orphan-key migration aids: the `x-previous-names` keyword for property renames and the `x-legacy` namespace for relocating orphan on-disk keys. Both keep the on-disk file write-through clean while never leaking legacy keys to the frontend.

## Requirements

### Requirement: `x-previous-names` rename migration on GET

A schema property MAY declare `x-previous-names: string[]` listing prior names. When `GET /api/plugins/:name/settings` finds a value at a previous name but not the current name, the server SHALL move it to the current name in-memory; the first subsequent successful `PUT` SHALL persist the migrated layout without re-writing the legacy key. The plugin manager SHALL reject a manifest when declarations conflict across properties, list a property's own current name, or are not arrays of strings.

#### Scenario: Legacy key value is mapped to new name on GET

- **GIVEN** `config.json` contains `{ "oldName": "value" }`
- **AND** the schema declares `properties.newName.x-previous-names: ["oldName"]`
- **WHEN** the client sends `GET /api/plugins/:name/settings`
- **THEN** the response body SHALL include `"newName": "value"` and SHALL NOT include `"oldName"`
- **AND** `config.json` SHALL remain unchanged

#### Scenario: Subsequent PUT persists the migrated layout

- **GIVEN** the GET above has returned the migrated payload
- **WHEN** the client sends `PUT /api/plugins/:name/settings` with the migrated payload
- **THEN** `config.json` SHALL be written with the new key only (no `oldName` key remains)

#### Scenario: Conflicting previous-name declarations are rejected

- **GIVEN** two properties each declare `x-previous-names` containing the same string `"shared"`
- **WHEN** the plugin manager loads the manifest
- **THEN** the manager SHALL reject the manifest with an error citing both properties

### Requirement: `x-legacy` namespace for orphan keys

A schema MAY declare top-level `x-legacy: true`. When set, keys present in `config.json` but neither described by the schema nor matched by any `x-previous-names` SHALL be relocated into a top-level `x-legacy` object during the next successful `PUT`, which SHALL preserve that namespace by merging the validated body into the existing file. The `x-legacy` namespace SHALL NOT be returned by `GET` and SHALL NOT be required by `PUT`, and legacy keys SHALL NEVER appear in any HTTP response body.

#### Scenario: Orphan keys are moved into the x-legacy namespace across PUT

- **GIVEN** `config.json` contains a top-level key `"deprecatedAux": "v"` that the schema does not describe
- **AND** the schema has `x-legacy: true`
- **WHEN** the client sends a successful `PUT /api/plugins/:name/settings` with a body that does not mention `deprecatedAux`
- **THEN** the new `config.json` SHALL contain `"x-legacy": { "deprecatedAux": "v" }`
- **AND** the top-level `deprecatedAux` key SHALL NOT remain at the top level

#### Scenario: Legacy keys never leak to the frontend

- **GIVEN** the same setup
- **WHEN** the client sends `GET /api/plugins/:name/settings`
- **THEN** the response body SHALL NOT include `deprecatedAux`
- **AND** the response body SHALL NOT include an `x-legacy` field
- **AND** no legacy key SHALL appear in the response body, neither at the top level nor as `x-legacy.*`

#### Scenario: Without `x-legacy`, unknown keys are rejected on PUT

- **GIVEN** the schema does NOT declare `x-legacy: true`
- **AND** the schema sets `additionalProperties: false` at top level
- **WHEN** the client sends a `PUT` with a key not described by the schema
- **THEN** the server SHALL respond with `400` and an `additionalProperties` validation error
