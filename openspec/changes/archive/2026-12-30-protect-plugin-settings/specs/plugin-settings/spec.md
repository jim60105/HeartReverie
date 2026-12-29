# Plugin settings

## ADDED Requirements

### Requirement: Unreadable settings files are not overwritten

A `config.json` that exists but cannot be read, or does not contain a JSON object, SHALL be treated as unreadable. The server SHALL NOT write to it: reading and saving the settings through the API SHALL fail with HTTP 409 and a Problem Details body of the type `plugin-settings:unreadable`, and `saveSettings()` SHALL throw. `getSettings()` SHALL return the defaults, so the plugin keeps running. A missing file SHALL count as empty.

#### Scenario: Damaged file
- **GIVEN** a `config.json` that is cut off, empty, or contains an array
- **WHEN** a client sends `GET` or `PUT /api/plugins/:name/settings`, also with a body that the schema refuses
- **THEN** the server SHALL respond with 409, name the path of the file below `playground/` in `detail`, and leave the file unchanged
- **AND** neither the response nor the log SHALL contain text from the file

#### Scenario: Unsupported schema version
- **WHEN** a client sends `GET` or `PUT /api/plugins/:name/settings` while the file is damaged and the plugin declares an unsupported `x-schema-version`
- **THEN** the server SHALL respond as for a damaged file, which takes precedence over the answers of the requirement "Mandatory `x-schema-version`"

#### Scenario: A read fails during a save
- **GIVEN** a readable `config.json` with a value for a `writeOnly` field
- **WHEN** a client or a plugin saves settings with `null` for this field, and one of the reads that the save needs fails
- **THEN** the save SHALL fail as for a damaged file, and the file SHALL stay unchanged

#### Scenario: Plugin reads and saves its settings
- **WHEN** a plugin calls `getSettings()` and then `saveSettings()` while its `config.json` is damaged
- **THEN** the first call SHALL return the defaults, and the second SHALL throw and leave the file unchanged

#### Scenario: Validation
- **WHEN** a client sends `POST /api/plugins/:name/settings/validate` while the file is damaged
- **THEN** the server SHALL respond with 200 and validate the body as if no settings were saved

#### Scenario: List of plugins
- **WHEN** a client sends `GET /api/plugins` while the `config.json` of a plugin with a `settingsSchema` is damaged
- **THEN** the server SHALL list the plugin with its default `settings` and `settingsUnreadable: true`; for every other plugin `settingsUnreadable` SHALL be `false`

### Requirement: Setting an unreadable settings file aside

`POST /api/plugins/:name/settings/set-aside` SHALL rename an unreadable `config.json` to `config.json.bak-<time>` in the same directory and answer with `{ "backup": <file name> }`. It SHALL leave a readable or missing file alone and answer with `{ "backup": null }`.

#### Scenario: Unreadable file is renamed
- **GIVEN** a damaged `config.json`
- **WHEN** a client sends `POST /api/plugins/:name/settings/set-aside`
- **THEN** the directory SHALL contain the old content under the returned name and no `config.json`
- **AND** a following `GET` SHALL return the defaults, and a following `PUT` SHALL create a new `config.json`

#### Scenario: Readable file
- **WHEN** a client sends the request while `config.json` is readable or missing
- **THEN** the server SHALL answer with `{ "backup": null }` and rename nothing

#### Scenario: Renaming fails
- **WHEN** the file cannot be renamed
- **THEN** the server SHALL respond with 500 and a Problem Details body, and the file SHALL stay unchanged

### Requirement: Write-only settings are masked in every response

A top-level field that the schema marks as `writeOnly` SHALL be `null` in every response of the core that contains saved settings: `GET /api/plugins` and `GET /api/plugins/:name/settings`. Sending the masked settings back SHALL keep the saved value.

#### Scenario: List of plugins
- **GIVEN** a plugin with a saved value for a `writeOnly` field
- **WHEN** a client sends `GET /api/plugins`
- **THEN** the field SHALL be `null` in `settings`, and the response SHALL NOT contain the saved value

#### Scenario: Masked settings are saved
- **WHEN** a client sends the `settings` of this list with another changed field to `PUT /api/plugins/:name/settings`
- **THEN** `config.json` SHALL contain the changed field and the old value of the `writeOnly` field

