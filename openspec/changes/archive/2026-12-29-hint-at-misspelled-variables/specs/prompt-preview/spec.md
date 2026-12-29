## REMOVED Requirements

### Requirement: Response format

**Reason**: It described fields that the endpoint never returned in this form, such as `systemPrompt`, `pluginContributions` and `templateVariables`.

**Migration**: None. "Response of the prompt preview" takes its place.

### Requirement: Plugin contribution visibility

**Reason**: The response contains the names of the variables, not the text of each contribution.

**Migration**: None. "Names of plugin variables in the preview" takes its place.

### Requirement: Typed response handling

**Reason**: It named interfaces and fields that do not exist, such as `PromptPreviewResponse`, `prompt` and `errors`.

**Migration**: None. "Typed preview response" takes its place.

### Requirement: New template-preview endpoint coexists with story preview-prompt

**Reason**: It described the moment of the introduction, when the older endpoint stayed as it was. The response of that endpoint changes now.

**Migration**: None. "Template preview and prompt preview are separate endpoints" takes its place.

## MODIFIED Requirements

### Requirement: API endpoint

The server SHALL expose `POST /api/stories/:series/:name/preview-prompt` behind the passphrase check. The body SHALL contain `message` like the body of the chat endpoint, and MAY contain a `template` that replaces the stored one. The endpoint SHALL build the prompt with the same pipeline as the chat endpoint, including chapter context, plugin variables and `prompt-assembly` hooks, and SHALL return it without calling the LLM API.

#### Scenario: Preview prompt for a story with existing chapters
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with `{ "message": "Continue the story" }` and the story has existing chapters
- **THEN** the server SHALL return HTTP 200 with the messages that the chat endpoint would send, without calling the LLM API

#### Scenario: Preview prompt for a first-round story
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with `{ "message": "Begin" }` and the story has no chapters with content
- **THEN** the server SHALL return HTTP 200 with the rendered prompt where `isFirstRound` is `true` and `previous_context` has no entries

#### Scenario: Preview with missing story
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with a valid series and story name for which no directory exists
- **THEN** the server SHALL answer like for a story without chapters
- **AND** it SHALL NOT create the directory

#### Scenario: Template override
- **WHEN** the body contains the string `template`
- **THEN** the server SHALL render that template instead of the one at `PROMPT_FILE`

#### Scenario: Preview with missing message
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with the body `{}` or with an empty `message`
- **THEN** the server SHALL return HTTP 400 with Problem Details that say that a message is required

### Requirement: Frontend panel


The reader UI SHALL include `PromptPreview.vue`, rendered inline in `PromptEditorPage.vue`'s flex layout behind a parent-controlled `v-if`/`v-show` toggle, with no fixed positioning, Teleport, `close` emit, or semi-transparent backdrop. Chat-input triggers SHALL send the current message; editor triggers SHALL send the content of the editor as a `template` override; series/story context SHALL come from `useChapterNav().getBackendContext()`.

#### Scenario: Preview rendered inline within editor page
- **WHEN** the user toggles the preview on within the prompt editor page
- **THEN** the `PromptPreview.vue` component SHALL render inline within `PromptEditorPage.vue`'s flex layout (e.g., side-by-side with or below the editor textarea), not as a fixed-position overlay

#### Scenario: Preview panel displays rendered prompt
- **WHEN** the preview component receives a successful response
- **THEN** it SHALL display each entry of `messages` with its role in a scrollable area, the names in `fragments`, and the number of chapters from `variables`

#### Scenario: Preview panel handles Vento template error
- **WHEN** the preview endpoint returns a 422 response with a structured Vento error
- **THEN** the component SHALL show the `message` of the error and SHALL NOT show any message of the prompt

#### Scenario: No fixed positioning or Teleport
- **WHEN** the `PromptPreview.vue` component styles are inspected
- **THEN** there SHALL be no `position: fixed`, no `left: 0`, no `width: 33vw`, and no use of Vue's `<Teleport>` directive

#### Scenario: No close emit or backdrop
- **WHEN** the `PromptPreview.vue` component is rendered within the settings page
- **THEN** it SHALL NOT emit a `close` event and SHALL NOT render a semi-transparent backdrop — visibility is managed by the parent component's reactive toggle

#### Scenario: Series/story context from composable
- **WHEN** the preview component sends a request to `POST /api/stories/:series/:name/preview-prompt`
- **THEN** the `:series` and `:name` path parameters SHALL be obtained from `useChapterNav().getBackendContext()` to ensure the preview uses the currently active story context

## ADDED Requirements

### Requirement: Response of the prompt preview

