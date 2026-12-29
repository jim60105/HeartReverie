# Backend tests

## MODIFIED Requirements

### Requirement: Utility function tests
Unit tests SHALL cover all pure utility functions: `isValidParam()`, `safePath()`, `validateTemplate()`, `levenshtein()`, `stripPromptTags()`, `escapeRegex()`, `isValidPluginName()`, `isPathContained()`. Test files SHALL reside in `tests/writer/lib/` with relative imports back to `writer/lib/`.

#### Scenario: Path traversal rejection
- **WHEN** `isValidParam()` receives a string containing `..` or null bytes
- **THEN** it returns `false`

#### Scenario: Template validation accepts safe expressions
- **WHEN** `validateTemplate()` receives a template with only simple variables, for-of loops, if/else, and allowed pipe filters
- **THEN** it returns no errors

#### Scenario: Template validation rejects unsafe expressions
- **WHEN** `validateTemplate()` receives a template with function calls, property access, `process.env`, a pipe filter that is not allowed, or a name that cannot be a variable
- **THEN** it returns an error describing the rejected expression
