# Prompt Editor

## Purpose

Frontend system prompt template editor (編排器) for directly editing the Vento template text with variable insertion pills and live preview integration.

## Requirements

### Requirement: Editor UI

The frontend SHALL provide a `PromptEditor.vue` Single File Component rendered within a `PromptEditorPage.vue` route inside `SettingsLayout`, as the system prompt template editor. It SHALL operate in mutually-exclusive cards mode (default) or raw-text fallback mode. Cards mode SHALL render one `PromptEditorMessageCard.vue` per `{{ message "<role>" }}…{{ /message }}` block parsed from `GET /api/template`, with a toolbar "新增訊息" button appending an empty card of default role `system`.

#### Scenario: View current template in cards mode

- **WHEN** the user navigates to `/settings/prompt-editor` and `system.md` parses successfully
- **THEN** the `PromptEditorPage.vue` route component SHALL render `PromptEditor.vue` in cards mode, with one `PromptEditorMessageCard` per `{{ message }}` block found by the parser, in document order

### Requirement: Raw-text fallback mode

In raw-text fallback mode the editor SHALL render the entire template source in a single `<textarea>` bound via `v-model` to the raw string, identical in behaviour to the legacy editor. The mode SHALL be entered automatically when `parseSystemTemplate()` returns a parse error and SHALL be toggleable manually via an "進階：純文字模式" toggle in the toolbar.

#### Scenario: View current template in raw-text fallback when parse fails

- **WHEN** the user navigates to `/settings/prompt-editor` and `system.md` contains unbalanced `{{ message }}` tags, an unknown role, or a nested `{{ message }}` block
- **THEN** the editor SHALL render in raw-text fallback mode with the full template content in a `<textarea>`, AND a warning banner above the toolbar SHALL display the zh-TW reason for the fallback (e.g. "範本解析失敗，已切換為純文字模式：發現未配對的訊息標籤")

### Requirement: Dirty-tracking baselines

When the editor first loads, the composable SHALL preserve the original raw template source as `originalRawSource` for the session (until the next successful save or reset). The dirty-tracking baselines `originalCards` and `originalRawSource` SHALL be mutated ONLY on a successful Load, a successful Save, or a Reset; mode toggles SHALL NOT mutate them, so dirty edits survive a round-trip without being silently promoted to "saved".

#### Scenario: Baselines only move on load, save, or reset

- **WHEN** the user toggles modes and then performs a successful save
- **THEN** `originalCards` and `originalRawSource` SHALL remain at their last-loaded values through the toggle and SHALL be updated only by the successful save

### Requirement: Mode toggle round-trip preservation

On a manual cards → raw toggle, the textarea SHALL be populated with `serializeMessageCards(cards)`, and the composable SHALL snapshot a deep clone of the cards plus the produced raw text into scratch state. On raw → cards, if the textarea is byte-identical to the snapshot and scratch holds pending cards, those SHALL be restored verbatim; otherwise the parser SHALL re-run against the textarea, replacing the cards on success. Neither path SHALL mutate `originalCards` or `originalRawSource`.

#### Scenario: Manual toggle into raw-text fallback serialises current cards

- **WHEN** the user clicks the "進階：純文字模式" toggle while in cards mode
- **THEN** the editor SHALL populate the raw-text `<textarea>` with `serializeMessageCards(cards)` (a lossy serialisation of the current cards array — top-level inter-block text from the original `originalRawSource` is NOT re-introduced), switch the rendered mode to raw-text fallback, AND leave `originalRawSource` and `originalCards` unchanged so dirty tracking continues to compare against the last-loaded/saved baselines
- **AND** the composable SHALL snapshot a deep clone of the current cards plus the just-produced raw text into internal scratch state so that an unmodified raw → cards round-trip can restore those pending edits

#### Scenario: Manual toggle back from raw-text fallback to cards (unmodified raw)

