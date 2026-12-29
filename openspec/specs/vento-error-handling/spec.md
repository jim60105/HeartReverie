# Vento Error Handling

## Purpose

Error boundary for Vento template rendering that catches template errors and surfaces structured, actionable feedback to the user instead of silent failures or generic HTTP 500 responses.

## Requirements

### Requirement: Error catching

The `renderSystemPrompt()` function SHALL wrap the Vento template rendering call in a try/catch block. Any error thrown by the Vento engine during template compilation or rendering SHALL be caught and processed into a structured error response rather than propagating as an unhandled exception.

#### Scenario: Template rendering error is caught
- **WHEN** the Vento engine throws an error during `renderSystemPrompt()` execution
- **THEN** the error SHALL be caught by the try/catch block and SHALL NOT propagate as an unhandled exception or crash the server process

#### Scenario: Successful rendering passes through
- **WHEN** the Vento template renders without errors
- **THEN** the `renderSystemPrompt()` function SHALL return the assembled messages with `error: null`

### Requirement: VentoErrorCard component structure

The `VentoErrorCard.vue` component SHALL be implemented as a Vue 3 Single File Component using `<script setup lang="ts">`. The component SHALL define its props interface using `defineProps<T>()` with a TypeScript interface specifying `message: string`, `source?: string`, `line?: number`, `suggestion?: string` and `expressions?: string[]`. Its styles SHALL be the `.vento-error-*` rules in `reader-src/src/styles/base.css`.

#### Scenario: Component uses script setup with TypeScript
- **WHEN** the `VentoErrorCard.vue` file is compiled by Vite
- **THEN** it SHALL contain `<script setup lang="ts">` and use `defineProps` with a TypeScript interface for type-safe prop definitions

#### Scenario: Component styling is scoped
- **WHEN** the `VentoErrorCard` component is rendered alongside other components
- **THEN** its styles SHALL NOT affect them, because every selector names a class that begins with `vento-error`

#### Scenario: Rejected expressions
- **WHEN** the component receives `expressions`
- **THEN** it SHALL list each of them as text, so that markup in an expression is not interpreted

### Requirement: API response

When the chat endpoint (`POST /api/stories/:series/:name/chat`) encounters a Vento template error during prompt construction, the server SHALL return HTTP 422 (Unprocessable Entity) with the structured error object as the JSON response body. The server SHALL NOT return HTTP 500 for template rendering errors. The server SHALL NOT create a new chapter file when a template error occurs.

#### Scenario: Template error returns HTTP 422
- **WHEN** a Vento template error occurs during a chat request
- **THEN** the server SHALL return HTTP 422 with the structured error JSON body

#### Scenario: No chapter file created on template error
- **WHEN** a template error prevents prompt construction
- **THEN** the server SHALL NOT create a new chapter `.md` file

#### Scenario: Template error distinguished from server error
- **WHEN** a template error occurs
- **THEN** the server SHALL return HTTP 422 (not HTTP 500), allowing the frontend to distinguish template errors from unexpected server failures

### Requirement: Structured Vento error is carried over the WebSocket chat:error envelope

When a WebSocket chat generation fails with a Vento template error (`ChatError` with `code === "vento"` carrying `ventoError`), the server SHALL additively carry that payload on the `chat:error` envelope as optional `ventoError?: Record<string, unknown>`, matching the HTTP 422 `{ type: "vento-error", ... }` body. `detail` SHALL carry the thrown `ChatError.message` rather than a hard-coded constant, and both send and continue paths SHALL use the shared `translateChatError`.

#### Scenario: WebSocket chat:error carries structured ventoError for a template error
- **WHEN** a WebSocket `chat:send` (or `chat:continue`) fails with a `ChatError("vento", …, 422, ventoError)`
- **THEN** the server SHALL emit `{ type: "chat:error", id, detail: <short string>, ventoError: <structured payload> }` where `ventoError` matches the structured object the HTTP transport returns in its 422 body
- **AND** the envelope's `detail` SHALL be the thrown `ChatError.message`, not a hard-coded constant
- **AND** both the `chat:send` and `chat:continue` paths SHALL emit it through the shared `translateChatError` translator
- **AND** the `chat:error` variant of `WsServerMessage` SHALL carry the optional `ventoError` field additively

#### Scenario: Non-vento WebSocket errors omit ventoError
- **WHEN** a WebSocket chat round fails with a non-vento `ChatError` or an unexpected non-`ChatError` throw
- **THEN** the emitted `chat:error` envelope SHALL carry only `{ type, id, detail }` and SHALL NOT include a `ventoError` field

#### Scenario: Existing clients are unaffected by the additive field
- **WHEN** a client that does not recognize `ventoError` receives a `chat:error` envelope containing it
- **THEN** the client SHALL be able to process the message using only `type`, `id`, and `detail`, ignoring the unknown field

### Requirement: Kinds of template errors

An error that stops the rendering SHALL map to a structured error. The variants `multi-message:invalid-role`, `multi-message:nested`, `multi-message:no-user-message` and `multi-message:assembly-corrupt` SHALL be recognized and carry a `suggestion` that tells how to correct the template. Every other error that the Vento engine throws SHALL have the type `vento-error`.

