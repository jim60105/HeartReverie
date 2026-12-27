# Frontend Tests

## Purpose

Test coverage for the reader frontend's Vue components, composables, pure parser/renderer functions, hook dispatcher, and markdown rendering pipeline using Vitest and @vue/test-utils.

## Requirements

### Requirement: Pure function tests for parsers

Unit tests SHALL cover all pure parser/renderer functions from the original frontend: `escapeHtml()`, `extractStatusBlocks()`, `parseStatus()`, `renderStatusPanel()`, `extractOptionsBlocks()`, `parseOptions()`, `extractVariableBlocks()`, `renderVariableBlock()`, `renderVentoError()`. All existing 113 test cases across 7 files SHALL be preserved and ported to the Vitest + `expect()` assertion style. Test files SHALL reside in colocated `__tests__/` directories within `reader-src/src/`.

#### Scenario: Status block extraction
- **WHEN** `extractStatusBlocks()` receives text containing a `<status>` XML block
- **THEN** it returns the extracted block content and the text with the block replaced by a placeholder

#### Scenario: Options parsing
- **WHEN** `parseOptions()` receives a raw options block string
- **THEN** it returns a structured array of option objects with text and metadata

#### Scenario: HTML escaping
- **WHEN** `escapeHtml()` receives a string with `<`, `>`, `&`, `"` characters
- **THEN** it returns the string with all special characters replaced by HTML entities

#### Scenario: All 113 existing test cases preserved
- **WHEN** the ported test suite is executed
- **THEN** all 113 original test cases SHALL be present and passing, covering the same input/output assertions as the original Deno-based tests

### Requirement: FrontendHookDispatcher tests

Unit tests SHALL cover the `FrontendHookDispatcher` class: registration, dispatch order, and priority sorting. The dispatcher class is preserved as-is for backward compatibility, so existing test logic SHALL be ported directly to Vitest assertions.

#### Scenario: Priority-ordered dispatch
- **WHEN** multiple handlers are registered for the same stage with different priorities
- **THEN** dispatch calls them in ascending priority order

#### Scenario: Context mutation
- **WHEN** a handler mutates the context object during dispatch
- **THEN** subsequent handlers receive the mutated context

### Requirement: Markdown rendering pipeline tests

Unit tests SHALL cover the `reinjectPlaceholders()` function. Test files SHALL reside in colocated `__tests__/` directories within `reader-src/src/`.

#### Scenario: Placeholder reinsertion
- **WHEN** `reinjectPlaceholders()` receives HTML with comment placeholders and a map of extracted blocks
- **THEN** it replaces each placeholder with the corresponding block content

### Requirement: Vue component tests

The test suite SHALL include component tests for Vue SFCs using `@vue/test-utils`. Component tests SHALL verify rendering output, prop handling, event emission, and composable integration for key components. Component tests SHALL mount components with `mount()` or `shallowMount()` and assert on the rendered DOM and emitted events.

#### Scenario: Component renders with props
- **WHEN** a Vue component (e.g., `StatusBar.vue`) is mounted with test props via `@vue/test-utils`
- **THEN** the rendered HTML SHALL reflect the prop values correctly

#### Scenario: Component emits events
- **WHEN** a user interaction is simulated on a Vue component (e.g., clicking a close button)
- **THEN** the component SHALL emit the expected event (e.g., `close`) verifiable via `wrapper.emitted()`

#### Scenario: Composable logic tested in isolation
- **WHEN** a composable (e.g., `useBackground()`) is tested directly
- **THEN** it SHALL be testable by calling the composable function and asserting on its returned reactive refs and methods

### Requirement: Frontend test expansion SHALL target uncovered reader flows
Frontend test work for this change SHALL add or extend tests in `reader-src/src/**/__tests__/` to cover under-tested component, composable, and parser flows that contribute to line-coverage gaps.

#### Scenario: New frontend test file added for uncovered flow
- **WHEN** a reader component/composable behavior required by existing OpenSpec capabilities has no direct tests
- **THEN** a new `.test.ts` file SHALL be added in the relevant `__tests__/` directory

#### Scenario: Existing frontend test covers branch behavior
- **WHEN** a frontend function has untested branch logic (e.g., fallback, validation, empty-state handling)
- **THEN** tests SHALL add branch-specific assertions that verify the expected output or emitted state

### Requirement: Frontend coverage tests SHALL be spec-scenario driven
New frontend test cases SHALL be designed from OpenSpec scenario expectations for UI behavior, data handling, and integration boundaries.

#### Scenario: Frontend test traces to OpenSpec scenario
- **WHEN** a frontend test is added for coverage improvement
- **THEN** its setup and assertions SHALL correspond to a relevant OpenSpec `WHEN/THEN` scenario

### Requirement: Vitest is the frontend test runner

The frontend test suite SHALL use Vitest as the test runner and `@vue/test-utils` for Vue component testing, replacing the previous `Deno.test` + `@std/assert` framework. Tests SHALL be invoked via `bun run test:frontend`, which runs `vitest run`, and SHALL assert through Vitest's `expect()` API rather than `@std/assert`. Test files SHALL use the `.test.ts` extension and reside in colocated `__tests__/` directories within `reader-src/src/`.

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
