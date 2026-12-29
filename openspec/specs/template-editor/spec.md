# template-editor Specification

## Purpose

Provides a browser-based Template Editor for the engine system prompt, plugin prompt fragments, and lore passages — listing and reading templates, introspecting the available variable catalog, linting and previewing Vento sources against fixtures, and saving through atomic writes with backups.

## Requirements

### Requirement: Templates listing endpoint

The system SHALL provide `GET /api/templates` returning all editable / inspectable template references including the engine system prompt, every plugin promptFragment, and every lore passage, each carrying an `editable` flag.

#### Scenario: Returns engine system prompt, plugin fragments, and lore passages

- **GIVEN** the engine container is running with at least one plugin contributing `promptFragments` and a story with lore files
- **WHEN** the caller `GET /api/templates` with a valid passphrase
- **THEN** the response contains a `templates: TemplateRef[]` array
- **AND** each `TemplateRef` has fields `{ id, label, path, kind, pluginName?, loreScope?, editable, sizeBytes }`
- **AND** `kind` is one of `"system" | "plugin-fragment" | "lore"`
- **AND** plugin-fragment entries have `editable === false`
- **AND** system and lore entries have `editable === true`

#### Scenario: Rejects unauthenticated request

- **WHEN** the caller `GET /api/templates` without a valid passphrase
- **THEN** the response status is `401`

#### Scenario: Lists every lore passage regardless of loaded story

- **GIVEN** playground contains `_lore/world.md`, `series-a/_lore/character/alice.md`, and `series-a/story-1/_lore/scene/opening.md`
- **WHEN** the caller `GET /api/templates` (with or without `series`/`story` query parameters)
- **THEN** `entries[]` includes all three with `templatePath` values
  `lore:global:world.md`, `lore:series:series-a:character/alice.md`, and `lore:story:series-a:story-1:scene/opening.md`
- **AND** directories whose name starts with `_` or equals `lost+found` are skipped
- **AND** CJK series/story directory names (e.g. `艾爾瑞亞`) are walked and listed

### Requirement: Template source read endpoint

The system SHALL provide `GET /api/templates/source?templatePath=<path>` returning `{ templatePath, source }` for any template kind enumerated by `GET /api/templates`. The endpoint SHALL be read-only and SHALL apply the same path-safety rules as `PUT /api/templates`. Plugin-fragment paths SHALL be readable even though `PUT` refuses them with `403`. Files that do not yet exist SHALL return `source: ""` with HTTP 200 rather than `404`, so the editor can offer a blank buffer.

#### Scenario: Reads existing template source

- **GIVEN** `system.md` already exists with content "Hello"
- **WHEN** the caller `GET /api/templates/source?templatePath=system.md` with a valid passphrase
- **THEN** the response is `{ templatePath: "system.md", source: "Hello" }`

#### Scenario: Returns empty source for missing file

- **GIVEN** `system.md` (PROMPT_FILE) does not exist
- **AND** `ROOT_DIR/system.md` (engine default) also does not exist
- **WHEN** the caller `GET /api/templates/source?templatePath=system.md`
- **THEN** the response status is `200` and `source` is `""`

#### Scenario: Falls back to engine default system.md

- **GIVEN** `system.md` (PROMPT_FILE) does not exist
- **AND** `ROOT_DIR/system.md` exists with content "Default"
- **WHEN** the caller `GET /api/templates/source?templatePath=system.md`
- **THEN** the response is `{ templatePath: "system.md", source: "Default" }`
- **AND** `GET /api/templates` reports the system entry with `sizeBytes === byteLength("Default")`

