# Spec Delta

## MODIFIED Requirements

### Requirement: Vento editor is a shared, reusable component

The CodeMirror 6 Vento editor SHALL be exposed as a standalone, prop-driven Vue component at `reader-src/src/components/VentoCodeEditor.vue`. It SHALL be the single source of truth for Vento editing, consumed by every Vento-editing page: `/settings/template-editor` (via `TemplateEditorPage.vue`), `/settings/prompt-editor` (via `PromptEditorMessageCard.vue`), and `/settings/lore` (via `lore/LoreEditor.vue`).

#### Scenario: Three call sites import the same component

- **WHEN** a reader greps `reader-src/src/components/` for imports of `VentoCodeEditor`
- **THEN** the matches include `TemplateEditorPage.vue`, `PromptEditorMessageCard.vue`, and `lore/LoreEditor.vue`
- **AND** no other Vue Single File Component in `reader-src/src/components/` constructs its own `EditorView` from `@codemirror/view` to host Vento content

### Requirement: Vento editor sizing and chrome boundaries

The editor host `<div>` SHALL be `min(content-line-count, maxLines)` lines tall with a `min-height` of `minLines` lines, content beyond `maxLines` scrolling inside the editor. No file-tree, preview modal, save toolbar, or page chrome SHALL live inside this component — those belong to host pages.

#### Scenario: maxLines triggers internal scrolling

- **GIVEN** `<VentoCodeEditor ... :max-lines="10" />`
- **WHEN** the editor renders source containing 30 newline-separated lines
- **THEN** the editor host `<div>` SHALL have a height equivalent to 10 lines
- **AND** the additional 20 lines SHALL be reachable via the editor's internal scrollbar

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
