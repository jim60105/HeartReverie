# template-editor

## ADDED Requirements

### Requirement: Variables that may be absent cause no warning

`POST /api/templates/lint` SHALL NOT report a variable as `vento.unknown-variable` when the template names it in an `if` or `else if` tag, binds it in a `for` tag, or names it only in a comment. It SHALL report a `lore_*` variable that is not in the catalog only when its name nearly matches a name in the catalog, by the rule that `findMisspelledVariables()` uses.

#### Scenario: Name that the template tests
- **WHEN** the source is `{{ if series_summary }}{{ series_summary }}{{ /if }}` and no plugin provides `series_summary`
- **THEN** `diagnostics[]` SHALL be empty

#### Scenario: Names in a longer condition
- **WHEN** the source is `{{ if !status || mood == "sad" }}{{ status }}{{ mood }}{{ /if }}` and no plugin provides `status` or `mood`
- **THEN** `diagnostics[]` SHALL contain no `vento.unknown-variable` warning

#### Scenario: Names of a loop
- **WHEN** the source reads the loop variables of `{{ for item of plugin_fragments }}`, of the same tag with a trimming dash, `{{- for`, or of `{{ for i, item of plugin_fragments || [] }}`
- **THEN** `diagnostics[]` SHALL contain no warning about the loop variables

#### Scenario: Comment over several tags
- **WHEN** an unknown name occurs only between `{{#` and `#}}`, also inside another tag there
- **THEN** `diagnostics[]` SHALL contain no `vento.unknown-variable` warning about it, and later diagnostics SHALL still have the correct line and column

#### Scenario: Lore variables
- **GIVEN** the only lore tag of the story is `character`
- **WHEN** the source reads `{{ lore_weapon }}` and `{{ lore_charcter }}`
- **THEN** `diagnostics[]` SHALL contain a warning about `lore_charcter` and none about `lore_weapon`

## MODIFIED Requirements

### Requirement: Variable catalog introspection endpoint

The system SHALL provide `GET /api/templates/variables?kind=&series=&story=&pluginName=` returning a list of variables from the engine core set, plugin manifest `promptFragments[].variable` and `parameters` declarations, plugin `getDynamicVariables()` returns, and lore `lore_*` variables. `kind` SHALL accept `system | plugin-fragment | lore | prompt-message-body` and SHALL default to `system`. The catalog SHALL match `buildVariableCatalog(kind, { series, story, pluginName })`.

#### Scenario: Returns merged catalog with source attribution

- **GIVEN** plugins contributing fragment variables and dynamic variables exist
- **WHEN** the caller `GET /api/templates/variables?series=demo&story=ch01`
- **THEN** the response `variables[]` contains entries with `{ name, type, source, pluginName? }`
- **AND** `source` is one of `"core" | "lore" | "plugin-fragment" | "plugin-dynamic" | "vento-helper"`
- **AND** core variables (`previous_context`, `user_input`, `isFirstRound`, `series_name`, `story_name`, `plugin_fragments`) appear with `source: "core"`
- **AND** lore variables `lore_<tag>` appear with `source: "lore"`

### Requirement: Source-form lint kinds and message wrapping

`kind` SHALL be `system | plugin-fragment | lore | prompt-message-body`. `kind=lore` SHALL require `scope` of `global | series | story` with `series`/`story` supplied as the scope requires; `kind=plugin-fragment` SHALL require `pluginName`; `kind=prompt-message-body` SHALL require `role` of `system | user | assistant` and lint a buffer wrapped in `{{ message "<role>" }}`. Wrapper-interior diagnostics SHALL be dropped and remaining offsets translated back to the original `source`.

#### Scenario: Source-form lint with kind=lore uses the lore catalog

- **GIVEN** a plugin provides the variable `status_panel`
- **WHEN** the caller posts `{ kind: "lore", scope: "story", series: "demo", story: "intro", source: "{{ status_panel }}" }`
- **THEN** `diagnostics[]` contains one `vento.unknown-variable` warning naming `status_panel`
- **AND** the same source posted with `kind: "system"` would NOT produce that warning, because only the lore scope excludes plugin variables

#### Scenario: Source-form lint with kind=prompt-message-body detects nested message tag

- **WHEN** the caller posts `{ kind: "prompt-message-body", role: "system", source: "{{ message \"user\" }}foo{{ /message }}" }`
- **THEN** the backend SHALL synthesize the parse buffer `{{ message "system" }}\n{{ message "user" }}foo{{ /message }}\n{{ /message }}`
- **AND** `diagnostics[]` contains a `vento.message-nested` error whose `line`/`column` reference the user-typed `{{ message "user" }}` token in the original `source` (not the synthetic wrapper)

#### Scenario: Source-form lint without role rejects prompt-message-body

- **WHEN** the caller posts `{ kind: "prompt-message-body", source: "anything" }` without `role`
- **THEN** the response status is `400`
- **AND** the error body identifies the missing `role` field

#### Scenario: Diagnostics inside the synthetic wrapper are dropped

- **WHEN** a `kind=prompt-message-body` lint produces a diagnostic whose offset lies inside the injected `{{ message "<role>" }}` wrapper
- **THEN** that diagnostic SHALL be omitted from the response
- **AND** every diagnostic returned SHALL have line/column positions referencing the original user-supplied `source`