#### Scenario: Reads plugin-fragment source even though PUT is forbidden

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:fragments/think.md`
- **THEN** the response status is `200` and `source` contains the fragment file contents

#### Scenario: Rejects path-traversal attempts

- **WHEN** the caller `GET /api/templates/source?templatePath=lore:global:../../etc/passwd`
- **THEN** the response status is `400`

### Requirement: Variable catalog introspection endpoint

The system SHALL provide `GET /api/templates/variables?kind=&series=&story=&pluginName=` returning a list of variables from the engine core set, plugin manifest `promptFragments[].variable` and `parameters` declarations, plugin `getDynamicVariables()` returns, and lore `lore_*` variables. `kind` SHALL accept `system | plugin-fragment | lore | prompt-message-body` and SHALL default to `system`. The catalog SHALL match `buildVariableCatalog(kind, { series, story, pluginName })`.

#### Scenario: Returns merged catalog with source attribution

- **GIVEN** plugins contributing fragment variables and dynamic variables exist
- **WHEN** the caller `GET /api/templates/variables?series=demo&story=ch01`
- **THEN** the response `variables[]` contains entries with `{ name, type, source, pluginName? }`
- **AND** `source` is one of `"core" | "lore" | "plugin-fragment" | "plugin-dynamic" | "vento-helper"`
- **AND** core variables (`previous_context`, `user_input`, `isFirstRound`, `series_name`, `story_name`, `plugin_fragments`) appear with `source: "core"`
- **AND** lore variables `lore_<tag>` appear with `source: "lore"`

### Requirement: Variable catalog composition per kind

The catalog SHALL be composed per `kind`. `system` and `prompt-message-body` return core, plugin-fragment, plugin-parameter, plugin-dynamic and lore entries; `lore` returns only `lore_<tag>` plus `series_name` and `story_name`; `plugin-fragment` returns core, plugin-fragment, plugin-parameter and plugin-dynamic entries. The `lore` kind SHALL exclude plugin and engine message variables.

#### Scenario: kind=lore returns the restricted lore catalog

- **GIVEN** the story `demo/intro` resolves lore tags `character` and `scenario`
- **WHEN** the caller `GET /api/templates/variables?kind=lore&series=demo&story=intro`
- **THEN** the response `variables[]` contains `lore_character`, `lore_scenario`, `series_name`, `story_name`
- **AND** does NOT contain any `source: "plugin-fragment"` or `source: "plugin-dynamic"` entry
- **AND** does NOT contain `user_input`, `previous_context`, `isFirstRound`, `plugin_fragments`, or `chapter_number`

#### Scenario: kind=prompt-message-body returns the system catalog

- **WHEN** the caller `GET /api/templates/variables?kind=prompt-message-body&series=demo&story=intro`
- **THEN** the response `variables[]` matches what `kind=system` would return for the same `series`/`story`

### Requirement: Variable catalog context gating and error isolation

Manifest-declared variables SHALL always be returned for kinds `system`, `prompt-message-body`, and `plugin-fragment`. Plugin runtime dynamic variables and lore variables SHALL be returned only when both `series` and `story` are supplied and resolve to an existing story; otherwise the catalog SHALL omit them and SHALL NOT execute `getDynamicVariables()` without context. Per-plugin errors SHALL be isolated: a throwing plugin SHALL add a `warnings[]` entry naming it without blocking the catalog.

#### Scenario: Returns manifest-only catalog without series

- **WHEN** the caller `GET /api/templates/variables` without `series`/`story` params
- **THEN** the response contains core + plugin-fragment (manifest) + plugin-parameters entries
- **AND** does NOT include `plugin-dynamic` runtime entries
- **AND** does NOT include lore entries

#### Scenario: Throwing plugin does not block catalog

- **GIVEN** plugin A's `getDynamicVariables()` throws
- **WHEN** the caller `GET /api/templates/variables?series=demo&story=ch01`
- **THEN** the response `warnings[]` contains an entry naming plugin A
- **AND** variables from sibling plugins still appear in `variables[]`

### Requirement: Template lint endpoint

The system SHALL provide `POST /api/templates/lint` accepting either a path-form body `{ templatePath, source, series?, story? }`, where `parseTemplatePath()` parses `templatePath` and the lint kind follows its prefix, or a source-form body `{ kind, source, series?, story?, scope?, role?, pluginName? }` for in-memory content. Both shapes SHALL return identical `diagnostics: Diagnostic[]` of `{ ruleId, severity, line, column, message }`.

#### Scenario: Returns parse error for malformed template

- **WHEN** the caller posts `{ source: "{{ if user_input }}text", templatePath: "system.md" }`, which passes the check but lacks the closing tag
- **THEN** `diagnostics[]` contains a diagnostic with `ruleId === "vento.parse-error"` and `severity === "error"`
- **AND** the diagnostic includes line/column information

#### Scenario: Returns unsafe-expression error for forbidden tokens

- **WHEN** the caller posts a source containing `{{ set x = ... }}`, `{{ include "./x.md" }}`, or `{{> jsExpression }}`
- **THEN** `diagnostics[]` contains a `vento.unsafe-expression` error
- **AND** the diagnostic message includes a remediation hint pointing to named variables / plugin promptFragments / `getDynamicVariables()`

#### Scenario: Refused filter, name or role explains itself

- **WHEN** the source contains `{{ user_input |> upper }}`, `{{ process }}`, `{{ message "robot" }}` or `{{ message a.role }}`
- **THEN** the message of the `vento.unsafe-expression` error SHALL state what is not allowed
- **AND** it SHALL NOT include the remediation hint

#### Scenario: Returns message-nested error for nested message blocks

- **WHEN** the caller posts a source that passes the check and contains nested `{{ message }}` blocks
- **THEN** `diagnostics[]` contains a `vento.message-nested` error captured at parse time

#### Scenario: Returns unknown-variable warning

- **WHEN** the source passes the check and references a variable not in the catalog
- **THEN** `diagnostics[]` contains a `vento.unknown-variable` warning (not error)
- **AND** the warning does NOT block save in the UI

#### Scenario: Returns long-template error

- **WHEN** the source exceeds 500,000 characters
- **THEN** `diagnostics[]` contains a single `vento.long-template` error and no parse is attempted

#### Scenario: Source-form lint needs no template path

- **WHEN** the caller posts `{ kind: "system", source: "{{ user_input }}" }` without `templatePath`
- **THEN** the route SHALL NOT call `parseTemplatePath` and SHALL lint `source` against the source-form catalog

#### Scenario: prompt-message-body lint synthesizes the message wrapper

- **WHEN** the caller posts `{ kind: "prompt-message-body", role: "system", source }`
- **THEN** the backend SHALL synthesize one buffer equal to `{{ message "<role>" }}\n${source}\n{{ /message }}`, and SHALL pass this same buffer to the check and, when it passes, to `ventoEnv.compile()`
- **AND** diagnostics originating inside that wrapper SHALL be dropped, with the remaining offsets translated back to the original `source`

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

### Requirement: Lint compiles without executing templates

The lint pipeline SHALL compile only a source that passes `validateTemplate()`, via `ventoEnv.compile()`, and SHALL NOT render it with `runString()`. For a refused source it SHALL return a `vento.unsafe-expression` error for every refused tag and no other diagnostic.

#### Scenario: Linting never runs the template

- **WHEN** a template that passes the check is linted through `POST /api/templates/lint`
- **THEN** the pipeline SHALL compile it with `ventoEnv.compile()`
- **AND** SHALL NOT invoke `runString()` on it

#### Scenario: Refused source is not compiled

- **WHEN** a source contains two refused tags, nested `{{ message }}` blocks and an unknown variable
- **THEN** the pipeline SHALL NOT call `ventoEnv.compile()`
- **AND** `diagnostics[]` SHALL contain exactly one `vento.unsafe-expression` error for each refused tag, with its position

### Requirement: Template preview endpoint with three fixture modes

The system SHALL provide `POST /api/templates/preview` accepting `{ templatePath, source, fixture: "default" | "current" | object, series?, story? }`. `system.md` paths (or overrides) SHALL return `{ kind: "messages", messages, variables, ventoError?, fixtureUsed }`; `plugin:` and `lore:` paths SHALL return `{ kind: "markdown", content, variables, ventoError?, fixtureUsed }`, the fragment rendered standalone as Vento with no message-tag composition and no `no-user-message` enforcement.

#### Scenario: system.md default fixture renders messages without IO

- **GIVEN** the engine's bundled `writer/fixtures/template-preview.json` exists
- **WHEN** the caller posts `{ source: "{{ message \"user\" }}{{ user_input }}{{ /message }}", fixture: "default", templatePath: "system.md" }`
- **THEN** the response `kind` is `"messages"`
- **AND** the `messages` shape SHALL be selected for `templatePath === "system.md"` (or overrides), rendering the full system prompt into `messages[]`
- **AND** `messages[]` contains at least one entry with role and content
- **AND** the server log shows no filesystem reads under `playground/` or plugin directories

#### Scenario: Plugin fragment preview returns markdown shape

- **WHEN** the caller posts `{ source: "Hello {{ user_input }}", fixture: "default", templatePath: "plugin:thinking:fragments/think.md" }`
- **THEN** the response `kind` is `"markdown"`
- **AND** `content` contains the rendered fragment text
- **AND** the response does NOT contain a `messages[]` array
- **AND** no `vento.no-user-message` error is raised

#### Scenario: Lore preview returns markdown shape

- **WHEN** the caller posts `{ source, fixture: "default", templatePath: "lore:series:demo:characters/alice.md" }`
- **THEN** the response `kind` is `"markdown"`
- **AND** `content` is the rendered passage body

### Requirement: Preview fixture resolution modes

The `default` and inline (object) fixture modes SHALL render through pure Vento without contacting `pluginManager`, `storyDir`, or `PLAYGROUND_DIR`. The `current` mode SHALL reuse the existing `buildPromptFromStory()` pipeline for `system.md`, and for `lore:` paths SHALL render the fragment in isolation using the live first-pass lore snapshot.

#### Scenario: Inline fixture accepts user JSON override

- **WHEN** the caller posts `{ source, fixture: { user_input: "test" }, templatePath: "system.md" }`
- **THEN** the response renders using the inline fixture's variable values
- **AND** does NOT trigger plugin `getDynamicVariables()` or lore resolution

#### Scenario: Current mode requires series and story for system.md

- **WHEN** the caller posts `{ source, fixture: "current", templatePath: "system.md" }` without `series`/`story`
- **THEN** the response status is `400`
- **AND** the response body identifies the missing parameters

#### Scenario: Current mode renders against real story

- **WHEN** the caller posts `{ source, fixture: "current", templatePath: "system.md", series: "demo", story: "ch01" }`
- **THEN** the response renders using `buildPromptFromStory("demo", "ch01")`
- **AND** invokes plugin `getDynamicVariables` and lore resolution

#### Scenario: Auto-injected fixture fields reported

- **WHEN** the fixture is missing `previous_context`
- **THEN** the response `variables.injected[]` lists `"previous_context"` as auto-defaulted

### Requirement: Template write endpoint with atomic write and backup

The system SHALL provide `PUT /api/templates` accepting `{ templatePath, source }`. The handler SHALL invoke `validateTemplate(source)`; on non-empty result return `422` with `{ expressions: string[] }`. The handler SHALL refuse any `templatePath` starting with `plugin:` with status `403`. On success the handler SHALL write atomically (temp file + rename) and create a `.bak` backup before overwriting an existing file.

#### Scenario: Plugin-fragment write returns 403

- **WHEN** the caller posts `PUT /api/templates` with `templatePath: "plugin:thinking:fragments/think.md"` and any `source`
- **THEN** the response status is `403`
- **AND** the plugin's fragment file on disk is unchanged

#### Scenario: SSTI violation returns 422

- **WHEN** the caller posts `PUT /api/templates` with `source` containing `{{> dangerousJs }}`
- **THEN** the response status is `422`
- **AND** the response body contains `expressions: string[]` with the offending fragment(s)
- **AND** the target file is unchanged

#### Scenario: Successful write creates backup

- **GIVEN** `system.md` already exists with old content
- **WHEN** the caller posts a valid PUT
- **THEN** the response is `200` with `{ ok: true, backupPath: "<target>.bak" }`
- **AND** `system.md.bak` contains the previous content
- **AND** `system.md` contains the new content

#### Scenario: Subsequent write rotates backup

- **GIVEN** `system.md.bak` already exists from a prior write
- **WHEN** a second PUT succeeds
- **THEN** the existing backup is renamed to `system.md.bak.<timestamp>`
- **AND** `system.md.bak` contains the content that the second PUT replaced

#### Scenario: Symlink target is rejected

- **WHEN** `templatePath` resolves to a symlink (verified by `lstat`)
- **THEN** the response status is `400`
- **AND** the symlink is not followed

#### Scenario: Backslash in the name of the prompt file

- **GIVEN** `PROMPT_FILE` names a file whose name contains a backslash, which is an ordinary character there
- **WHEN** the caller posts a valid PUT with `templatePath: "system.md"`
- **THEN** the response status is `200`
- **AND** the file at `PROMPT_FILE` contains the new content

#### Scenario: Concurrent writes do not corrupt file

- **WHEN** two PUTs with different sources race against the same `templatePath`
- **THEN** the final file contents are byte-for-byte equal to exactly one of the two sources
- **AND** the `.bak` (or `.bak.<ts>`) contains the prior version

### Requirement: Template editor UI route

The system SHALL register the route `/settings/template-editor` rendering a three-pane layout (templates list, editor, preview) using CodeMirror 6 with a Vento-aware StreamLanguage. The page SHALL gate save on lint errors, allow save with warnings (toast only), and present a two-step confirmation modal before switching the preview fixture to `"current"`.

#### Scenario: Page renders three panes

- **WHEN** the user navigates to `/settings/template-editor` after entering a valid passphrase
- **THEN** the page renders a templates tree (engine, plugin-fragment, lore groups), a CodeMirror editor, and a preview panel
- **AND** plugin-fragment entries display a "唯讀" (read-only) badge and no save button

#### Scenario: Editor debounces lint and preview on keystroke

- **GIVEN** the editor has a template loaded
- **WHEN** the user types into the editor
- **THEN** after 300 ms of inactivity the page calls `POST /api/templates/lint`, and after 500 ms `POST /api/templates/preview`
- **AND** preview is skipped when lint returns any error-severity diagnostic

#### Scenario: Save blocked on lint error

- **GIVEN** the editor buffer contains a parse error
- **WHEN** the user clicks Save
- **THEN** the page shows a toast "請先修復 N 個錯誤"
- **AND** does NOT call `PUT /api/templates`

#### Scenario: Save allowed with warning

- **GIVEN** the editor buffer has lint warnings but no errors
- **WHEN** the user clicks Save
- **THEN** the page shows a toast with the warning count
- **AND** calls `PUT /api/templates` after the user confirms the diff modal

#### Scenario: Current-fixture switch requires confirmation

- **WHEN** the user toggles preview fixture to `"current"`
- **THEN** a modal asks "將從磁碟載入章節，僅在記憶體渲染、不寫回任何檔案"
- **AND** the fixture change applies only after the user confirms

### Requirement: Bundled default fixture

The engine SHALL ship a `writer/fixtures/template-preview.json` fixture inside the container image, containing at minimum `series_name`, `story_name`, `user_input`, `isFirstRound: false`, `previous_context[]`, `lore`, and `pluginVariables` keys with representative example values.

#### Scenario: Fixture file is present after build

- **WHEN** the engine container is built and started
- **THEN** the path `writer/fixtures/template-preview.json` exists inside the container
- **AND** the file is valid JSON parseable by `JSON.parse`

### Requirement: Vento helper drift CI check

The repository SHALL ship `scripts/check-vento-helpers.ts` which compares the `VENTO_HELPERS` const exported from `reader-src/src/lib/template.ts` against the actual filter set registered on `ventoEnv`, and the `TEMPLATE_FILTERS` const of the same file against the one in `writer/lib/vento-helpers.ts`. It SHALL exit non-zero when the names of either pair differ.

#### Scenario: Matching sets pass

- **GIVEN** `VENTO_HELPERS` lists exactly the filters registered on `ventoEnv`, and both `TEMPLATE_FILTERS` list the same names
- **WHEN** CI runs `bun run check:vento-helpers`
- **THEN** the script exits with status `0`

#### Scenario: Missing helper fails CI

- **GIVEN** `ventoEnv` registers a new filter `foo` not in `VENTO_HELPERS`
- **WHEN** CI runs the check script
- **THEN** the script exits non-zero
- **AND** the output names the missing helper

#### Scenario: Different lists of allowed filters fail CI

- **GIVEN** `TEMPLATE_FILTERS` of the reader lacks a name that the backend allows
- **WHEN** CI runs the check script
- **THEN** the script exits non-zero and prints both lists

### Requirement: Path-safety helper exported for reuse

The engine SHALL expose `isPathContained(base: string, candidate: string): boolean` from `writer/lib/path-safety.ts`, callable by both the plugin manager and the templates route. The helper SHALL return `false` whenever `candidate` escapes `base`, including via `..` segments and via absolute-path injection.

#### Scenario: Path within base returns true

- **GIVEN** `base = "/app/plugins"` and `candidate = "/app/plugins/thinking/fragments/x.md"`
- **WHEN** the caller invokes `isPathContained(base, candidate)`
- **THEN** the result is `true`

#### Scenario: Traversal returns false

- **GIVEN** `candidate = "/app/plugins/../etc/passwd"`
- **WHEN** the caller invokes `isPathContained(base, candidate)`
- **THEN** the result is `false`

### Requirement: Vento editor is a shared, reusable component

The CodeMirror 6 Vento editor SHALL be exposed as a standalone, prop-driven Vue component at `reader-src/src/components/VentoCodeEditor.vue`. It SHALL be the single source of truth for Vento editing, consumed by every Vento-editing page: `/settings/template-editor` (via `TemplateEditorPage.vue`), `/settings/prompt-editor` (via `PromptEditorMessageCard.vue`), and `/settings/lore` (via `lore/LoreEditor.vue`).

#### Scenario: Three call sites import the same component

- **WHEN** a reader greps `reader-src/src/components/` for imports of `VentoCodeEditor`
- **THEN** the matches include `TemplateEditorPage.vue`, `PromptEditorMessageCard.vue`, and `lore/LoreEditor.vue`
- **AND** no other Vue Single File Component in `reader-src/src/components/` constructs its own `EditorView` from `@codemirror/view` to host Vento content

### Requirement: Vento editor component surface

The component SHALL accept props `source: string`, `templatePath?: string` (on-disk only), `variables: VariableEntry[]`, `readOnly?: boolean`, `series?: string`, `story?: string`, `minLines?: number` (default `3`), `maxLines?: number` (default `30`), and `enableSaveShortcut?: boolean` (default `false`). It SHALL emit `update:source`, `lint` (`Diagnostic[]`), and `save-request` (empty, on `Mod-s` with `enableSaveShortcut`). `defineExpose` SHALL expose only `focus()` and `insertAtCursor(text)`.

#### Scenario: Component is prop-driven and emits update:source

- **GIVEN** a host mounts `<VentoCodeEditor :source="value" template-path="..." :variables="[]" @update:source="(v) => value = v" />`
- **WHEN** the user types `hello`
- **THEN** the host's `value` ref SHALL update to `"hello"`
- **AND** the component SHALL emit one `lint` event after the debounced lint completes
- **AND** the component SHALL NOT expose the raw `EditorView` or any other CodeMirror internal
- **AND** the emitted surface SHALL be `update:source` (string payload of the current buffer), `lint` (array of `Diagnostic` payloads), `save-request` (no payload, emitted on `Mod-s` ONLY when `enableSaveShortcut` is `true`)

#### Scenario: Lint request adapts to templatePath presence

- **WHEN** the shared component issues a lint request
- **THEN** it SHALL send `{ templatePath, source }` when `templatePath` is provided
- **AND** it SHALL send the source-form `{ kind, source, ... }` request otherwise

#### Scenario: readOnly prop disables editing

- **GIVEN** `<VentoCodeEditor :source="..." :read-only="true" ... />`
- **WHEN** the user attempts to type into the editor
- **THEN** the buffer SHALL NOT change and no `update:source` SHALL be emitted

#### Scenario: insertAtCursor inserts at the current selection

- **GIVEN** a `VentoCodeEditor` is mounted and focused with the caret at offset N
- **WHEN** the host calls `editorRef.value.insertAtCursor("{{ user_input }}")`
- **THEN** the editor buffer SHALL contain `{{ user_input }}` inserted at offset N (content before N preserved, content from N onward pushed right)
- **AND** the caret SHALL be at offset N + length-of-inserted-text
- **AND** the editor SHALL emit one `update:source` with the new buffer

#### Scenario: Mod-s is gated by enableSaveShortcut

- **GIVEN** `<VentoCodeEditor ... :enable-save-shortcut="false" />` (the default)
- **WHEN** the user presses `Mod-s` while the editor has focus
- **THEN** the editor SHALL NOT emit `save-request`
- **AND** the editor SHALL NOT call `preventDefault` on the key event

- **GIVEN** `<VentoCodeEditor ... :enable-save-shortcut="true" />`
- **WHEN** the user presses `Mod-s` while the editor has focus
- **THEN** the editor SHALL emit `save-request` exactly once and call `preventDefault` on the key event

### Requirement: Vento editor editing behaviour

The component SHALL provide Vento language support, autocomplete via `ventoCompletions`, hover docs, lint diagnostics (using `{ templatePath, source }` when `templatePath` is provided and the source-form body otherwise), the theme-reactive `ventoHighlightStyle`, theme-tokenised gutter styles, and a `Mod-s` keymap enabled only when `enableSaveShortcut` is `true`.

#### Scenario: Theme switch retints highlight and gutters live

- **GIVEN** the user is editing in a `VentoCodeEditor` mounted on any of the three host pages
- **WHEN** the active theme changes from `default` to `light`
- **THEN** the Vento token colours SHALL re-resolve to the new theme's CSS variables WITHOUT remounting the EditorView or swapping a CodeMirror Compartment
- **AND** the gutter (`.cm-gutters`), active-line gutter, and line-number cells SHALL update to the new theme tokens

### Requirement: Vento editor sizing and chrome boundaries

The editor host `<div>` SHALL be `min(content-line-count, maxLines)` lines tall with a `min-height` of `minLines` lines, content beyond `maxLines` scrolling inside the editor. No file-tree, preview modal, save toolbar, or page chrome SHALL live inside this component — those belong to host pages.

#### Scenario: maxLines triggers internal scrolling

- **GIVEN** `<VentoCodeEditor ... :max-lines="10" />`
- **WHEN** the editor renders source containing 30 newline-separated lines
- **THEN** the editor host `<div>` SHALL have a height equivalent to 10 lines
- **AND** the additional 20 lines SHALL be reachable via the editor's internal scrollbar

### Requirement: Lore template paths SHALL be `.md`-only with no dotfile or empty segments

`parseTemplatePath()` SHALL reject any `lore:<scope>[:<series>[:<story>]]:<rel>` path whose `<rel>` does not end (case-insensitively) in `.md`, contains an empty segment after splitting on `/`, or contains any segment whose first character is `.` (dotfile, at any depth). A rejected path SHALL produce HTTP `400` from every endpoint consuming the parsed path (`GET /api/templates/source`, `PUT /api/templates`, `POST /api/templates/preview`, `POST /api/templates/lint`).

#### Scenario: Lore path with non-`.md` extension rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=lore:global:foo.html`
- **THEN** the response status is `400`
- **AND** this SHALL close the audit-core F-1 arbitrary-extension-write primitive under `playground/_lore/`