#### Scenario: Missing variable
- **WHEN** the template references a variable that does not exist
- **THEN** it SHALL render as empty text without an error
- **AND** the requirement "Misspelt template variables" of `prompt-preview` SHALL apply

#### Scenario: Syntax error in template
- **WHEN** the template contains a malformed `{{ }}` block such as `{{ if unclosed`
- **THEN** the structured error SHALL have the type `vento-error` and the `message` of the Vento engine

#### Scenario: Tag outside the allow-list
- **WHEN** a template other than the built-in `system.md` contains a tag that the allow-list rejects, such as `{{ include "./other.md" }}`, a pipe filter that is not allowed, such as `{{ user_input |> nofilter }}`, or a name that cannot be a variable, such as `{{ process }}`
- **THEN** the template SHALL NOT be rendered, and the structured error SHALL list the rejected tags in `expressions`

#### Scenario: Literal role outside the list
- **WHEN** a template other than the built-in `system.md` contains `{{ message "robot" }}`
- **THEN** the template SHALL NOT be rendered, and `expressions` SHALL contain the tag, the refused role and the allowed roles

#### Scenario: Error while the template runs
- **WHEN** the engine throws while it runs a template that passed the check, or the built-in `system.md`, which is not checked; for example because the latter calls a filter that does not exist
- **THEN** the structured error SHALL have the type `vento-error` and the `message` of the Vento engine

#### Scenario: Invalid message role
- **WHEN** a `{{ message }}` tag's role expression resolves to a value outside the allow-list `{"system", "user", "assistant"}`
- **THEN** the error handler SHALL surface this as a `multi-message:invalid-role` error, raised at compile time for string-literal roles in the built-in `system.md` and at runtime for identifier roles, as defined by the `vento-message-tag` capability with `message` describing the offending role value, `source` set to the file name of the template, and `suggestion` instructing the user to use one of the three allowed roles

#### Scenario: Nested message blocks
- **WHEN** the template opens a `{{ message }}` block inside the body of another `{{ message }}` block
- **THEN** the error handler SHALL surface this as a `multi-message:nested` error, detected at compile time during body-token scanning even if the inner tag would never execute with `message` describing the nesting violation and `suggestion` instructing the user to split the nested block out to the top level

#### Scenario: Missing user-role message
- **WHEN** the assembled `ChatMessage[]` contains no `user`-role element after a successful render
- **THEN** the error handler SHALL surface this as a `multi-message:no-user-message` error with `message` explaining that the template must emit at least one `{{ message "user" }}` block (or include `{{ user_input }}` inside one), `source` set to the file name of the template, and `suggestion` instructing the user to add a `{{ message "user" }}{{ user_input }}{{ /message }}` block (typically near the end of the template)

#### Scenario: Corrupt assembly sentinel is reported

- **WHEN** `splitRenderedMessages()` encounters a sentinel whose captured numeric index is out-of-bounds, duplicated, or inconsistent with the per-render side-channel buffer
- **THEN** the error handler SHALL surface this as a `multi-message:assembly-corrupt` error
- **AND** the error SHALL act as a defensive guard against forged sentinels rather than corrupting the assembled message list

### Requirement: Structured error object

The structured error SHALL contain `type`, `stage`, `message` (the description of the error), `source` (the file name of the template), `line` (a number or `null`) and `suggestion` (a string or `null`). The same object SHALL be the body of the HTTP response and the `ventoError` of the WebSocket envelope. A template that the allow-list rejects SHALL instead yield `title`, `message`, `detail` and `expressions`.

#### Scenario: Error message names a line
- **WHEN** the message of the Vento engine contains `line 42`
- **THEN** `line` SHALL be `42`

#### Scenario: Line number unavailable
- **WHEN** the message of the Vento engine contains no line number
- **THEN** `line` SHALL be `null`

### Requirement: Error blocks in chapter text

The markdown pipeline SHALL render a `<vento-error>` block in the text of a chapter as a `VentoErrorCard.vue` component with the typed props `message` (required), `source`, `line` and `suggestion` (optional), which it reads from the elements of the same names in the block.

#### Scenario: Block in a chapter
- **WHEN** the text of a chapter contains `<vento-error><message>m</message><source>system.md</source><line>42</line></vento-error>`
- **THEN** the frontend SHALL render a `VentoErrorCard` with `message="m"`, `source="system.md"` and `line` as the number `42`

#### Scenario: Error card accepts typed props
- **WHEN** `<VentoErrorCard>` is instantiated with `message="Missing variable: custom_var"`, `source="system.md"`, `:line="42"`, `suggestion="Check if the plugin is enabled"`
- **THEN** the component SHALL render all four fields in the error card UI

#### Scenario: Optional props omitted gracefully
- **WHEN** `<VentoErrorCard>` is instantiated with only `message="Unknown error"` and no `source`, `line`, or `suggestion` props
- **THEN** the component SHALL render the message and omit display of the missing optional fields without errors
