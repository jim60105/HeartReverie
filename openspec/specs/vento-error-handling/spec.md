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
- **THEN** the `renderSystemPrompt()` function SHALL return the rendered string normally without triggering error handling

### Requirement: Error types


The error handling SHALL recognize missing variables, syntax errors, include-file-not-found, type errors in template logic, and the `multi-message` variants `multi-message:invalid-role`, `multi-message:nested`, `multi-message:no-user-message`, and `multi-message:assembly-corrupt`. Each SHALL map to a structured error carrying an actionable `message` and `suggestion` naming the offending role, nesting, missing user block, or corrupt sentinel.

#### Scenario: Missing variable error
- **WHEN** the template references `{{ nonexistent_var }}` and `nonexistent_var` is not in the template data
- **THEN** the error handler SHALL identify this as a missing variable error and include the variable name in the structured error

#### Scenario: Syntax error in template
- **WHEN** the template contains a malformed `{{ }}` block such as `{{ if unclosed`
- **THEN** the error handler SHALL identify this as a syntax error and include the approximate location in the structured error

#### Scenario: Include file not found
- **WHEN** the template contains `{{ include }}` referencing `./nonexistent-file.md` and the file does not exist
- **THEN** the error handler SHALL identify this as an include-not-found error and include the missing file path in the structured error

#### Scenario: Type error in template logic
- **WHEN** the template contains `{{ for item of status_data }}` but `status_data` is a string instead of an iterable
- **THEN** the error handler SHALL identify this as a type error and include the variable name and expected type in the structured error

#### Scenario: Invalid message role
- **WHEN** a `{{ message }}` tag's role expression resolves to a value outside the allow-list `{"system", "user", "assistant"}`
- **THEN** the error handler SHALL surface this as a `multi-message:invalid-role` error, raised at compile time for string-literal roles and at runtime for identifier roles, as defined by the `vento-message-tag` capability with `message` describing the offending role value, `templateFile` set to the rendered template path, and `suggestion` instructing the user to use one of the three allowed roles

#### Scenario: Nested message blocks
- **WHEN** the template opens a `{{ message }}` block inside the body of another `{{ message }}` block
- **THEN** the error handler SHALL surface this as a `multi-message:nested` error, detected at compile time during body-token scanning even if the inner tag would never execute with `message` describing the nesting violation and `suggestion` instructing the user to split the nested block out to the top level

#### Scenario: Missing user-role message
- **WHEN** the assembled `ChatMessage[]` contains no `user`-role element after a successful render
- **THEN** the error handler SHALL surface this as a `multi-message:no-user-message` error with `message` explaining that the template must emit at least one `{{ message "user" }}` block (or include `{{ user_input }}` inside one), `templateFile` set to the template path, and `suggestion` instructing the user to add a `{{ message "user" }}{{ user_input }}{{ /message }}` block (typically near the end of the template)

#### Scenario: Corrupt assembly sentinel is reported

- **WHEN** `splitRenderedMessages()` encounters a sentinel whose captured numeric index is out-of-bounds, duplicated, or inconsistent with the per-render side-channel buffer
- **THEN** the error handler SHALL surface this as a `multi-message:assembly-corrupt` error
- **AND** the error SHALL act as a defensive guard against forged sentinels rather than corrupting the assembled message list

### Requirement: Structured error response


On template error, the error handler SHALL produce a structured error object with `message` (human-readable description), `templateFile` (template path), `line` (approximate line number or `null`), `variable` (name or `null`), and `suggestion` (fix hint). The same object SHALL drive both the API response and frontend display.

#### Scenario: Structured error for missing variable
- **WHEN** a missing variable error occurs for `custom_plugin_var` in `system.md`
- **THEN** the structured error SHALL contain `message` describing the missing variable, `templateFile` as `system.md`, `variable` as `custom_plugin_var`, and `suggestion` indicating to check if the plugin providing this variable is enabled