#### Scenario: Lore path with `.md` extension accepted

- **GIVEN** `playground/_lore/global/foo.md` exists with content "X"
- **WHEN** the caller `GET /api/templates/source?templatePath=lore:global:foo.md`
- **THEN** the response is `{ templatePath: "lore:global:foo.md", source: "X" }`

#### Scenario: Lore path containing dotfile segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=lore:global:.hidden/foo.md`
- **THEN** the response status is `400`

#### Scenario: Lore path with empty segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=lore:global:foo//bar.md`
- **THEN** the response status is `400`

### Requirement: Plugin-fragment template paths SHALL reject script-y and markup extensions

`resolveTemplatePath()` SHALL reject any `plugin:<name>:<rel>` template path whose `<rel>` ends (case-insensitively) in `.js`, `.mjs`, `.cjs`, `.html`, `.htm`, or `.svg`, or — after stripping leading `./` segments — contains any segment whose first character is `.` or any segment equal to `..`. Rejection SHALL yield HTTP `400` from the consuming endpoint. The reject list SHALL NOT block other extensions such as `.md`, `.vento`, or `.txt`.

#### Scenario: Plugin-fragment path with `.js` extension rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:fragments/handler.js`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with `.html` extension rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:fragments/page.html`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with `.md` extension accepted

