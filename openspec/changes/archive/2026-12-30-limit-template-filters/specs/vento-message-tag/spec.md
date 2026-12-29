# Vento message tag

## MODIFIED Requirements

### Requirement: SSTI whitelist for user-supplied templates

The `validateTemplate()` SSTI whitelist SHALL accept the opener with a literal role, the opener with an identifier as the role, and the closer, as listed below. It SHALL NOT permit any other expression in the role slot: no pipes, no function calls, no property access, and no name that the requirement "Names in template tags" of `vento-prompt-template` refuses. Templates that use any other shape for `message` SHALL be rejected with an `Unsafe template expression` error.

#### Scenario: Whitelisted message tag expressions

- **WHEN** the whitelist is inspected
- **THEN** it SHALL accept `^message\s+"(system|user|assistant)"$` for a string-literal role opener, `^message\s+[a-zA-Z_]\w*$` for a bare identifier role opener whose name can be a variable, and `^/message$` for the closing tag

#### Scenario: Literal-role opening tag accepted
- **WHEN** a user-uploaded template contains `{{ message "user" }}…{{ /message }}`
- **THEN** `validateTemplate()` SHALL return an empty error array

#### Scenario: Identifier-role opening tag accepted
- **WHEN** a user-uploaded template contains `{{ message dynamic_role }}…{{ /message }}`
- **THEN** `validateTemplate()` SHALL return an empty error array

#### Scenario: Disallowed role expression rejected
- **WHEN** a user-uploaded template contains `{{ message foo() }}…{{ /message }}`, `{{ message obj.role }}…{{ /message }}` or `{{ message process }}…{{ /message }}`
- **THEN** `validateTemplate()` SHALL return a non-empty error array including an `Unsafe template expression` entry for the opening tag

### Requirement: Parse-time multi-message errors map to vento.message-* lint diagnostics

The lint pipeline SHALL translate parse-time `SourceError` instances tagged with `multi-message:nested` and `multi-message:invalid-role` into lint diagnostics with rule IDs `vento.message-nested` and `vento.message-invalid-role` respectively. The runtime-only error `multi-message:no-user-message` SHALL NOT be surfaced by the lint endpoint; it appears only when the preview endpoint actually renders the template.

#### Scenario: Nested message blocks become vento.message-nested

- **WHEN** the lint pipeline compiles a source that passes the check and contains nested `{{ message }}` blocks
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.message-nested"`

#### Scenario: Invalid role becomes vento.message-invalid-role

- **WHEN** the lint pipeline compiles a source containing `{{ message }}...{{ /message }}`, which passes the check but has no role
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.message-invalid-role"`

#### Scenario: Literal role outside the list is refused by the check

- **WHEN** the lint pipeline receives a source containing `{{ message "bogus" }}...{{ /message }}`
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.unsafe-expression"`, whose message names the role and the allowed roles

#### Scenario: Runtime-only errors do not appear at lint time

- **WHEN** the lint pipeline compiles a source that has no `{{ message "user" }}` block
- **THEN** the response `diagnostics[]` does NOT contain a `vento.no-user-message` diagnostic
- **AND** the diagnostic only appears on `POST /api/templates/preview` actual render