- **WHEN** the user clicks the "結構化模式" toggle while in raw-text fallback mode and the textarea contents are byte-identical to the snapshot taken at the most recent cards → raw transition
- **THEN** the editor SHALL restore the cards array from the round-trip snapshot verbatim (including any in-flight card edits made before the cards → raw toggle), switch back to cards mode, clear the round-trip scratch, AND leave `originalRawSource` and `originalCards` unchanged

#### Scenario: Manual toggle back from raw-text fallback to cards (re-parse)

- **WHEN** the user clicks the "結構化模式" toggle while in raw-text fallback mode and the textarea contents differ from the round-trip snapshot (or no snapshot exists, e.g. raw mode entered automatically on initial load) and the textarea contents parse successfully
- **THEN** the editor SHALL replace the cards array with the parser output, switch the rendered mode to cards mode, clear the round-trip scratch, AND leave `originalRawSource` and `originalCards` unchanged (so any structural change in the textarea remains visible as `isDirty`)

#### Scenario: Manual toggle back from raw-text fallback fails on parse

- **WHEN** the user clicks the "結構化模式" toggle while in raw-text fallback mode and the current textarea contents do NOT parse
- **THEN** the editor SHALL remain in raw-text fallback mode and display the warning banner with the parser reason

### Requirement: Parse-failure and lossy-save warnings

When parsing fails on initial load or on a manual raw → cards attempt, the editor SHALL display a dismissible, non-blocking warning banner above the toolbar with the parser-supplied zh-TW reason. Whenever a load or successful raw → cards toggle yields `topLevelContentDropped === true`, cards mode SHALL show a persistent, non-dismissible strip (until reload or reset) warning that top-level content will be discarded on save and advising "進階：純文字模式".

#### Scenario: Lossy-save warning strip is persistent in cards mode

- **GIVEN** a load or successful raw → cards toggle yields `topLevelContentDropped === true`
- **WHEN** the editor renders in cards mode
- **THEN** a non-dismissible warning strip SHALL show "範本中有部分內容（訊息區塊之外的文字）將在儲存時被捨棄；如要保留，請使用「進階：純文字模式」" until the editor is reloaded or reset

### Requirement: Save controls

The toolbar SHALL include a "儲存" (Save) button calling the composable's `save()`. In cards mode `save()` SHALL first run `serializeMessageCards(cards)` to produce the Vento source before `PUT /api/template`; in raw-text mode it SHALL `PUT` the textarea contents directly. The button SHALL be disabled when `isDirty` is `false` or `isSaving` is `true`, and SHALL display a loading indicator while `isSaving` is `true`.

#### Scenario: Save button enabled when dirty

- **WHEN** the editor content (cards or raw textarea, whichever mode is active) differs from the last-saved snapshot
- **THEN** the "儲存" button SHALL be enabled and clickable

#### Scenario: Save button disabled when clean

- **WHEN** the editor content matches the last-saved snapshot
- **THEN** the "儲存" button SHALL be disabled

#### Scenario: Save button shows loading state

- **WHEN** a save operation is in progress
- **THEN** the "儲存" button SHALL be disabled and display a loading indicator

#### Scenario: Save serialises cards before PUT

- **WHEN** the user clicks "儲存" in cards mode
- **THEN** the composable SHALL run `serializeMessageCards(cards)` to produce a Vento source string, send that string as the body of `PUT /api/template`, and on success update the last-saved snapshot to the same cards array

#### Scenario: Save sends raw textarea content in fallback mode

- **WHEN** the user clicks "儲存" in raw-text fallback mode
- **THEN** the composable SHALL send the raw textarea contents directly as the body of `PUT /api/template`, identical to the legacy editor's save flow

### Requirement: Reset control

The toolbar SHALL include a "回復預設" (Reset to default) button calling `resetTemplate()`. It SHALL be disabled when `isCustom` is `false`. After a successful reset, the editor SHALL re-run `parseSystemTemplate()` against the freshly loaded default content and re-enter cards mode if parsing succeeds.

#### Scenario: Reset button disabled when no custom file

