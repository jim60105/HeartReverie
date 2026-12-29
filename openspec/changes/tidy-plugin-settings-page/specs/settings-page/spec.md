## MODIFIED Requirements

### Requirement: Plugin settings page renders zh-TW displayName in heading and save notification

`reader-src/src/components/PluginSettingsPage.vue` SHALL render the page-title heading and the save-success notification body using the current plugin's `displayName` (the zh-TW manifest label), not the slug. All non-visible identifiers — the route param, `/api/plugins/:name/...` API URLs, the settings-storage key, and the `name` emitted on `plugin-settings:changed` — SHALL keep using the slug. `displayName` SHALL be read from the `/api/plugins` payload by matching the route slug.

#### Scenario: Plugin settings page heading renders displayName

- **WHEN** the user navigates to `/settings/plugins/dialogue-colorize` and the plugin's manifest declares `displayName: "對話著色"`
- **THEN** the page SHALL render `<h2 class="page-title">對話著色 設定</h2>`
- **AND** the heading SHALL NOT contain the slug `dialogue-colorize`

#### Scenario: Save notification uses displayName

- **WHEN** the user saves changes on the plugin settings page for `dialogue-colorize` (with `displayName: "對話著色"`) and the PUT request succeeds
- **THEN** the success toast body SHALL include `對話著色` (the `displayName`)
- **AND** the toast body SHALL NOT include the slug `dialogue-colorize`

#### Scenario: API URLs and route param continue to use the slug

- **WHEN** the user is on `/settings/plugins/dialogue-colorize` and the page issues fetches for schema, settings, schema-meta, and validation, or PUTs the save request
- **THEN** every request URL SHALL be of the form `/api/plugins/dialogue-colorize/...` (the slug `name`, unchanged)
- **AND** the `plugin-settings:changed` event emitted after a successful save SHALL carry `name: "dialogue-colorize"` (the slug, not the `displayName`)
- **AND** route resolution, browser history, and shared/bookmarked URLs SHALL be unaffected by any change to that plugin's `displayName`
- **AND** the route param SHALL be `pluginName`, used unchanged as the URL parameter, Vue `:key`, and settings-storage key

### Requirement: Only the latest validation counts

The plugin settings page SHALL ignore the answer to a live validation request when it has sent a newer one or when the user has reset the form since.

#### Scenario: Answers arrive in the wrong order
- **WHEN** the answer to an older validation reports an error after the answer to a newer one reported none
- **THEN** the page SHALL show no error and its save button SHALL stay enabled

#### Scenario: Form is reset before the validation starts
- **WHEN** the user edits a field and resets the form before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit

#### Scenario: Form is reset before the answer arrives
- **WHEN** the answer to a validation request reports an error after the user has reset the form
- **THEN** the page SHALL show no error and its save button SHALL stay enabled

## ADDED Requirements

### Requirement: A failed save is reported and keeps the edits

When saving plugin settings fails, the reader SHALL show an error notification that contains the `displayName` of the plugin and the reason, also when the user has left the page since. The page SHALL keep showing the form with the edits of the user.

#### Scenario: Server reports an error
- **WHEN** the user saves changed settings and the server answers with an error
- **THEN** the reader SHALL show an error notification
- **AND** the fields SHALL still contain the changed values

#### Scenario: Server rejects a field
- **WHEN** the server answers with a list of errors for single fields
- **THEN** the page SHALL show these errors, and the reader SHALL show an error notification

#### Scenario: Save fails after the page was left
- **WHEN** the user leaves the page while a save request is running, and the request then fails
- **THEN** the reader SHALL show an error notification