- **GIVEN** plugin `thinking` ships `fragments/think.md`
- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:fragments/think.md`
- **THEN** the response status is `200` and `source` contains the fragment contents

#### Scenario: Plugin-fragment path with dotfile segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:.secret/think.md`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment rejection is defense-in-depth

- **WHEN** a `PUT /api/templates` targets a plugin-fragment path
- **THEN** the write route SHALL refuse it with `403`
- **AND** the read surface SHALL additionally enforce the extension and segment rules so the editor cannot expose executable assets or traverse outside the plugin directory through the template channel

### Requirement: Plugin-fragment path normalisation

`promptFragments[].file` MAY use a leading `./` prefix per Node's relative-import convention documented in `docs/plugin-dev/prompt-fragments.md` and `docs/author/prompt-template.md`; the resolver SHALL normalise any number of leading `./` segments so `./snippet.md` equals `snippet.md`. The `..` rejection SHALL be a segment-equals check, not a substring check, so `foo..bar.md` is accepted; the post-resolution `isPathContained()` check SHALL remain the authoritative guard against directory escape.

#### Scenario: Plugin-fragment path with leading ./ accepted

- **GIVEN** plugin `thinking` ships `T-task.md` at its plugin root
- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./T-task.md`
- **THEN** the response status is `200` and `source` contains the fragment contents

#### Scenario: Plugin-fragment path with leading ./ on nested file accepted

- **GIVEN** plugin `thinking` ships `fragments/think.md`
- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./fragments/think.md`
- **THEN** the response status is `200` and `source` contains the fragment contents