- **WHEN** the template source is `"default"` (no custom file exists)
- **THEN** the "回復預設" button SHALL be disabled

#### Scenario: Reset template

- **WHEN** the user clicks the "回復預設" button in the editor
- **THEN** the component SHALL call `DELETE /api/template`, re-fetch the template from the server, run `parseSystemTemplate()` against the result, populate the cards array if parsing succeeds (otherwise enter raw-text fallback), and set `isCustom` to `false`

### Requirement: Layout and inline preview

The editor content SHALL fill the available width and height of the settings content area (no fixed `width: 33vw`). The component SHALL NOT include a close button or emit a `close` event — navigation is handled by the settings sidebar or back button. `PromptPreview` SHALL be rendered inline within `PromptEditorPage.vue` as a toggleable flex section (side-by-side or stacked), not a Teleported overlay, with Vue's `v-if`/`v-show` replacing prior lazy DOM creation.

#### Scenario: Editor fills settings content area

- **WHEN** the prompt editor page is rendered within `SettingsLayout`
- **THEN** the editor SHALL expand to fill the available width and height of the settings content area, without fixed viewport-relative sizing (no `width: 33vw`)

#### Scenario: No close button or close emit

- **WHEN** the `PromptEditor.vue` component is inspected
- **THEN** it SHALL NOT contain a close button and SHALL NOT emit a `close` event — leaving the editor is done via sidebar navigation or the back button

#### Scenario: Inline preview toggle

- **WHEN** the user toggles the preview within the prompt editor page
- **THEN** `PromptPreview` SHALL appear inline in a flex layout alongside or below the editor textarea, not as a Teleported fixed-position overlay

#### Scenario: Preview reloads on save

- **WHEN** the user clicks the "儲存" (Save) button while the preview panel is open
- **THEN** the `PromptEditorPage.vue` component SHALL trigger `PromptPreview` to re-fetch the rendered prompt from the server, reflecting the newly saved template content

#### Scenario: Saved event still emitted in both modes (regression guard)

- **WHEN** a save completes successfully in EITHER cards mode OR raw-text fallback mode
- **THEN** the `PromptEditor.vue` component SHALL emit a `saved` event (preserving the baseline `PromptEditor component events` requirement) so `PromptEditorPage.vue` can refresh the preview

### Requirement: Variable insertion pills

In raw-text fallback mode, the editor SHALL display clickable pills above the textarea for available Vento variables; clicking one SHALL insert `{{ variable_name }}` at the cursor position via a component method. Pills SHALL be color-coded: blue for core, green for plugin-contributed, and amber/gold for lore-contributed variables. The `scenario` variable SHALL NOT appear in the core pills. Lore pills SHALL be fetched dynamically from the current story context and update when it changes.

#### Scenario: Display variable pills with three color categories in raw-text fallback

- **WHEN** the `PromptEditor.vue` component is in raw-text fallback mode and loads with an active story context that has lore passages
- **THEN** it SHALL fetch variables from `GET /api/plugins/parameters` and render them as clickable pill buttons with blue for core, green for plugin, and amber/gold for lore variables

#### Scenario: Insert variable from pill in raw-text fallback

- **WHEN** the user is in raw-text fallback mode and clicks a variable pill
- **THEN** the component method SHALL insert `{{ variable_name }}` at the textarea cursor position and update the `v-model` ref accordingly

#### Scenario: scenario variable not present in pills

- **WHEN** the pills are rendered from the parameters endpoint response
- **THEN** no pill with the variable name `scenario` SHALL be displayed, because it was replaced by the lore codex system

#### Scenario: Lore pills update on story context change

- **WHEN** the user switches from story "quest" (with tags ["character", "world"]) to story "journey" (with tags ["location", "npc"])
- **THEN** the lore pills SHALL re-fetch from `GET /api/plugins/parameters` with the new story context and display `lore_all`, `lore_tags`, `lore_location`, and `lore_npc` instead of the previous lore variables

### Requirement: Cards mode variable helper

