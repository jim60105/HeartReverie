# Spec Delta

## ADDED Requirements

### Requirement: Lint positions come from the template offset

Template lint diagnostics SHALL derive line and column from the offset reported for the template source, and SHALL ignore JavaScript source locations attached to the error object.

#### Scenario: Error object carries an engine source location
- **WHEN** compilation fails with an error that has a template offset and unrelated `line` and `column` properties
- **THEN** the diagnostic position is computed from the template offset

#### Scenario: Nested message in a message body is reported
- **WHEN** a `prompt-message-body` source containing a nested message tag is linted
- **THEN** the response contains a `vento.message-nested` diagnostic whose line is within the submitted source
