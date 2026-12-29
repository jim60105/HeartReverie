## REMOVED Requirements

### Requirement: Error types

**Reason**: It listed errors that cannot occur: Vento renders a missing variable as empty text, and the allow-list rejects `include`.

**Migration**: None. "Kinds of template errors" takes its place.

### Requirement: Structured error response

**Reason**: It described the fields `templateFile` and `variable`, which do not exist.

**Migration**: None. "Structured error object" takes its place.

### Requirement: Frontend display

**Reason**: The chat input shows failed requests as a line of text. `VentoErrorCard` is used only for `<vento-error>` blocks in the text of a chapter.

**Migration**: None. "Error blocks in chapter text" takes its place.

### Requirement: Graceful degradation

**Reason**: The code never distinguished required from optional variables. Vento renders every variable that does not exist as empty text, and the server cannot know whether that is intended.

**Migration**: None. The requirement "Misspelt template variables" of `prompt-preview` describes the warning for names that are probably wrong.

## MODIFIED Requirements

### Requirement: Error catching

The `renderSystemPrompt()` function SHALL wrap the Vento template rendering call in a try/catch block. Any error thrown by the Vento engine during template compilation or rendering SHALL be caught and processed into a structured error response rather than propagating as an unhandled exception.

#### Scenario: Template rendering error is caught
- **WHEN** the Vento engine throws an error during `renderSystemPrompt()` execution
- **THEN** the error SHALL be caught by the try/catch block and SHALL NOT propagate as an unhandled exception or crash the server process

#### Scenario: Successful rendering passes through
- **WHEN** the Vento template renders without errors
- **THEN** the `renderSystemPrompt()` function SHALL return the assembled messages with `error: null`

## ADDED Requirements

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
- **WHEN** a template other than the built-in `system.md` contains a tag that the allow-list rejects, such as `{{ include "./other.md" }}`
- **THEN** the template SHALL NOT be rendered, and the structured error SHALL list the rejected tags in `expressions`

#### Scenario: Error while the template runs
- **WHEN** the template calls a filter that does not exist, such as `{{ user_input |> nofilter }}`
- **THEN** the structured error SHALL have the type `vento-error` and the `message` of the Vento engine

#### Scenario: Invalid message role
- **WHEN** a `{{ message }}` tag's role expression resolves to a value outside the allow-list `{"system", "user", "assistant"}`
- **THEN** the error handler SHALL surface this as a `multi-message:invalid-role` error, raised at compile time for string-literal roles and at runtime for identifier roles, as defined by the `vento-message-tag` capability with `message` describing the offending role value, `source` set to the file name of the template, and `suggestion` instructing the user to use one of the three allowed roles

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
