# Prompt preview

## MODIFIED Requirements

### Requirement: Frontend panel

The reader UI SHALL include `PromptPreview.vue`, rendered inline in `PromptEditorPage.vue`'s flex layout behind a parent-controlled `v-if`/`v-show` toggle, with no fixed positioning, Teleport, `close` emit, or semi-transparent backdrop. Every request SHALL contain the current content of the editor as `template`, saved or not, and the text of the chat input as `message`; series/story context SHALL come from `useChapterNav().getBackendContext()`.

#### Scenario: Preview rendered inline within editor page
- **WHEN** the user toggles the preview on within the prompt editor page
- **THEN** the `PromptPreview.vue` component SHALL render inline within `PromptEditorPage.vue`'s flex layout (e.g., side-by-side with or below the editor textarea), not as a fixed-position overlay

#### Scenario: Preview panel displays rendered prompt
- **WHEN** the preview component receives a successful response
- **THEN** it SHALL display each entry of `messages` with its role in a scrollable area, the names in `fragments`, and the number of chapters from `variables`

#### Scenario: Preview panel handles Vento template error
- **WHEN** the preview endpoint returns a 422 response with a structured Vento error
- **THEN** the component SHALL show the `message` of the error and the `expressions`, when the response lists any, and SHALL NOT show any message of the prompt

#### Scenario: No fixed positioning or Teleport
- **WHEN** the `PromptPreview.vue` component styles are inspected
- **THEN** there SHALL be no `position: fixed`, no `left: 0`, no `width: 33vw`, and no use of Vue's `<Teleport>` directive

#### Scenario: No close emit or backdrop
- **WHEN** the `PromptPreview.vue` component is rendered within the settings page
- **THEN** it SHALL NOT emit a `close` event and SHALL NOT render a semi-transparent backdrop — visibility is managed by the parent component's reactive toggle

#### Scenario: Series/story context from composable
- **WHEN** the preview component sends a request to `POST /api/stories/:series/:name/preview-prompt`
- **THEN** the `:series` and `:name` path parameters SHALL be obtained from `useChapterNav().getBackendContext()` to ensure the preview uses the currently active story context

#### Scenario: Preview is updated after further edits
- **WHEN** the user changes the template while the preview is open, and then presses the button of the preview that updates it
- **THEN** the component SHALL send one request with the changed content and show the new result

#### Scenario: Empty template
- **WHEN** the content of the editor is empty or contains only whitespace
- **THEN** the component SHALL show that there is nothing to preview, and SHALL NOT send a request

#### Scenario: Answers arrive in another order
- **WHEN** the component has sent two requests and the answer to the first one arrives last
- **THEN** the component SHALL show the result of the second one

#### Scenario: Another story is loaded
- **WHEN** the user loads another story while the prompt editor is open, and then requests a preview
- **THEN** the request SHALL name the new story and contain the text of the chat input for that story, and SHALL NOT contain text that was typed for the previous one

#### Scenario: Whitespace around the message
- **WHEN** the text of the chat input starts or ends with whitespace
- **THEN** the component SHALL send it without that whitespace, as the chat input does

#### Scenario: Empty chat input
- **WHEN** the chat input is empty or contains only whitespace
- **THEN** the component SHALL send `(preview)` as `message`