In cards mode, the global pill row SHALL NOT be rendered. Instead, each `PromptEditorMessageCard` SHALL render an inline "插入變數" (Insert variable) helper above its body editor, populated from the same variable list (see capability `prompt-editor-message-cards`).

#### Scenario: Cards mode does not render global pill row

- **WHEN** the editor is in cards mode
- **THEN** the global variable-pill row above the toolbar SHALL NOT be rendered; the per-card "插入變數" helper takes its place

### Requirement: Lore variable discovery via parameters endpoint

`GET /api/plugins/parameters` SHALL accept optional `series` and `story` query parameters and resolve lore variables by scope: no parameters SHALL omit lore variables for backward compatibility; `series` alone SHALL include global (`_lore/`) and series (`<series>/_lore/`) lore; `series` and `story` SHALL add story scope (`<series>/<story>/_lore/`). All included lore variables SHALL carry source type `"lore"`, and `lore_all`, `lore_tags`, and applicable `lore_<tag>` SHALL be present.

#### Scenario: Parameters endpoint returns lore variables with full story context
- **WHEN** a request is made to `GET /api/plugins/parameters?series=fantasy&story=quest` and the story has lore passages with tags ["character", "world"]
- **THEN** the response SHALL include lore variables from global, series, and story scopes — `lore_all`, `lore_tags`, `lore_character`, and `lore_world` with source type `"lore"`, in addition to existing core and plugin variables

#### Scenario: Parameters endpoint with series-only context returns global and series lore
- **WHEN** a request is made to `GET /api/plugins/parameters?series=fantasy` (without `story`) and the global scope has a passage tagged "rules" and the series scope has a passage tagged "world"
- **THEN** the response SHALL include lore variables from global and series scopes — `lore_all`, `lore_tags`, `lore_rules`, and `lore_world` with source type `"lore"` — but SHALL NOT include any story-scope lore variables

#### Scenario: Parameters endpoint without story context omits lore variables
- **WHEN** a request is made to `GET /api/plugins/parameters` without `series` or `story` query parameters
- **THEN** the response SHALL include only core and plugin variables, with no lore variables present

#### Scenario: Parameters endpoint with empty lore scope
- **WHEN** a request is made to `GET /api/plugins/parameters?series=empty&story=none` and no lore passages exist for that story context
- **THEN** the response SHALL include `lore_all` and `lore_tags` with source type `"lore"` (as they are always available) but no dynamic `lore_<tag>` variables

### Requirement: Frontend re-fetch on story context change

The frontend SHALL re-fetch parameters from `GET /api/plugins/parameters` whenever the active story context changes, passing the current `series` and `story` as query parameters. This ensures that lore pills reflect the lore passages available for the currently selected story. An `AbortController` SHALL be used to cancel any in-flight parameter request when the story context changes, preventing stale-response races where a slow earlier response overwrites a newer one.

#### Scenario: Re-fetch triggered on story selection
- **WHEN** the user selects a different story in the story selector
- **THEN** the prompt editor SHALL re-fetch `GET /api/plugins/parameters?series=<new_series>&story=<new_story>` and update the displayed pills accordingly

#### Scenario: Re-fetch clears stale lore pills
- **WHEN** the story context changes from a story with lore tags ["character", "world"] to one with tags ["location"]
- **THEN** the previous lore pills (`lore_character`, `lore_world`) SHALL be removed and replaced with the new lore pills (`lore_all`, `lore_tags`, `lore_location`)

#### Scenario: Rapid story switching aborts in-flight requests
- **WHEN** the user switches from story A to story B and then immediately to story C before the story-B request completes
- **THEN** the in-flight request for story B SHALL be aborted via `AbortController.abort()`, only the story C request SHALL complete, and the displayed pills SHALL reflect story C's lore variables

### Requirement: Live preview integration