#### Scenario: Plugin-fragment path with dotfile segment after ./ rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./.env`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with dotfile segment in a nested directory rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:foo/.git/bar.md`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with bare .. segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:..`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with ../ traversal rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:../escape.md`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with embedded .. segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:foo/../bar.md`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with compound dots in filename accepted

- **GIVEN** plugin `thinking` ships `foo..bar.md` at its plugin root
- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:foo..bar.md`
- **THEN** the response status is `200` and `source` contains the fragment contents

#### Scenario: Plugin-fragment path that normalizes to empty rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./` (or `plugin:thinking:././`, or any all-`./` sequence)
- **THEN** the response status is `400` with `detail: "Plugin path is empty"`
- **AND** the resolver SHALL NOT call `readFile()` on the plugin directory itself

#### Scenario: Plugin-fragment path with backslash leading marker rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:.\foo.md` (backslash form of leading current-dir)
- **THEN** the response status is `400`
- **AND** the resolver SHALL NOT normalize backslash-separated leading markers; plugin-fragment paths are forward-slash-only per Node convention

#### Scenario: Plugin-fragment path with interior ./ segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:sub/./foo.md`
- **THEN** the response status is `400` (the interior `.` segment fails the dotfile-segment check; only **leading** `./` markers are stripped during normalization)

