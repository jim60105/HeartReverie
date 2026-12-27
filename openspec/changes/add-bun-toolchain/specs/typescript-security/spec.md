# Spec Delta

## MODIFIED Requirements

### Requirement: No any escape hatches

The `any` type SHALL NOT be used in production code under `writer/`. The `unknown` type SHALL be used for values of unknown type, with type narrowing via type guards before use. Type assertions to `any` (e.g., `value as any`) SHALL NOT appear in production code.

#### Scenario: Production code has no any type
- **WHEN** `bun run typecheck` is run with `noImplicitAny: true`
- **THEN** no implicit or explicit `any` types SHALL exist in production files under `writer/`

#### Scenario: Unknown values require narrowing
- **WHEN** a value typed as `unknown` is used
- **THEN** a type guard or `instanceof` check SHALL precede any property access or method call on that value
