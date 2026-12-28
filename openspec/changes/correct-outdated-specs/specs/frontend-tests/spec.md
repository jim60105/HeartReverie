# Spec Delta

## MODIFIED Requirements

### Requirement: Vue component tests

The test suite SHALL include component tests for Vue SFCs using `@vue/test-utils`. Component tests SHALL verify rendering output, prop handling, event emission, and composable integration for key components. Component tests SHALL mount components with `mount()` or `shallowMount()` and assert on the rendered DOM and emitted events.

#### Scenario: Component renders with props
- **WHEN** a Vue component (e.g., `VentoErrorCard.vue`) is mounted with test props via `@vue/test-utils`
- **THEN** the rendered HTML SHALL reflect the prop values correctly

#### Scenario: Component emits events
- **WHEN** a user interaction is simulated on a Vue component (e.g., submitting `ChatInput.vue`)
- **THEN** the component SHALL emit the expected event (e.g., `send`) verifiable via `wrapper.emitted()`

#### Scenario: Composable logic tested in isolation
- **WHEN** a composable (e.g., `useSidebarDrawer()`) is tested directly
- **THEN** it SHALL be testable by calling the composable function and asserting on its returned reactive refs and methods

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
