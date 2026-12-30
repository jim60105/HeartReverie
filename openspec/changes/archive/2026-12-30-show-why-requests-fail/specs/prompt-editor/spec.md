# Spec delta: prompt-editor

## ADDED Requirements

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
