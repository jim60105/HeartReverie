# Template editor

## MODIFIED Requirements

### Requirement: Vento helper drift CI check

The repository SHALL ship `scripts/check-vento-helpers.ts` which compares the `VENTO_HELPERS` const exported from `reader-src/src/lib/template.ts` against the actual filter set registered on `ventoEnv`, and the `TEMPLATE_FILTERS` const of the same file against the one in `writer/lib/vento-helpers.ts`. It SHALL exit non-zero when the names of either pair differ.

#### Scenario: Matching sets pass

- **GIVEN** `VENTO_HELPERS` lists exactly the filters registered on `ventoEnv`, and both `TEMPLATE_FILTERS` list the same names
- **WHEN** CI runs `bun run check:vento-helpers`
- **THEN** the script exits with status `0`

#### Scenario: Missing helper fails CI

- **GIVEN** `ventoEnv` registers a new filter `foo` not in `VENTO_HELPERS`
- **WHEN** CI runs the check script
- **THEN** the script exits non-zero
- **AND** the output names the missing helper

#### Scenario: Different lists of allowed filters fail CI

- **GIVEN** `TEMPLATE_FILTERS` of the reader lacks a name that the backend allows
- **WHEN** CI runs the check script
- **THEN** the script exits non-zero and prints both lists

### Requirement: Template lint endpoint

The system SHALL provide `POST /api/templates/lint` accepting either a path-form body `{ templatePath, source, series?, story? }`, where `parseTemplatePath()` parses `templatePath` and the lint kind follows its prefix, or a source-form body `{ kind, source, series?, story?, scope?, role?, pluginName? }` for in-memory content. Both shapes SHALL return identical `diagnostics: Diagnostic[]` of `{ ruleId, severity, line, column, message }`.

#### Scenario: Returns parse error for malformed template

- **WHEN** the caller posts `{ source: "{{ if user_input }}text", templatePath: "system.md" }`, which passes the check but lacks the closing tag
- **THEN** `diagnostics[]` contains a diagnostic with `ruleId === "vento.parse-error"` and `severity === "error"`
- **AND** the diagnostic includes line/column information

#### Scenario: Returns unsafe-expression error for forbidden tokens

- **WHEN** the caller posts a source containing `{{ set x = ... }}`, `{{ include "./x.md" }}`, or `{{> jsExpression }}`
- **THEN** `diagnostics[]` contains a `vento.unsafe-expression` error
- **AND** the diagnostic message includes a remediation hint pointing to named variables / plugin promptFragments / `getDynamicVariables()`

#### Scenario: Refused filter, name or role explains itself

- **WHEN** the source contains `{{ user_input |> upper }}`, `{{ process }}`, `{{ message "robot" }}` or `{{ message a.role }}`
- **THEN** the message of the `vento.unsafe-expression` error SHALL state what is not allowed
- **AND** it SHALL NOT include the remediation hint

#### Scenario: Returns message-nested error for nested message blocks

- **WHEN** the caller posts a source that passes the check and contains nested `{{ message }}` blocks
- **THEN** `diagnostics[]` contains a `vento.message-nested` error captured at parse time

#### Scenario: Returns unknown-variable warning

- **WHEN** the source passes the check and references a variable not in the catalog
- **THEN** `diagnostics[]` contains a `vento.unknown-variable` warning (not error)
- **AND** the warning does NOT block save in the UI

#### Scenario: Returns long-template error

- **WHEN** the source exceeds 500,000 characters
- **THEN** `diagnostics[]` contains a single `vento.long-template` error and no parse is attempted

#### Scenario: Source-form lint needs no template path

- **WHEN** the caller posts `{ kind: "system", source: "{{ user_input }}" }` without `templatePath`
- **THEN** the route SHALL NOT call `parseTemplatePath` and SHALL lint `source` against the source-form catalog

#### Scenario: prompt-message-body lint synthesizes the message wrapper

- **WHEN** the caller posts `{ kind: "prompt-message-body", role: "system", source }`
- **THEN** the backend SHALL synthesize one buffer equal to `{{ message "<role>" }}\n${source}\n{{ /message }}`, and SHALL pass this same buffer to the check and, when it passes, to `ventoEnv.compile()`
- **AND** diagnostics originating inside that wrapper SHALL be dropped, with the remaining offsets translated back to the original `source`

### Requirement: Lint compiles without executing templates

The lint pipeline SHALL compile only a source that passes `validateTemplate()`, via `ventoEnv.compile()`, and SHALL NOT render it with `runString()`. For a refused source it SHALL return a `vento.unsafe-expression` error for every refused tag and no other diagnostic.

#### Scenario: Linting never runs the template

- **WHEN** a template that passes the check is linted through `POST /api/templates/lint`
- **THEN** the pipeline SHALL compile it with `ventoEnv.compile()`
- **AND** SHALL NOT invoke `runString()` on it

#### Scenario: Refused source is not compiled

- **WHEN** a source contains two refused tags, nested `{{ message }}` blocks and an unknown variable
- **THEN** the pipeline SHALL NOT call `ventoEnv.compile()`
- **AND** `diagnostics[]` SHALL contain exactly one `vento.unsafe-expression` error for each refused tag, with its position