### Requirement: TemplateApiError unified onto ApiError

The template REST client (`reader-src/src/lib/template-api.ts`) SHALL route error handling through the shared `ApiError`: `TemplateApiError` SHALL be a subclass of `ApiError` (or an alias when its fields align 1:1 and no consumer constructs a separate instance to test `instanceof`), preserving every public field name. Template calls SHALL use the default-throwing `apiFetch` (no `throwOnError: false`) and the bespoke `parseError` helper SHALL be deleted.

#### Scenario: Template error surfaces as a structured error

- **WHEN** a template REST call receives a non-2xx RFC 9457 response
- **THEN** it SHALL throw a `TemplateApiError` (a subclass or alias of `ApiError`) carrying `status`, `type`, and a `detail`-first `message`, with its existing public field names preserved
- **AND** the alias form SHALL be used when its fields align 1:1 and no consumer constructs a separate instance to test `instanceof TemplateApiError`

#### Scenario: Existing template-editor catch sites keep working

- **WHEN** a template-editor consumer catches a template error and reads the fields it relied on previously (including `.message`)
- **THEN** those reads SHALL behave identically to before the unification

#### Scenario: parseError removed from the template client

- **WHEN** `reader-src/src/lib/template-api.ts` is searched for `parseError`
- **THEN** no matches SHALL be returned

