# plugin-settings

## Purpose

Defines the plugin settings storage, API endpoints, schema declaration, and frontend/backend integration contracts for per-plugin configurable settings.

## Requirements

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

### Requirement: Plugin settings schema declaration

Plugins SHALL declare `settingsSchema` in `plugin.json` as a JSON Schema object defining their configurable settings. The schema SHALL declare a top-level `x-schema-version` integer, support the extended keyword set plus documented `x-*` extensions, and be validated at load time against the structural constraints of `conditional-field-visibility`, `settings-migration-aids`, and `path-typed-settings-allowlist`. Unknown `x-*` keywords SHALL be ignored by the validator (superset policy).

#### Scenario: Plugin manager validates schema at load time

- **WHEN** the plugin manager loads a plugin with an invalid `settingsSchema` (any structural violation defined in this or sibling capabilities)
- **THEN** the manager SHALL reject the plugin with a descriptive validation error identifying the offending property path and the failing rule

#### Scenario: Unknown `x-*` keyword passes through

- **GIVEN** a schema declares a custom `x-display-hint: "compact"`
- **WHEN** the manifest is loaded and `GET /api/plugins/:name/settings-schema` is requested
- **THEN** the manager SHALL accept the manifest
- **AND** the response body SHALL include the unchanged `x-display-hint` keyword
- **AND** the frontend MAY consume that keyword via its widget descriptors

#### Scenario: `description` must be plain text

- **GIVEN** a schema field declares a `description`
- **WHEN** the plugin manager loads the manifest
- **THEN** the `description` SHALL be treated as plain text, because the system SHALL NOT support a Markdown variant in phase 1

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

### Requirement: Extended JSON Schema keyword support

The validator SHALL implement the documented JSON Schema keyword set (types, numeric bounds, string, array, object, composition, and annotation keywords) plus the `x-*` extensions. UI-only `x-*` keywords SHALL be ignored by the validator. The `format` keyword SHALL be limited to the whitelist `{"path", "color", "url", "email", "uuid"}`, with unknown formats ignored; `path` SHALL be enforced per `path-typed-settings-allowlist`.

#### Scenario: Unknown `format` is silently accepted

- **GIVEN** a field declares `format: "ipv4"` (not on the whitelist)
- **WHEN** the validator processes a value for that field
- **THEN** the validator SHALL NOT emit a `format` error

#### Scenario: Supported keyword set