#### Scenario: Structured error for syntax error
- **WHEN** a syntax error occurs at approximately line 42 of the template
- **THEN** the structured error SHALL contain `message` describing the syntax issue, `templateFile` as the template path, `line` as `42`, `variable` as `null`, and `suggestion` hinting to check the Vento syntax at that line

#### Scenario: Line number unavailable
- **WHEN** the Vento engine does not provide line number information for an error
- **THEN** the `line` field SHALL be `null`

### Requirement: Frontend display


Template errors SHALL surface in the chat UI as a `VentoErrorCard.vue` component accepting typed props `message` (required string), `source` (optional template path), `line` (optional number), and `suggestion` (optional string), matching the `renderVentoError()` data shape. The card SHALL be visually distinct from normal chat messages via scoped styles and SHALL NOT hide the error behind a generic message.

#### Scenario: Error card rendered as Vue component
- **WHEN** the chat endpoint returns an HTTP 422 template error response
- **AND** the card SHALL be recognizable via a `red/warning` border and error icon
- **THEN** the frontend SHALL render a `<VentoErrorCard>` component in the chat area, passing the error details as typed props

#### Scenario: Error card accepts typed props
- **WHEN** `<VentoErrorCard>` is instantiated with `message="Missing variable: custom_var"`, `source="system.md"`, `:line="42"`, `suggestion="Check if the plugin is enabled"`
- **THEN** the component SHALL render all four fields in the error card UI

#### Scenario: Optional props omitted gracefully
- **WHEN** `<VentoErrorCard>` is instantiated with only `message="Unknown error"` and no `source`, `line`, or `suggestion` props
- **THEN** the component SHALL render the message and omit display of the missing optional fields without errors

#### Scenario: Error card shows actionable information
- **WHEN** the error card is displayed with a missing variable error
- **THEN** the card SHALL show the variable name (via `message`), the template file (via `source`), and the suggestion text so the user can take corrective action

#### Scenario: Error card does not block further interaction
- **WHEN** a template error is displayed
- **THEN** the chat input SHALL remain functional, allowing the user to correct the issue and retry

### Requirement: VentoErrorCard component structure

The `VentoErrorCard.vue` component SHALL be implemented as a Vue 3 Single File Component using `<script setup lang="ts">`. The component SHALL define its props interface using `defineProps<T>()` with a TypeScript interface specifying `message: string`, `source?: string`, `line?: number`, and `suggestion?: string`. The component SHALL use scoped styles (`<style scoped>`) for its error card styling.

#### Scenario: Component uses script setup with TypeScript
- **WHEN** the `VentoErrorCard.vue` file is compiled by Vite
- **THEN** it SHALL contain `<script setup lang="ts">` and use `defineProps` with a TypeScript interface for type-safe prop definitions

#### Scenario: Component styling is scoped
- **WHEN** the `VentoErrorCard` component is rendered alongside other components
- **THEN** its error card styles SHALL NOT leak to other components due to `<style scoped>`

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

### Requirement: Graceful degradation

For non-fatal template issues such as undefined optional variables, the system SHALL consider providing a default value (e.g., empty string) and logging a warning rather than failing the entire render. The system SHALL distinguish between required variables (e.g., `scenario`, `previous_context`) whose absence is a fatal error, and optional variables (e.g., plugin-contributed variables) whose absence may be handled gracefully.

#### Scenario: Optional variable is undefined
- **WHEN** a plugin-contributed optional variable is not available (e.g., the plugin is disabled) but is referenced in the template
- **THEN** the renderer SHALL substitute a default empty string for the variable, log a warning identifying the missing variable and its source, and continue rendering

#### Scenario: Required variable is undefined
- **WHEN** a core required variable such as `scenario` is missing from the template data
- **THEN** the renderer SHALL treat this as a fatal error and produce a structured error response

#### Scenario: Warning logged for graceful fallback
- **WHEN** a non-fatal variable substitution occurs
- **THEN** the server SHALL log a warning including the variable name, its expected source (plugin name or core), and the default value used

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