### Requirement: Lint positions come from the template offset

Template lint diagnostics SHALL derive line and column from the offset reported for the template source, and SHALL ignore JavaScript source locations attached to the error object.

#### Scenario: Error object carries an engine source location
- **WHEN** compilation fails with an error that has a template offset and unrelated `line` and `column` properties
- **THEN** the diagnostic position is computed from the template offset

#### Scenario: Nested message in a message body is reported
- **WHEN** a `prompt-message-body` source containing a nested message tag is linted
- **THEN** the response contains a `vento.message-nested` diagnostic whose line is within the submitted source

### Requirement: Directories are no templates

If a template path names a directory, `GET /api/templates/source` SHALL answer 404 and `PUT /api/templates` SHALL answer 409, both as Problem Details. A refused write SHALL change nothing on disk.

#### Scenario: Read a directory
- **GIVEN** `folder.md` is a directory in the global lore directory
- **WHEN** a client requests `GET /api/templates/source?templatePath=lore:global:folder.md`
- **THEN** the server SHALL answer 404

#### Scenario: Save to the name of a directory
- **GIVEN** `folder.md` is a directory in the global lore directory, and `folder.md.bak` exists next to it
- **WHEN** a client sends `PUT /api/templates` with `templatePath: "lore:global:folder.md"`
- **THEN** the server SHALL answer 409
- **AND** the directory and `folder.md.bak` SHALL be unchanged, and no new file SHALL exist

### Requirement: Pending preview ends with the page

The template editor page SHALL drop a pending delayed preview when the user leaves the page.

#### Scenario: Page is left right after typing
- **WHEN** the user types into the editor and leaves the page before the delay has passed
- **THEN** the page SHALL send no `POST /api/templates/preview` request for that edit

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
