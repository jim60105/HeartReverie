# Spec Delta

## ADDED Requirements

### Requirement: Text utilities have plain function tests

`escapeHtml()` and `reinjectPlaceholders()` SHALL have dedicated unit tests that call them as plain functions and mount no Vue component, using Vitest `describe`/`it`/`expect`. Functions that extract or render a plugin's tags are tested in the repository of that plugin.

#### Scenario: HTML escaping
- **WHEN** `escapeHtml()` receives a string with `<`, `>`, `&`, `"` characters
- **THEN** it SHALL return the string with all special characters replaced by HTML entities

#### Scenario: Placeholder reinsertion
- **WHEN** `reinjectPlaceholders()` receives HTML with comment placeholders and a map of extracted blocks
- **THEN** it SHALL replace each placeholder with the corresponding block content

## MODIFIED Requirements

### Requirement: Test file structure mirroring source hierarchy

Test files SHALL mirror the component and composable source hierarchy. Component tests SHALL reside in `reader-src/src/components/__tests__/` or colocated as `*.test.ts` files. Composable tests SHALL reside in `reader-src/src/composables/__tests__/` or colocated as `*.test.ts` files. Utility/parser tests SHALL reside alongside their source files or in a dedicated `__tests__/` directory. Each source module SHALL have a corresponding test file.

#### Scenario: Component test file exists for each component
- **WHEN** a Vue component exists at `reader-src/src/components/ChatInput.vue`
- **THEN** a corresponding test file SHALL exist (e.g., `__tests__/ChatInput.test.ts`)

#### Scenario: Composable test file exists for each composable
- **WHEN** a composable exists at `reader-src/src/composables/useAuth.ts`
- **THEN** a corresponding test file SHALL exist (e.g., `useAuth.test.ts` or `__tests__/useAuth.test.ts`)

#### Scenario: Utility test file exists for parser modules
- **WHEN** a utility module exists (e.g., `reader-src/src/lib/string-utils.ts`)
- **THEN** a corresponding test file SHALL exist covering its exported functions

### Requirement: Component tests with mount and shallowMount

Vue component tests SHALL use `@vue/test-utils` `mount()` or `shallowMount()` in the test DOM environment, verifying rendering from props, emitted events with correct payloads, conditional rendering (`v-if`/`v-show`), and slot content where applicable. `shallowMount()` SHALL be preferred for unit tests isolating children, while `mount()` SHALL serve integration tests verifying parent-child interaction.

#### Scenario: Component renders correctly with props
- **WHEN** `VentoErrorCard` is mounted with the props `message` and `suggestion`
- **THEN** the rendered HTML SHALL contain both texts

#### Scenario: Component emits events on interaction
- **WHEN** `ChatInput` is mounted and the user triggers a submit action
- **THEN** the component SHALL emit a `send` event with the message string as payload, verifiable via `wrapper.emitted('send')`

#### Scenario: Conditional rendering based on props
- **WHEN** `VentoErrorCard` is mounted without the prop `suggestion`
- **THEN** no element for a suggestion SHALL be present in the rendered DOM

#### Scenario: shallowMount isolates child components
- **WHEN** `MainLayout` is shallow-mounted
- **THEN** child components (`AppHeader`, `ContentArea`, `Sidebar`) SHALL be rendered as stubs, not their full implementations

### Requirement: Frontend tests run on Vitest

All frontend tests SHALL use Vitest as the runner and assertion library with `@vue/test-utils` for mounting components. `bun run test:frontend` SHALL run the Vitest version pinned in `bun.lock`, and `bun run test` SHALL include it. Configuration SHALL live in `reader-src/vite.config.ts` with `happy-dom` as the environment.

#### Scenario: Tests run via package script
- **WHEN** `bun run test:frontend` is executed
- **THEN** Vitest SHALL run all frontend test files, reporting results with pass/fail counts

#### Scenario: Vitest environment configured
- **WHEN** the Vitest configuration is loaded
- **THEN** it SHALL specify a DOM environment (`happy-dom`) for browser API simulation

#### Scenario: No Deno.test references remain
- **WHEN** the frontend test directory is searched for `Deno.test` or `@std/assert` imports
- **THEN** zero matches SHALL be found — all tests SHALL use Vitest `describe`/`it`/`expect` patterns

#### Scenario: No npx invocations in test command
- **WHEN** the `test:frontend` script in `package.json` is examined
- **THEN** it SHALL NOT contain `npx`

### Requirement: FrontendHookDispatcher tests preserved

The `FrontendHookDispatcher` class SHALL have dedicated tests covering: handler registration, priority-ordered dispatch, context mutation propagation across handlers, and error isolation (a failing handler SHALL NOT prevent subsequent handlers from executing).

#### Scenario: Priority-ordered dispatch
- **WHEN** multiple handlers are registered for the same stage with different priorities
- **THEN** dispatch SHALL call them in ascending priority order

#### Scenario: Context mutation propagation
- **WHEN** a handler mutates the context object during dispatch
- **THEN** subsequent handlers SHALL receive the mutated context

#### Scenario: Handler registration
- **WHEN** a handler is registered for a hook stage
- **THEN** it SHALL be included in the dispatch chain for that stage

#### Scenario: Error isolation between handlers
- **WHEN** a handler throws an error during dispatch
- **THEN** subsequent handlers for the same stage SHALL still be executed

## REMOVED Requirements

### Requirement: Test coverage matching or exceeding current baseline
**Reason**: It fixes a number of test cases from the migration to Vitest and requires tests for parsers that moved to plugins.
**Migration**: None. The coverage threshold in CI guards the extent of the tests.

### Requirement: Parser and utility pure function tests
**Reason**: It requires tests for parsers that moved to plugins.
**Migration**: "Text utilities have plain function tests" keeps the two functions that are still in this repository.