A successful preview SHALL return a JSON object with `messages`, the messages for the LLM API in their order; `fragments`, the names of the prompt variables that plugins provide; `variables`, a summary with `previous_context`, `user_input` and `isFirstRound`; and `misspelledVariables`, a list of `{ name, suggestion }` for the variables described in "Misspelt template variables". A template that does not render SHALL return HTTP 422 with the structured Vento error.

#### Scenario: Successful preview
- **WHEN** the template renders
- **THEN** every entry of `messages` SHALL have a `role` and a `content`, as in the request that the chat endpoint would send
- **AND** `variables.previous_context` SHALL be a string that states the number of chapters in the context, not their text

#### Scenario: No plugin variables
- **WHEN** no plugin provides a prompt variable
- **THEN** `fragments` SHALL be an empty array

#### Scenario: No misspelt variables
- **WHEN** every variable of the template exists or has no similar name
- **THEN** `misspelledVariables` SHALL be an empty array

#### Scenario: Template error
- **WHEN** the template does not compile or rendering fails
- **THEN** the server SHALL return HTTP 422 with the fields of the structured Vento error

### Requirement: Names of plugin variables in the preview

The prompt preview component SHALL show the names of the prompt variables that plugins provide, apart from the messages of the prompt.

#### Scenario: Names of plugin variables
- **WHEN** the preview response contains names in `fragments`
- **THEN** the component SHALL show every name in the summary above the messages

#### Scenario: Summary of the context
- **WHEN** the preview response contains `variables`
- **THEN** the summary SHALL show the number of chapters from `variables.previous_context`

### Requirement: Typed preview response

The component SHALL read a successful preview response through the interface `PromptPreviewResult`, which declares `messages`, `fragments`, `variables` and `misspelledVariables`, so that the type check covers every access. It SHALL decide by the HTTP status whether the response is a preview or an error.

#### Scenario: Type check of the response
- **WHEN** the component accesses a field that `PromptPreviewResult` does not declare
- **THEN** `bun run typecheck` SHALL fail

#### Scenario: Error response
- **WHEN** the endpoint answers with a status other than 2xx
- **THEN** the component SHALL NOT read the body as a `PromptPreviewResult` and SHALL show the error

### Requirement: Template preview and prompt preview are separate endpoints

`POST /api/templates/preview` SHALL serve the preview of the template editor with three fixture modes (`default`, `inline`, `current`), and `POST /api/stories/:series/:name/preview-prompt` SHALL serve the preview of the prompt editor. The two endpoints SHALL NOT share request bodies or response shapes.

#### Scenario: Preview of a story

- **WHEN** a client posts `POST /api/stories/demo/ch01/preview-prompt` with a `message`
- **THEN** the response SHALL have the shape described in "Response of the prompt preview"

#### Scenario: Template preview accepts the fixture parameter

- **WHEN** a client posts `POST /api/templates/preview` with `{ source, fixture: "default", templatePath }`
- **THEN** the response contains `messages`, `variables`, optional `ventoError`, and `fixtureUsed`
- **AND** the response is NOT the prompt-editor shape

### Requirement: Misspelt template variables

Vento renders a variable that does not exist as empty text. When the system prompt template reads such a variable and its name nearly matches an existing one, the server SHALL name both in `misspelledVariables` of the preview and in a log warning, and the preview component SHALL show them. The hint SHALL NOT change the rendered messages or stop a request, and names without a near match SHALL cause no hint.

#### Scenario: Variable with a typing error
- **GIVEN** a template that contains `{{ user_inptu }}`
- **WHEN** the author opens the preview
- **THEN** `misspelledVariables` SHALL contain `{ "name": "user_inptu", "suggestion": "user_input" }`
- **AND** the preview component SHALL show both names

#### Scenario: Generation with a misspelt variable
- **WHEN** a chat request renders a template with a misspelt variable
- **THEN** the server SHALL log a warning with both names
- **AND** it SHALL send the same messages as without this check

#### Scenario: Variable of a plugin that is not installed
- **WHEN** the template reads a variable that does not exist and resembles no existing name
- **THEN** the server SHALL NOT report it

#### Scenario: Variable that the template tests
- **WHEN** the template tests a variable with `{{ if <name> }}`
- **THEN** the server SHALL NOT report that variable, even if its name resembles another one

#### Scenario: Names that are similar on purpose
- **WHEN** two names differ only in their digits, or only in one letter of a short name (without underscores, fewer than 4 characters, or fewer than 6 after the prefix `lore_`)
- **THEN** the server SHALL NOT report one as a misspelling of the other