Changes made in the prompt editor SHALL be previewable using the prompt preview endpoint. The editor SHALL provide a "Preview" action that, in cards mode, runs `serializeMessageCards(cards)` to produce a Vento source string and sends that string to `POST /api/stories/:series/:name/preview-prompt` (via the `template` body field). In raw-text fallback mode, it SHALL send the text of the textarea. The result SHALL appear in the preview panel, and the preview SHALL NOT save the template.

#### Scenario: Preview edited template from cards

- **WHEN** the user clicks "Preview" in the editor while in cards mode
- **THEN** the component SHALL serialise the current cards via `serializeMessageCards(cards)`, send the resulting string as `template` to the preview endpoint, and display the rendered prompt in the preview panel
- **AND** it SHALL do so also with unsaved edits, and SHALL NOT send a request that saves them

#### Scenario: Preview edited template from raw-text fallback

- **WHEN** the user clicks "Preview" in the editor while in raw-text fallback mode
- **THEN** the component SHALL send the current textarea content as `template` to the preview endpoint and display the rendered prompt in the preview panel

#### Scenario: Preview with custom message
- **WHEN** the user has typed a message in the chat input and triggers preview from the editor
- **THEN** the preview SHALL render the prompt using that message as `user_input`

### Requirement: localStorage sync via composable

The `usePromptEditor` composable SHALL persist the template via `PUT /api/template` instead of `localStorage`. On load it SHALL fetch via `GET /api/template`, run `parseSystemTemplate()` against the body, populate `cards` on success or set `parseError` on failure, and use the `source` field to set `isCustom`. The `localStorage` key `story-editor-template` SHALL no longer be read or written.

#### Scenario: Save via API in cards mode

- **WHEN** the user clicks the "儲存" (Save) button in the editor while in cards mode
- **THEN** the composable SHALL call `serializeMessageCards(cards)` to build the body, call `PUT /api/template` with that body, and on success update the last-saved snapshot to a deep clone of the current cards array (ignoring `id` for future comparison) and update `originalRawSource` to the just-PUT serialised string

#### Scenario: Save via API in raw-text fallback mode

- **WHEN** the user clicks the "儲存" (Save) button in the editor while in raw-text fallback mode
- **THEN** the composable SHALL call `PUT /api/template` with the current textarea content and on success update the last-saved snapshot to that string and update `originalRawSource` to the just-PUT string

#### Scenario: Dirty state tracking in cards mode

- **WHEN** the user edits any card's `role` or `body`, adds a card, deletes a card, or reorders cards in cards mode
- **THEN** the `isDirty` computed ref SHALL be `true` and the save button SHALL be enabled

#### Scenario: Dirty state tracking in raw-text fallback mode

- **WHEN** the user modifies the textarea content so it differs from the last-saved version in raw-text fallback mode
- **THEN** the `isDirty` computed ref SHALL be `true` and the save button SHALL be enabled

#### Scenario: Clean state after save

- **WHEN** a save completes successfully
- **THEN** `isDirty` SHALL be `false` and `isSaving` SHALL be `false`

#### Scenario: Load detects custom vs default

- **WHEN** the composable fetches the template on mount
- **THEN** it SHALL use the `source` field from `GET /api/template` to set an `isCustom` ref indicating whether a custom prompt file exists, and the `savedTemplate` computed SHALL be absent because the chat route reads the server-side file directly

#### Scenario: Load runs parser

- **WHEN** the composable fetches the template on mount
- **THEN** it SHALL store the response body in `originalRawSource`, run `parseSystemTemplate(source)` against it, populate `cards` AND set `topLevelContentDropped` to the parser's flag if parsing succeeds, OR set `parseError` and `useRawFallback = true` if parsing fails

#### Scenario: Reset calls DELETE

- **WHEN** the user clicks "回復預設" (Reset to default)
- **THEN** the composable SHALL call `DELETE /api/template`, then re-fetch via `GET /api/template`, then re-run `parseSystemTemplate()` against the freshly loaded content

#### Scenario: No localStorage usage

- **WHEN** the composable code is inspected
- **THEN** it SHALL contain no references to `localStorage`, `STORAGE_KEY`, or `sessionStorage`