## MODIFIED Requirements

### Requirement: Plugin settings storage

Plugin settings SHALL be stored at `playground/_plugins/<pluginName>/config.json`. The directory SHALL be created on first `PUT` request if it does not already exist. The file SHALL contain a JSON object. What happens when it does not is described in the requirement "Unreadable settings files are not overwritten".

#### Scenario: Settings GET returns defaults when no config exists

- **GIVEN** a plugin declares `settingsSchema` with default values
- **AND** no `config.json` file exists for that plugin
- **WHEN** a client sends `GET /api/plugins/:name/settings`
- **THEN** the server SHALL respond with 200 and the default values derived from the schema

#### Scenario: Settings GET returns saved config when it exists

- **GIVEN** a plugin has a saved `config.json`
- **WHEN** a client sends `GET /api/plugins/:name/settings`
- **THEN** the server SHALL respond with 200 and the saved configuration values

### Requirement: Plugin settings API endpoints

The server SHALL expose, below `/api/plugins/:name`, `GET` and `PUT /settings`, `POST /settings/validate`, `POST /settings/set-aside`, `GET /settings-schema`, and `GET /settings/schema-meta`. All endpoints SHALL require passphrase authentication and SHALL return `404` when the plugin declares no `settingsSchema` or when the server runs in reader-only mode. Validation failures of `PUT` SHALL use the structured validation error envelope.

#### Scenario: Settings PUT saves valid config

- **GIVEN** a plugin declares `settingsSchema`
- **WHEN** a client sends `PUT /api/plugins/:name/settings` with a body that passes schema validation (including two-phase validation)
- **THEN** the server SHALL save the validated body (with `_changedPaths` stripped) to `playground/_plugins/<pluginName>/config.json` and respond with `200` and a body of `{ "warnings": [...] }`
- **AND** the body SHALL be validated against the plugin's `settingsSchema` before saving

#### Scenario: Settings PUT rejects invalid config with 400

- **GIVEN** a plugin declares `settingsSchema`
- **WHEN** a client sends `PUT /api/plugins/:name/settings` with a body whose blocking errors exist
- **THEN** the server SHALL respond with `400` and a body of `{ "errors": [...], "warnings": [...] }` per the structured envelope

#### Scenario: Settings API returns 404 for plugins without settingsSchema

- **WHEN** a client sends `GET /api/plugins/:name/settings` for a plugin that does not declare `settingsSchema`
- **THEN** the server SHALL respond with `404`

#### Scenario: GET merges defaults, masks writeOnly, and migrates legacy names

- **GIVEN** a schema declaring defaults, a saved `config.json`, a `writeOnly` field, and an `x-previous-names` legacy key
- **WHEN** a client sends `GET /api/plugins/:name/settings`
- **THEN** the response SHALL merge schema defaults with the saved values from `config.json`
- **AND** `writeOnly` fields SHALL be masked as `null`
- **AND** the `x-previous-names` migration SHALL be applied in memory only

#### Scenario: Settings-schema returns the declared schema with x-* keywords intact

- **GIVEN** a plugin declares `settingsSchema` including custom `x-*` keywords
- **WHEN** a client sends `GET /api/plugins/:name/settings-schema`
- **THEN** the response SHALL return the declared JSON Schema for frontend form generation, with every `x-*` keyword passed through unchanged

#### Scenario: Every settings endpoint requires passphrase authentication

- **WHEN** a client calls any plugin-settings endpoint without a valid passphrase
- **THEN** the passphrase authentication middleware SHALL reject the request

### Requirement: Plugin settings routes are writer-mode-only

`GET`, `PUT`, `POST /validate`, `POST /set-aside`, and `GET /schema-meta` for plugin settings SHALL be served only when the server is running in writer mode (full reader+writer build). When running in reader-only mode, the routes SHALL respond `404`.

#### Scenario: Reader-only deployment hides settings routes

- **GIVEN** the server is configured as reader-only
- **WHEN** a client sends `GET /api/plugins/:name/settings` or `POST /api/plugins/:name/settings/set-aside`
- **THEN** the server SHALL respond `404`