- **WHEN** the validator processes a plugin settings schema
- **THEN** it SHALL support types `string`, `number`, `integer`, `boolean`, `array`, `object`, and `null`
- **AND** numeric `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, and `multipleOf`
- **AND** string `minLength`, `maxLength`, `pattern` (ECMAScript regex), and `format`
- **AND** array `items`, `minItems`, `maxItems`, and `uniqueItems`
- **AND** object `properties`, `required`, and `additionalProperties` (boolean only; phase 1 ignores schema form)
- **AND** composition `enum` and `const`
- **AND** annotations `title`, `description`, `default`, and `writeOnly`
- **AND** it MUST ignore the UI-only x-keywords `x-show-when`, `x-options-url`, `x-format`, `x-path-roots`, `x-previous-names`, `x-legacy`, and `x-schema-version`

#### Scenario: Unknown non-x keyword is ignored but logged

- **GIVEN** a schema declares a keyword that is neither standard nor `x-*`
- **WHEN** the validator processes the schema
- **THEN** the validator SHALL ignore the keyword without a validation error
- **AND** the server SHALL emit an `info` diagnostic naming the ignored keyword

#### Scenario: `writeOnly` field is masked in GET response

- **GIVEN** `config.json` contains `{ "apiKey": "sk-abc123" }`
- **AND** the schema declares `properties.apiKey.writeOnly: true`
- **WHEN** the client sends `GET /api/plugins/:name/settings`
- **THEN** the response body SHALL contain `"apiKey": null`
- **AND** every other field SHALL be returned unchanged

### Requirement: Structured validation error envelope

`PUT /api/plugins/:name/settings` SHALL return validation failures with HTTP status `400` and a body of the shape `{ "errors": [{ path, keyword, messageKey, params }], "warnings": [...] }`. The `warnings` array SHALL always be present (possibly empty) on both `400` and `200` responses, so clients can rely on a stable envelope shape. Each error SHALL carry a JSON-Pointer-shaped `path` within the request body, the failing `keyword`, a stable i18n `messageKey`, and the keyword's `params`.

#### Scenario: Validation failure includes structured details

- **WHEN** a `PUT` body contains an item whose `name` violates the schema's `pattern`
- **THEN** the `400` response body SHALL contain at least one error with `path` pointing at the violating value, `keyword: "pattern"`, a non-empty `messageKey`, and `params.pattern` equal to the regex source
- **AND** the body SHALL include a `warnings` array (possibly empty)
- **AND** `path` SHALL be JSON-Pointer-shaped (e.g. `items[0].name`) and `keyword` SHALL name the failing JSON Schema keyword (e.g. `pattern`, `minLength`, `format`, `required`, `enum`)

#### Scenario: Frontend renders messageKey with a generic fallback

- **GIVEN** an error response carrying `messageKey`, `keyword`, and `params`
- **WHEN** the frontend displays the failure
- **THEN** it SHALL look up `messageKey` in its i18n table
- **AND** if the key is missing, it SHALL fall back to a generic message including `keyword` and `params`

### Requirement: Two-phase validation with `_changedPaths`

`PUT /api/plugins/:name/settings` SHALL accept an optional top-level `_changedPaths: string[]`, which SHALL NOT be persisted or validated against the user-facing schema. The server SHALL always compute the actual diff against on-disk `config.json` and union it with caller-supplied `_changedPaths` into a blocking scope. With only warnings it SHALL persist the validated body and return `200`; with any blocking error it SHALL return `400` and write nothing.

#### Scenario: Errors outside the changed scope are demoted to warnings

- **GIVEN** `config.json` already contains an entry with a pre-existing pattern violation at `items[3].name`
- **WHEN** the client sends `PUT` with `_changedPaths: ["items[0]"]` and `items[3]` unchanged from disk
- **THEN** the server SHALL respond `200`
- **AND** the response body SHALL contain a `warnings` array with the `items[3].name` error
- **AND** `errors` SHALL be empty
- **AND** the file SHALL be written
- **AND** the response body SHALL be `{ "errors": [], "warnings": [...] }`

#### Scenario: Changed paths is not persisted or schema-validated

- **GIVEN** a `PUT` body carrying `_changedPaths: ["items[0]"]`
- **WHEN** the save succeeds
- **THEN** `config.json` SHALL NOT contain `_changedPaths`
- **AND** `_changedPaths` SHALL NOT be validated against the user-facing schema, only its `string[]` shape

#### Scenario: Blocking containment rule

- **GIVEN** a blocking scope entry `scope`
- **WHEN** the server classifies an error at `path`
- **THEN** the error SHALL be blocking when `path === scope` or `path` starts with `scope` followed by `.` or `[`
- **AND** every other error `path` SHALL be a warning

#### Scenario: Errors inside the caller-stated changed scope block the save

- **GIVEN** the same pre-existing state
- **WHEN** the client sends `PUT` with `_changedPaths: ["items[3]"]` and the violation at `items[3].name` unchanged
- **THEN** the server SHALL respond `400` with `errors[0].path = "items[3].name"`
- **AND** the file SHALL NOT be written

#### Scenario: Under-stated `_changedPaths` cannot mask a real change failure

- **GIVEN** `config.json` has a valid `items[0].name = "alice"`
- **WHEN** the client sends `PUT` changing `items[0].name` to an invalid value, but with `_changedPaths: ["unrelated"]`
- **THEN** the server SHALL detect the actual diff at `items[0].name`, add it to the blocking scope
- **AND** respond `400` with `errors[0].path = "items[0].name"`

#### Scenario: Malformed `_changedPaths` is rejected

- **WHEN** the client sends `PUT` with `_changedPaths: "items[0]"` (string, not array)
- **THEN** the server SHALL respond `400` with `errors[0].path = "_changedPaths"` and `errors[0].keyword = "type"`
- **AND** the body SHALL report `keyword: "type"` at `path: "_changedPaths"`

### Requirement: `POST /api/plugins/:name/settings/validate` endpoint

The server SHALL expose `POST /api/plugins/:name/settings/validate`. The request body SHALL be the candidate settings (same shape as `PUT`). The response SHALL always have HTTP status `200` and a body of the shape `{ "errors": [...], "warnings": [...] }` using the same error envelope as `PUT`. The endpoint SHALL NOT persist anything.

The endpoint SHALL be protected by the passphrase authentication middleware. The endpoint SHALL return `404` when the plugin does not declare `settingsSchema`.

#### Scenario: Validate endpoint never writes config

- **WHEN** a client sends `POST /api/plugins/:name/settings/validate` with any body
- **THEN** `config.json` SHALL NOT be modified

#### Scenario: Validate endpoint returns 200 even on validation failure

- **WHEN** the body fails validation
- **THEN** the response status SHALL be `200`
- **AND** the response body SHALL contain a non-empty `errors` array

### Requirement: `GET /api/plugins/:name/settings/schema-meta` endpoint

The server SHALL expose `GET /api/plugins/:name/settings/schema-meta`. The response body SHALL contain a JSON object with at least:

- `schemaVersion: number` — the manifest's `x-schema-version` (or `1` after auto-migration)
- `pathRoots: string[]` — the effective hard-coded root allowlist for `format: "path"` fields (sandbox roots resolved to repository-relative paths)
- `formats: string[]` — the supported `format` values for this server version

#### Scenario: Schema-meta returns the hard-coded path root list

- **WHEN** a client sends `GET /api/plugins/:name/settings/schema-meta` for any plugin with a schema
- **THEN** the response body's `pathRoots` SHALL be exactly `["playground/lore/", "playground/chapters/", "playground/_plugins/<pluginName>/"]` in the documented order

### Requirement: Plugin settings routes are writer-mode-only

`GET`, `PUT`, `POST /validate`, `POST /set-aside`, and `GET /schema-meta` for plugin settings SHALL be served only when the server is running in writer mode (full reader+writer build). When running in reader-only mode, the routes SHALL respond `404`.

#### Scenario: Reader-only deployment hides settings routes

- **GIVEN** the server is configured as reader-only
- **WHEN** a client sends `GET /api/plugins/:name/settings` or `POST /api/plugins/:name/settings/set-aside`
- **THEN** the server SHALL respond `404`

### Requirement: Legacy disk warnings on GET

`GET /api/plugins/:name/settings` SHALL include an `x-legacy-warnings: ValidationError[]` sibling field whenever the on-disk `config.json` contains values violating the current schema, and SHALL still respond `200`. The field SHALL be omitted or empty when the disk is clean, and SHALL NOT include errors caused by `x-previous-names`-renamed values that successfully migrated in memory. The warnings SHALL use the same error shape as the PUT envelope.

#### Scenario: Legacy disk violation is exposed but does not block GET

- **GIVEN** `config.json` contains `items[2].name = "INVALID-CAPS"` which violates the schema's `pattern`
- **WHEN** the client sends `GET /api/plugins/:name/settings`
- **THEN** the server SHALL respond `200`
- **AND** the response body SHALL contain `x-legacy-warnings` with at least one error at `path: "items[2].name"`
- **AND** each warning SHALL use the same error shape as the PUT envelope
- **AND** warnings caused by `x-previous-names`-renamed values that migrated in memory SHALL NOT appear

#### Scenario: Clean disk omits the field

- **GIVEN** `config.json` fully satisfies the schema
- **WHEN** the client sends `GET /api/plugins/:name/settings`
- **THEN** `x-legacy-warnings` SHALL be absent or an empty array

### Requirement: `writeOnly` rename ordering

When a property declares BOTH `x-previous-names` AND `writeOnly: true`, the server SHALL apply rename migration first, then `writeOnly` masking of the migrated value to `null` in the GET response, leaving the on-disk file unmodified. A `PUT` whose value for such a field is `null` SHALL be interpreted as "keep the existing disk value" held at either the new key or a matching `x-previous-names` key; a later successful save SHALL persist it under the new key and clear the legacy key.

#### Scenario: Renamed writeOnly field is migrated then masked

- **GIVEN** `config.json` contains `{ "oldApiKey": "sk-secret" }`
- **AND** the schema declares `properties.newApiKey.x-previous-names: ["oldApiKey"]` AND `properties.newApiKey.writeOnly: true`
- **WHEN** the client sends `GET /api/plugins/:name/settings`
- **THEN** the response body SHALL contain `"newApiKey": null`
- **AND** the response body SHALL NOT contain `"oldApiKey"` or the literal secret value
- **AND** `config.json` SHALL remain unchanged
- **AND** the rename migration SHALL move the legacy key's value to the new name in memory before the masking is applied

#### Scenario: PUT null on renamed writeOnly field keeps the legacy value

- **GIVEN** the setup above
- **WHEN** the client sends `PUT` with `{ "newApiKey": null }`
- **THEN** the server SHALL respond `200`
- **AND** the new `config.json` SHALL contain `"newApiKey": "sk-secret"` (migrated from `oldApiKey`)
- **AND** the new `config.json` SHALL NOT contain `oldApiKey`

### Requirement: Plugin API routes

Backend modules MAY export a `registerRoutes(context)` function. The core SHALL call it with the application and the base path `/api/plugins/:name`, and requests to these routes SHALL pass the passphrase check. This allows plugins to expose custom HTTP endpoints (e.g., proxy to external services).

#### Scenario: Plugin routes are accessible at `/api/plugins/:name/custom-path`

- **GIVEN** a plugin exports a `registerRoutes` function that registers a handler at `/proxy/sd-models`
- **WHEN** a client sends a request to `GET /api/plugins/:name/proxy/sd-models` with a valid passphrase
- **THEN** the server SHALL route the request to the plugin's handler and return its response

#### Scenario: Plugin routes are protected by passphrase

- **GIVEN** a plugin has registered custom routes
- **WHEN** a client sends a request to a plugin route without a valid passphrase
- **THEN** the server SHALL respond with 401

### Requirement: Settings-aware prompt-fragment rendering

`PluginManager.getPromptVariables()` SHALL consult each plugin's resolved settings before including any `promptFragments[].file` contribution. When the resolved `settings.enabled === false`, it SHALL skip every fragment of that plugin. The same gate SHALL apply in `PluginManager.getDynamicVariables()`: with `enabled === false`, the engine MUST NOT invoke the plugin's dynamic-variable provider. The names SHALL stay undefined, which a template renders as empty text.

#### Scenario: Disabled plugin contributes nothing to assembled prompt

- **WHEN** a plugin's resolved `enabled` is `false`
- **AND** the engine assembles a system prompt
- **THEN** none of the plugin's `promptFragments[]` files appear in the rendered output
- **AND** `PluginManager.getPromptVariables()` SHALL consult each plugin's resolved settings before including any `manifest.promptFragments[].file` contribution
- **AND** none of the plugin's `getDynamicVariables()` output appears in the rendered output
- **AND** `plugin_fragments` SHALL contain no entry for the unnamed fragments of the plugin
- **AND** every name the disabled plugin's dynamic-variable provider would have set SHALL be undefined, so that `{{ if name }}` is false and `{{ name }}` renders as empty text

### Requirement: Frontend `register` context exposes resolved plugin settings

The frontend hook-dispatcher SHALL pass a register context with shape `{ register, on, getSettings }` in addition to any pre-existing fields. `getSettings(name?)` SHALL return a deep-frozen, synchronous snapshot of the most recently resolved settings for the plugin, or another named plugin's settings when called with that name. The dispatcher SHALL update the underlying store on every `plugin-settings:changed` event so later hook invocations see the latest values.

#### Scenario: Plugin reads its own settings during a frontend-render hook

- **WHEN** a plugin's frontend `register()` runs and calls `context.getSettings()`
- **THEN** the return value is the resolved settings object for that plugin
- **AND** the object is frozen (mutation throws in strict mode / has no effect otherwise)
- **AND** the value SHALL be returned synchronously, not as a Promise

#### Scenario: `getSettings` reads another plugin by name

- **WHEN** a plugin's hook calls `context.getSettings("other-plugin")`
- **THEN** the return value SHALL be that plugin's most recently resolved settings

### Requirement: `plugin-settings:changed` broadcast

A successful `PUT /api/plugins/:name/settings` SHALL make the reader emit `plugin-settings:changed` with `{ name, settings }`, in which top-level `writeOnly` fields are `null`; a failed one SHALL NOT. The settings store SHALL refresh its cached entry for `name` from it without a fetch. The chapter renderer SHALL debounce 50 ms and re-dispatch `frontend-render` and `display-strip-tags` for the currently-mounted chapter when the changed plugin contributes to either hook.

#### Scenario: Settings save triggers re-render

- **WHEN** the user saves new settings on the plugin-settings page
- **AND** the PUT returns 2xx
- **THEN** the chapter view updates within 100 ms without a page reload
- **AND** the settings store SHALL refresh its cached entry from the event payload with no follow-up fetch and bump the reactive revision counter
- **AND** the action-button strip SHALL re-fetch `/api/plugins/action-buttons`

#### Scenario: New value of a write-only field
- **WHEN** the user types a new value into a field with `writeOnly: true` and saves it successfully
- **THEN** the `PUT` request SHALL contain the value, and the payload of the event SHALL contain `null` for the field

#### Scenario: Failed save does not broadcast

- **WHEN** `PUT /api/plugins/:name/settings` responds with a non-2xx status
- **THEN** no `plugin-settings:changed` event SHALL be emitted

### Requirement: Settings-aware action-button visibility

`GET /api/plugins/action-buttons` SHALL filter out every button whose owning plugin's resolved `enabled` is `false`.

The frontend hook dispatcher SHALL additionally no-op every `action-button:click` invocation when the originating plugin's `context.getSettings().enabled` is `false`, as a stale-cache safety net.

#### Scenario: Disabled plugin's button is hidden

- **WHEN** a plugin's `enabled` is `false` and the reader requests action buttons
- **THEN** none of that plugin's buttons appear in the response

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

### Requirement: Write-only settings are masked in every response

A top-level field that the schema marks as `writeOnly` SHALL be `null` in every response of the core that contains saved settings: `GET /api/plugins` and `GET /api/plugins/:name/settings`. Sending the masked settings back SHALL keep the saved value.

#### Scenario: List of plugins
- **GIVEN** a plugin with a saved value for a `writeOnly` field
- **WHEN** a client sends `GET /api/plugins`
- **THEN** the field SHALL be `null` in `settings`, and the response SHALL NOT contain the saved value

#### Scenario: Masked settings are saved
- **WHEN** a client sends the `settings` of this list with another changed field to `PUT /api/plugins/:name/settings`
- **THEN** `config.json` SHALL contain the changed field and the old value of the `writeOnly` field