### Requirement: Dirty tracking and save state

The composable SHALL track dirty state against the last-saved snapshot: in cards mode by deep-comparing `cards` against it, ignoring each card's internal `id` but considering `role`, `body`, count, and order (reorders count as dirty); in raw-text mode by string-comparing the textarea content. It SHALL expose an `isDirty` computed and `isSaving` ref, plus an async `save()` that calls `PUT /api/template` with the serialised body for the active mode.

#### Scenario: Dirty comparison ignores card ids

- **WHEN** the current cards differ from the last-saved snapshot only by each card's internal `id`
- **THEN** `isDirty` SHALL be `false`; reordering the same cards SHALL make it `true`

### Requirement: Composable exposed state and helpers

The composable SHALL expose `cards: Ref<MessageCard[]>`, `parseError: Ref<string | null>`, `useRawFallback: Ref<boolean>`, `topLevelContentDropped: Ref<boolean>`, and `originalRawSource: Ref<string>` (mutated only on Load/Save/Reset, never by mode toggles). It SHALL also expose `addCard()`, `deleteCard(id)`, `moveCardUp(id)`, `moveCardDown(id)`, and `toggleRawFallback()`, which implements the cards ↔ raw round-trip without mutating `originalCards` or `originalRawSource`.

#### Scenario: Composable exposes documented refs and helpers

- **WHEN** a component calls `usePromptEditor()`
- **THEN** it SHALL receive `cards`, `parseError`, `useRawFallback`, `topLevelContentDropped`, `originalRawSource`, `addCard`, `deleteCard`, `moveCardUp`, `moveCardDown`, and `toggleRawFallback`, with `addCard()` appending a card and `moveCardUp`/`moveCardDown` reordering without touching the baselines

### Requirement: PromptEditor component events

The `PromptEditor.vue` component SHALL NOT use `defineEmits` to declare a `close` event. The component SHALL NOT emit `close` — navigation is handled by router and settings sidebar. The component SHALL emit a `saved` event after a successful save operation to allow parent components (e.g., `PromptEditorPage.vue`) to react — such as reloading the preview panel.

#### Scenario: No close event
- **WHEN** the `PromptEditor.vue` component is inspected
- **THEN** it SHALL NOT contain `defineEmits` for a `close` event and SHALL NOT emit any `close` event

#### Scenario: Saved event emitted after save
- **WHEN** the `save()` method completes successfully
- **THEN** the component SHALL emit a `saved` event

### Requirement: Editor textarea is the sole scroll container for template text

In raw-text fallback mode, `.editor-textarea` SHALL be the only scroll container for template content. The flex chain `.editor-root` → `.editor-textarea-wrap` → `<textarea class="editor-textarea">` SHALL stop overflow at the textarea: `.editor-textarea-wrap` SHALL declare `flex: 1; min-height: 0; overflow: hidden`, and `.editor-textarea` SHALL keep `width: 100%; height: 100%; resize: none` so the native textarea manages its own internal scroll.

#### Scenario: Editor textarea wrap declares clip rules in the source (raw-text fallback)

- **WHEN** `PromptEditor.vue`'s scoped style block is read as text
- **THEN** the `.editor-textarea-wrap` rule SHALL declare `flex: 1`, `min-height: 0`, and `overflow: hidden`
- **AND** the `.editor-textarea` rule SHALL declare `width: 100%`, `height: 100%`, and `resize: none`

#### Scenario: Toolbar stays pinned when textarea content overflows in raw-text fallback (manual smoke)

- **WHEN** the editor is in raw-text fallback mode, the textarea contains text longer than its visible height, and the user scrolls inside the textarea in a real browser
- **THEN** the editor toolbar SHALL remain visible and at the same position relative to the viewport
- **AND** that pinned toolbar SHALL be `.editor-toolbar`, including the "儲存" / "預覽 Prompt" buttons and the variable pills, which SHALL NOT scroll with the textarea content
- **AND** the textarea SHALL scroll its own content internally
- **AND** this scenario is verified by manual browser smoke (Happy DOM does not perform real layout)

