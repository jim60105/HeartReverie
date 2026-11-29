# Vento Template Documentation

## Purpose

Specifies the requirements for user-facing documentation that explains the Vento template engine integration, available template variables, syntax usage, and the prompt construction pipeline design. Documentation is written in Traditional Chinese (正體中文).

## Requirements

### Requirement: Vento template documentation

Documentation SHALL be created under the `docs/` directory and SHALL be written entirely in Traditional Chinese (正體中文). It SHALL explain what the Vento template engine is and how it is integrated into this project for prompt construction.

#### Scenario: Documentation location and language
- **WHEN** the documentation is created
- **THEN** it SHALL reside under the `docs/` directory and SHALL be written entirely in Traditional Chinese (正體中文)

#### Scenario: Documentation explains the Vento integration
- **WHEN** a user reads the documentation
- **THEN** they SHALL find an explanation of what the Vento template engine is and how it is integrated into this project for prompt construction

### Requirement: Template variable reference

The documentation SHALL list all available template variables with their types and descriptions, including lore-codex variables and plugin-provided dynamic variables.

#### Scenario: Template variable reference
- **WHEN** a user reads the documentation
- **THEN** they SHALL find a complete listing of all available template variables (`previous_context`, `user_input`, `isFirstRound`, `plugin_fragments`, `series_name`, `story_name`, lore variables, and plugin-dynamic variables) with each variable's type and description
- **AND** `previous_context` SHALL be documented as an array of strings holding stripped chapter contents in numerical order
- **AND** `user_input` SHALL be documented as a string holding the raw user message
- **AND** `isFirstRound` SHALL be documented as a boolean indicating the first round with no existing chapter content
- **AND** `plugin_fragments` SHALL be documented as an array of strings of plugin-contributed prompt fragment bodies, ordered by handler priority
- **AND** `series_name` / `story_name` SHALL be documented as string identifiers of the active story
- **AND** `lore_all` / `lore_<tag>` / `lore_tags` SHALL be documented as lore-codex variables, and plugin-provided dynamic variables such as `status_data` SHALL be listed
- **AND** the documentation SHALL state that the `scenario` variable from earlier versions is no longer provided, lore variables having replaced it

### Requirement: Template syntax examples

The documentation SHALL explain how to use variables in Vento templates with syntax examples covering variable interpolation, iteration over arrays, and conditional rendering.

#### Scenario: Template syntax examples
- **WHEN** a user reads the documentation
- **THEN** they SHALL find syntax examples demonstrating Vento variable interpolation, array iteration (e.g., iterating over `previous_context` and `plugin_fragments`), conditional rendering (e.g., rendering `<start_hints>` only when `isFirstRound` is true), and the `{{ message }}` custom tag

### Requirement: Prompt construction pipeline documentation

The documentation SHALL describe the prompt construction pipeline design: the rendered template is the single source of truth for the upstream `messages` array, the server does NOT auto-append a user message outside the template, and the template MUST emit at least one `user`-role message via the `{{ message }}` tag.

#### Scenario: Pipeline design explanation
- **WHEN** a user reads the documentation
- **THEN** they SHALL find an explanation that the rendered template is the authoritative source of the upstream `messages` array, that the template MUST emit at least one `user`-role message, and that the server no longer auto-appends a trailing user turn
- **AND** the documentation SHALL explain that top-level template content outside any `{{ message }}` block is treated as `system`-role content interleaved in lexical order

### Requirement: Multi-message tag documentation

The documentation SHALL include a dedicated section on the `{{ message }}` custom tag covering its syntax, allowed roles, nesting prohibition, ordering and coalescing semantics, a worked multi-turn example, and plugin compatibility.

#### Scenario: Multi-message tag reference section
- **WHEN** a user reads the documentation
- **THEN** they SHALL find a dedicated `{{ message }}` tag section covering syntax, allowed roles, nesting rule, ordering / coalescing semantics, error variants (`multi-message:invalid-role`, `multi-message:nested`, `multi-message:no-user-message`), and at least one worked multi-turn example
- **AND** the documented syntax SHALL include `{{ message "system" }}…{{ /message }}`, `{{ message "user" }}…{{ /message }}`, `{{ message "assistant" }}…{{ /message }}`, and the identifier-role variant `{{ message <ident> }}…{{ /message }}`
- **AND** the documented allowed roles SHALL be exactly `system`, `user`, and `assistant`, with any other role surfacing a Vento error of type `multi-message:invalid-role`
- **AND** the documentation SHALL state that nested `{{ message }}` blocks raise `multi-message:nested`
- **AND** the documented ordering SHALL state that messages and top-level segments interleave in source order, adjacent system messages are coalesced, and adjacent same-role non-system messages are preserved as separate turns
- **AND** the worked example SHALL show a multi-turn template (persona system → few-shot user/assistant pair → live user turn)
- **AND** the documentation SHALL note that existing `prompt-assembly` plugin fragments continue to work, with authors choosing whether to wrap them in a role-tag block
