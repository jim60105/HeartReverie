# Spec delta: settings-page

## MODIFIED Requirements

### Requirement: Dynamic plugin settings tabs

The sidebar SHALL discover plugins declaring `settingsSchema` via `/api/plugins` (`hasSettings: true`) and render, for each, a link labelled with the manifest `displayName` and targeting `/settings/plugins/:name`, where `:name` is the plugin slug. The settings router SHALL register a wildcard child route `plugins/:name` that lazy-loads a generic `PluginSettingsPage.vue`. `SettingsLayout.vue` SHALL set each `PluginTab.label` from `displayName` and SHALL NOT fall back to `name`.

#### Scenario: Plugin with settings appears in sidebar with zh-TW label

- **WHEN** the user navigates to any `/settings/*` route and a loaded plugin (e.g. `chapter-bookmark`) declares `settingsSchema` and a manifest `displayName` of `"章節書籤"`
- **THEN** the sidebar SHALL display a `<router-link>` under the "外掛" section whose visible text is `章節書籤`
- **AND** the link's `:to` SHALL resolve to `/settings/plugins/chapter-bookmark` (using the plugin slug `name`, not `displayName`)
- **AND** the link's Vue `:key` SHALL be the slug `name`
- **AND** `reader-src/src/components/SettingsLayout.vue` SHALL construct each `PluginTab` view-model by reading `displayName` from the `/api/plugins` payload

#### Scenario: Plugin slug is preserved in route param

- **WHEN** the user clicks a plugin's sidebar link
- **THEN** the destination route SHALL be `/settings/plugins/<slug>` where `<slug>` is the plugin's `name` field
- **AND** bookmarked or shared URLs of the form `/settings/plugins/<slug>` SHALL continue to resolve correctly regardless of any change to that plugin's `displayName`

#### Scenario: Plugin settings page renders schema-driven form

- **WHEN** the user navigates to `/settings/plugins/sd-webui-image-gen`
- **THEN** the page SHALL fetch the plugin's settings schema and current values, and render form inputs matching the schema types (text for string, number input for integer/number, select for enum, checkbox for boolean)

#### Scenario: Settings saved via form submission

- **WHEN** the user modifies a field and clicks save on the plugin settings page
- **THEN** the page SHALL PUT the updated values to `/api/plugins/:name/settings` and display a success notification

#### Scenario: Dynamic dropdown options from x-options-url

- **WHEN** a schema field declares `x-options-url: "/api/plugins/sd-webui-image-gen/proxy/sd-models"`
- **THEN** the settings form SHALL fetch that URL and render the response as dropdown `<option>` elements for that field

#### Scenario: Backend plugin loader guarantees a non-empty displayName

- **GIVEN** a plugin manifest omits `displayName` or declares it empty
- **WHEN** the backend manifest loader processes `/api/plugins`
- **THEN** it SHALL reject the plugin, so every record returned by `/api/plugins` carries a non-empty `displayName`

#### Scenario: Settings storage key remains the slug

- **WHEN** the user saves settings for the plugin at `/settings/plugins/chapter-bookmark`
- **THEN** the persisted settings SHALL be stored under the slug `chapter-bookmark`, regardless of its `displayName`
