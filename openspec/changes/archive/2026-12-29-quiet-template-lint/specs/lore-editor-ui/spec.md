# lore-editor-ui

## MODIFIED Requirements

### Requirement: Passage Editor Interface

The system SHALL provide an editor for passage frontmatter fields and Markdown / Vento content. The content field SHALL be an instance of the shared `VentoCodeEditor.vue` component, not a plain `<textarea>`, and SHALL obtain its variable catalog from the template-variables API so the catalog matches the runtime lore render order. Frontmatter fields SHALL keep their existing input controls. Diagnostics SHALL surface as CodeMirror lint markers.

#### Scenario: Edit passage frontmatter and Vento content

- **WHEN** user clicks on a passage card to open the editor
- **THEN** the system SHALL display editable frontmatter fields for tags (with autocomplete), priority (numeric input), and enabled status (toggle)
- **AND** the passage content area SHALL be rendered by the shared `VentoCodeEditor.vue` component bound to the passage's content string
- **AND** the editor SHALL apply Vento syntax highlighting and theme-tokenised gutter colours consistent with the Template Editor
- **AND** `VentoCodeEditor.vue` SHALL be the same component used by `/settings/template-editor` and `/settings/prompt-editor`
- **AND** the frontmatter fields SHALL keep their existing input controls and SHALL NOT be wrapped in the Vento editor

#### Scenario: Lint request uses the source-form lore request

- **WHEN** the editor requests diagnostics for the loaded record
- **THEN** it SHALL send `{ kind: "lore", scope, series?, story?, source }`, where `scope` is `global` / `series` / `story` per the loaded record, and it SHALL request them on each edit rather than only on save

#### Scenario: Variable catalog matches runtime lore render order

- **WHEN** the editor loads its variable catalog
- **THEN** it SHALL use `GET /api/templates/variables?kind=lore&series=...&story=...`, whose contents are `lore_*` keys from `resolveLoreVariables()`, `series_name`, and `story_name`, and nothing else (no plugin variables, no `user_input`)

#### Scenario: Diagnostics cover every backend lore rule

- **WHEN** the backend returns diagnostics for the `lore` kind
- **THEN** the editor SHALL surface CodeMirror lint markers for `vento.unknown-variable`, `vento.parse-error`, `vento.message-nested`, and any other rule the backend emits for that kind

#### Scenario: Content editor flags unknown lore variables

- **GIVEN** the resolved lore tags for the current story include `character` but not `charcter`
- **WHEN** the user types `{{ lore_charcter }}` into the lore content editor
- **THEN** the editor SHALL surface a CodeMirror lint diagnostic with the `vento.unknown-variable` rule pointing at `lore_charcter`
- **AND** it SHALL surface none for a tag without a similar name, such as `{{ lore_weapon }}`, because the story may just have no passage with it

#### Scenario: Content editor recognises resolved lore tags

- **GIVEN** the resolved lore tags for the current story include `character` and `scenario`
- **WHEN** the user types `{{ lore_character }}` into the lore content editor
- **THEN** no `vento.unknown-variable` diagnostic SHALL be emitted for `lore_character`

#### Scenario: Plugin-only variables are unknown in lore scope

- **GIVEN** a plugin declares a `think_before_reply` fragment variable
- **WHEN** the user types `{{ think_before_reply }}` or `{{ user_input }}` into the lore content editor
- **THEN** the editor SHALL surface a `vento.unknown-variable` diagnostic for each name (because these are NOT in the lore catalog)

#### Scenario: Unsaved new passage skips lint network calls

- **WHEN** the user clicks "Create new passage" and the editor mounts with `filename = ""`
- **THEN** no `POST /api/templates/lint` request SHALL be issued
- **AND** the editor still applies syntax highlighting and autocomplete from the cached lore catalog

#### Scenario: Validate frontmatter input

- **WHEN** user enters invalid data in frontmatter fields (e.g., non-numeric priority, malformed tags)
- **THEN** the system displays validation errors and prevents saving until all fields contain valid data

#### Scenario: Content editor exposes save button behaviour unchanged

- **WHEN** the user edits the lore content via the Vento editor and clicks the existing "儲存" button
- **THEN** the save flow SHALL behave exactly as it did with the prior textarea — `PUT /api/lore/{scope-prefix}/{path}` is called with the new content and the same success / failure surface
