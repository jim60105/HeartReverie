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
