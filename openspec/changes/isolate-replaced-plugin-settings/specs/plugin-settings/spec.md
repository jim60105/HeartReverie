# Spec Delta

## MODIFIED Requirements

### Requirement: Plugin settings storage

Plugin settings SHALL be stored at `playground/_plugins/<pluginName>/config.json`. The directory SHALL be created on first `PUT` request if it does not already exist. The file SHALL contain a JSON object. What happens when it does not is described in the requirement "Unreadable settings files are not overwritten".

#### Scenario: Settings GET returns defaults when no config exists

- **GIVEN** a plugin declares `settingsSchema` with default values
- **AND** no `config.json` file exists for that plugin
- **WHEN** a client sends `GET /api/plugins/:name/settings`
- **THEN** the server SHALL respond with 200 and the default values derived from the schema

#### Scenario: Settings GET returns saved config when it exists

- **GIVEN** a plugin has an unambiguous saved `config.json`
- **WHEN** a client sends `GET /api/plugins/:name/settings`
- **THEN** the server SHALL respond with 200 and the saved configuration values

#### Scenario: Refused replacement leaves ambiguous ownership
- **WHEN** a built-in remains after refusal of an external candidate of its name
- **THEN** its shared `config.json` SHALL stay byte-identical, including after API and plugin save attempts, and a later successful external load SHALL still see its own saved values

### Requirement: Plugin settings API endpoints

Below `/api/plugins/:name`, the server SHALL authenticate `GET` and `PUT /settings`, `POST /settings/validate`, `POST /settings/set-aside`, `GET /settings-schema` and `GET /settings/schema-meta`. It SHALL return 404 in reader-only mode or without a schema. PUT validation failures SHALL use the structured envelope. A refused same-name override SHALL prevent fallback writes.

#### Scenario: Settings PUT saves valid config

- **GIVEN** a plugin outside fallback declares `settingsSchema`
- **WHEN** a client sends `PUT /api/plugins/:name/settings` with a body that passes schema validation (including two-phase validation)
- **THEN** the server SHALL save the validated body (with `_changedPaths` stripped) to `playground/_plugins/<pluginName>/config.json` and respond with `200` and a body of `{ "warnings": [...] }`
- **AND** the body SHALL be validated against the plugin's `settingsSchema` before saving

#### Scenario: Settings PUT rejects invalid config with 400

- **GIVEN** a plugin outside fallback declares `settingsSchema`
- **WHEN** a client sends `PUT /api/plugins/:name/settings` with a body whose blocking errors exist
- **THEN** the server SHALL respond with `400` and a body of `{ "errors": [...], "warnings": [...] }` per the structured envelope

#### Scenario: Settings API returns 404 for plugins without settingsSchema

- **WHEN** a client sends `GET /api/plugins/:name/settings` for a plugin that does not declare `settingsSchema`
- **THEN** the server SHALL respond with `404`

#### Scenario: GET merges defaults, masks writeOnly, and migrates legacy names

- **GIVEN** a plugin outside fallback with a schema declaring defaults, a saved `config.json`, a `writeOnly` field, and an `x-previous-names` legacy key
- **WHEN** a client sends `GET /api/plugins/:name/settings`
- **THEN** the response SHALL merge schema defaults with the saved values from `config.json`
- **AND** `writeOnly` fields SHALL be masked as `null`
- **AND** the `x-previous-names` migration SHALL be applied in memory only

#### Scenario: Settings-schema returns the declared schema with x-* keywords intact

- **GIVEN** a plugin outside fallback declares `settingsSchema` including custom `x-*` keywords
- **WHEN** a client sends `GET /api/plugins/:name/settings-schema`
- **THEN** the response SHALL return the declared JSON Schema for frontend form generation, with every `x-*` keyword passed through unchanged

#### Scenario: Every settings endpoint requires passphrase authentication

- **WHEN** a client calls any plugin-settings endpoint without a valid passphrase
- **THEN** the passphrase authentication middleware SHALL reject the request

#### Scenario: Refused same-name replacement
- **WHEN** a client uses the settings API while the built-in is the fallback in writer mode with a schema
- **THEN** GET and validation SHALL use the isolated view and normal masking. PUT and set-aside SHALL return 409 `plugin-settings:ambiguous-owner` without writes or renames. Existing unreadable GET and PUT errors SHALL take precedence

### Requirement: Settings rules belong to the loaded manifest

The rules that the plugin manager derives from a `settingsSchema` (schema version, `x-previous-names`, `x-legacy` and `writeOnly` fields) SHALL come from the manifest that is loaded under the name of the plugin. A manifest that is refused or replaced SHALL have no effect on them.

#### Scenario: Refused external plugin
- **GIVEN** a built-in plugin with a valid `settingsSchema`, and an external plugin of the same name whose schema declares another `x-schema-version`
- **WHEN** the external manifest is refused because of its `hooks`
- **THEN** the built-in plugin SHALL stay loaded, and its own schema SHALL govern the isolated fallback view. The shared file SHALL remain untouched

#### Scenario: Replacing plugin without a usable schema
- **WHEN** an external plugin replaces a built-in one, and its manifest has no `settingsSchema` or one that is refused
- **THEN** the rules of the built-in schema SHALL no longer apply

#### Scenario: Missing schema version in both manifests
- **WHEN** a built-in plugin and the external plugin that replaces it both omit `x-schema-version`
- **THEN** the system SHALL log the warning for each of the two manifests

#### Scenario: Fallback before and after registration
- **WHEN** the same-name external candidate fails parsing, validation, fragment checks, import or registration
- **THEN** the built-in registration callback, hooks, variables, routes and action visibility SHALL receive built-in defaults plus only an explicit saved `enabled: false`, even without a usable external schema

#### Scenario: Unknown and overlapping fields
- **WHEN** saved fields contain secrets, nested objects, legacy aliases or names also declared by the built-in schema
- **THEN** neither runtime settings nor list, settings, validation, warnings or logs SHALL expose these saved fields or use them to fill masked values

#### Scenario: External discovery failed
- **WHEN** a configured external directory cannot be enumerated for a reason other than absence
- **THEN** built-ins SHALL use the isolated fallback view and refuse shared settings writes until successful discovery, without leaking saved values

### Requirement: Setting an unreadable settings file aside

`POST /api/plugins/:name/settings/set-aside` SHALL refuse ambiguous ownership with HTTP 409. Otherwise it SHALL rename an unreadable `config.json` to `config.json.bak-<time>` in the same directory and answer with `{ "backup": <file name> }`. It SHALL leave a readable or missing file alone and answer with `{ "backup": null }`.

#### Scenario: Unreadable file is renamed
- **GIVEN** an unambiguous damaged `config.json`
- **WHEN** outside fallback a client sends `POST /api/plugins/:name/settings/set-aside`
- **THEN** the directory SHALL contain the old content under the returned name and no `config.json`
- **AND** a following `GET` SHALL return the defaults, and a following `PUT` SHALL create a new `config.json`

#### Scenario: Readable file
- **WHEN** outside fallback a client sends the request while `config.json` is readable or missing
- **THEN** the server SHALL answer with `{ "backup": null }` and rename nothing

#### Scenario: Renaming fails
- **WHEN** the file cannot be renamed
- **THEN** the server SHALL respond with 500 and a Problem Details body, and the file SHALL stay unchanged
