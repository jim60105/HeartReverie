# Spec Delta

## MODIFIED Requirements

### Requirement: Vitest is the frontend test runner

The frontend test suite SHALL use Vitest as the test runner and `@vue/test-utils` for Vue component testing. Tests SHALL be invoked via `bun run test:frontend`, which runs `vitest run`, and SHALL assert through Vitest's `expect()` API rather than `@std/assert`. Test files SHALL use the `.test.ts` extension and reside in colocated `__tests__/` directories within `reader-src/src/`.

#### Scenario: Tests run via package script
- **WHEN** a developer runs `bun run test:frontend`
- **THEN** Vitest SHALL execute all frontend test files and report pass/fail results

#### Scenario: Vitest assertion patterns
- **WHEN** a test asserts equality of two values
- **THEN** it SHALL use `expect(actual).toBe(expected)` or `expect(actual).toEqual(expected)` instead of `assertEquals(actual, expected)`
- **AND** concrete equality assertions SHALL read `expect(result).toBe(expected)` and `expect(result).toEqual(expected)`

#### Scenario: Test file extension
- **WHEN** frontend test files are inspected
- **THEN** they SHALL use `.test.ts` extension and contain TypeScript with type annotations

## REMOVED Requirements

### Requirement: Pure function tests for parsers
**Reason**: It requires 113 test cases ported from the Deno suite and names functions that moved to plugins. `escapeHtml()` is the only listed function left in this repository.
**Migration**: "Text utilities have plain function tests" in `vue-frontend-tests` covers `escapeHtml()`.