### Requirement: Cards mode scroll containment

In cards mode, `.editor-cards-list` SHALL fill the same flex slot and be the only scroll container. Each card body textarea SHALL NOT force page scroll: its `min-height` SHALL be bounded so one very long message cannot push the toolbar offscreen, and long bodies scroll inside their own card textarea. The page (`PromptEditorPage.vue` and ancestors up to `.settings-layout`) SHALL NOT scroll from long content in either mode, depending on the `:has(.editor-page)` cap in `settings-page`.

#### Scenario: Cards list scrolls but page does not (manual smoke)

- **WHEN** the editor is in cards mode, the user has many cards or long bodies, and the user scrolls the cards list in a real browser
- **THEN** the `.editor-cards-list` SHALL scroll its own content internally and the document body's `scrollTop` SHALL remain `0`
- **AND** the toolbar SHALL remain pinned at the top of the editor pane
- **AND** each card body textarea SHALL allow `resize: vertical` so long bodies scroll inside their own card
- **AND** this scenario is verified by manual browser smoke

#### Scenario: Long template does not scroll the page in raw-text fallback (manual smoke)

- **WHEN** the user pastes a template that is many times taller than the viewport into the editor in raw-text fallback mode in a real browser
- **THEN** the document body's `scrollTop` SHALL remain `0` and the body SHALL produce no vertical scrollbar
- **AND** the only element that scrolls in response to the user dragging the scrollbar near the textarea SHALL be the `<textarea class="editor-textarea">` itself
- **AND** this scenario is verified by manual browser smoke

#### Scenario: Textarea scroll does not affect preview scroll (no JS sync)

- **GIVEN** the preview pane is open alongside the editor
- **WHEN** test code mutates the textarea's `scrollTop` programmatically (raw-text fallback) or any card body's `scrollTop` (cards mode)
- **THEN** `.preview-content`'s `scrollTop` SHALL remain at its prior value (proving no JS scroll-sync handler exists)
- **AND** the converse SHALL also hold: mutating `.preview-content`'s `scrollTop` SHALL NOT change either the textarea's or any card body's `scrollTop`

### Requirement: Template editor and prompt editor have distinct responsibilities

The writer-mode UI SHALL ship two distinct settings pages: `/settings/prompt-editor` (existing) for editing chat-history message cards and the engine system prompt, and `/settings/template-editor` (new) for editing Vento template source with lint and preview. Both SHALL be reachable from the SettingsLayout sidebar as independent entries. Plugin promptFragments and lore passages SHALL be edited only via the new template-editor and SHALL NOT appear in the prompt-editor's tree.

#### Scenario: Both routes appear in sidebar

- **WHEN** the user opens `/settings`
- **THEN** the sidebar shows both "Prompt Editor" and "Template Editor" entries

#### Scenario: Plugin fragments not listed in prompt-editor

- **WHEN** the user opens `/settings/prompt-editor`
- **THEN** the listed templates contain only `system.md` (and overrides)
- **AND** plugin fragments and lore passages are absent

### Requirement: Failed save or reset is shown

When saving or resetting the template fails, `PromptEditor.vue` SHALL show the reason in an element with `role="alert"` until the next save or reset, or until the user closes it. It SHALL include the `expressions` that the server has refused, and SHALL show everything as plain text. The text in the editor and `isDirty` SHALL stay unchanged.

#### Scenario: Server refuses the template
- **WHEN** `PUT /api/template` answers with an error that has a `detail` and a list `expressions`
- **THEN** the editor SHALL show the `detail` and every expression, and SHALL NOT emit `saved`

#### Scenario: Next save succeeds
- **WHEN** the user saves again and the server accepts the template
- **THEN** the message SHALL disappear

#### Scenario: Reset fails
- **WHEN** `DELETE /api/template` answers with an error
- **THEN** the editor SHALL show the reason and SHALL NOT load the template again
