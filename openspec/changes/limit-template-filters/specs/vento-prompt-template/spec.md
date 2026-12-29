# Vento prompt template

## ADDED Requirements

### Requirement: Allowed pipe filters

In a variable tag, `validateTemplate()` SHALL accept after `|>` only the names in the constant `TEMPLATE_FILTERS`: the filters that the Vento engine registers, and string methods that take no argument, return a string and leave the value unchanged. It SHALL refuse an expression with any other name after `|>`, and the error SHALL name the refused filters and the allowed ones. The variable catalog of the template lint and the completion of the code editor SHALL offer the same names.

#### Scenario: Allowed filters
- **WHEN** a template contains `{{ user_input |> trim |> toUpperCase }}`
- **THEN** `validateTemplate()` SHALL return no error, and the template lint SHALL report no unknown variable

#### Scenario: Filter that is not on the list
- **WHEN** a template contains `{{ user_input |> upper }}`, alone or in a chain with allowed filters
- **THEN** `validateTemplate()` SHALL return one error for the expression, which contains the position, the name `upper` and the names of the allowed filters
- **AND** the template lint SHALL show this error with the rule `vento.unsafe-expression`

#### Scenario: Completion in the code editor
- **WHEN** the user asks for a completion after `|>` in the code editor
- **THEN** the editor SHALL offer exactly the allowed filters

### Requirement: Names in template tags

`validateTemplate()` SHALL refuse a name that cannot be a variable of the template, wherever a tag uses a name for a value: alone, at the head of a filter chain, as an operand of `for`, `if` or `message`, and as a loop variable. Such names are the reserved names of the Vento engine, all names of the global object except `name`, those on `Object.prototype`, the data variable, and the block tag `echo`. The error SHALL name what it refuses. `if true` and `if false` SHALL stay allowed.

#### Scenario: Name of a global
- **WHEN** a template contains `{{ process }}`, `{{ process |> trim }}`, `{{ if process }}`, `{{ message process }}`, `{{ for x of process }}` or `{{ for process of items }}`
- **THEN** `validateTemplate()` SHALL return one error for the tag, which contains the position and the name `process`
- **AND** the template lint SHALL show this error with the rule `vento.unsafe-expression`

#### Scenario: Other names that are no variables
- **WHEN** a tag uses `this`, `it`, `echo`, `constructor` or an inherited name of the global object in the same way
- **THEN** `validateTemplate()` SHALL return an error that contains the name

#### Scenario: Internal name
- **WHEN** a tag contains a name that starts with `__`, such as `{{ __messageState }}`
- **THEN** `validateTemplate()` SHALL return an error that contains the name as the reason

#### Scenario: Name that the engine looks up in the data
- **WHEN** a template contains `{{ name }}`
- **THEN** `validateTemplate()` SHALL return no error, even in a runtime that has a global `name`

#### Scenario: Variables of the server
- **WHEN** a template uses the variables that the variable catalog lists for the core and the built-in plugins
- **THEN** `validateTemplate()` SHALL return no error for them

#### Scenario: Constant condition
- **WHEN** a template contains `{{ if false }}` or `{{ if true }}`
- **THEN** `validateTemplate()` SHALL return no error for the tag

#### Scenario: Loop tags
- **WHEN** a template contains `{{ break }}` or `{{ continue }}` inside a loop
- **THEN** `validateTemplate()` SHALL return no error for the tag

### Requirement: Loops do not call functions

The template engine SHALL NOT call a function that is the operand of a `for` loop. Such a loop SHALL produce no output.

#### Scenario: Function in the template data
- **WHEN** a template iterates over a variable whose value is a function
- **THEN** the function SHALL NOT be called, and the loop SHALL produce no output

#### Scenario: Function inside an object
- **WHEN** a template iterates over an object, and a loop inside it iterates over a member that is a function
- **THEN** the function SHALL NOT be called, and the loop over the other members SHALL work as before

### Requirement: Comment tags

`validateTemplate()` SHALL accept a tag as a comment only when `#` directly follows `{{`. These are the tags that the Vento engine treats as comments.

#### Scenario: Comment
- **WHEN** a template contains `{{# note #}}`
- **THEN** `validateTemplate()` SHALL return no error

#### Scenario: Tag with a space before the hash sign
- **WHEN** a template contains `{{ # note }}`
- **THEN** `validateTemplate()` SHALL return an error for the tag

#### Scenario: Closing tag of a block inside a comment
- **WHEN** a template contains `{{ echo }}text{{# {{ /echo }}`, where the Vento engine finds the end of the block inside the comment
- **THEN** `validateTemplate()` SHALL return an error that contains the name `echo`

### Requirement: Trim markers

`validateTemplate()` SHALL accept a `-` as a trim marker only when it directly follows `{{` or directly precedes `}}`. These are the places where the Vento engine treats it as one.

#### Scenario: Trim marker
- **WHEN** a template contains `{{- user_input -}}`
- **THEN** `validateTemplate()` SHALL return no error

#### Scenario: Dash with a space beside the braces
- **WHEN** a template contains `{{ - user_input }}` or `{{ user_input - }}`
- **THEN** `validateTemplate()` SHALL return an error for the tag

## MODIFIED Requirements

### Requirement: Lint pipeline uses compile() AST path

The engine SHALL expose `ventoEnv.compile(source, filename?, defaults?): VentoTemplate` (synchronous), typed by the declarations that the `ventojs` package ships, and the lint pipeline SHALL use `compile()` rather than `runString()` to collect parse-time diagnostics. The lint SHALL compile only sources that pass `validateTemplate()`. The pipeline SHALL pass the compiled template on to later steps, such as the check of the variables.

#### Scenario: compile() catches parse-time SourceError

- **GIVEN** a template that passes the check and includes nested `{{ message }}` blocks
- **WHEN** the lint pipeline calls `ventoEnv.compile(source, "<lint>")` (sync)
- **THEN** the call throws a `SourceError` whose `name === "SourceError"`
- **AND** the lint pipeline maps this to a `vento.message-nested` diagnostic

#### Scenario: compile() does not invoke filesystem IO

- **WHEN** the lint pipeline compiles a template that passes the check and references variables it does not have
- **THEN** the call throws a parse error OR returns a compiled template, which the pipeline does not call
- **AND** no filesystem reads occur, because only the in-memory source is compiled

#### Scenario: Refused source

- **WHEN** `validateTemplate()` refuses the source that the lint pipeline receives
- **THEN** the pipeline SHALL NOT call `compile()`
