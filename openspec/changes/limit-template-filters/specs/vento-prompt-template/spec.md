# Vento prompt template

## ADDED Requirements

### Requirement: Allowed pipe filters

`validateTemplate()` SHALL accept after `|>` only the names in the constant `TEMPLATE_FILTERS`: the filters that the Vento engine registers, and string methods that take no argument, return a string and leave the value unchanged. It SHALL refuse an expression with any other name after `|>`, and the error SHALL name the refused filters and the allowed ones. The variable catalog of the template lint and the completion of the code editor SHALL offer the same names.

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

### Requirement: Comment tags

`validateTemplate()` SHALL accept a tag as a comment only when `#` directly follows `{{`. These are the tags that the Vento engine treats as comments.

#### Scenario: Comment
- **WHEN** a template contains `{{# note #}}`
- **THEN** `validateTemplate()` SHALL return no error

#### Scenario: Tag with a space before the hash sign
- **WHEN** a template contains `{{ # note }}`
- **THEN** `validateTemplate()` SHALL return an error for the tag
