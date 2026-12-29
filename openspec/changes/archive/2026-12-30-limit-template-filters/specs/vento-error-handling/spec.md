# Vento error handling

## MODIFIED Requirements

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
