# Vue Frontend Tests

## Purpose

Test suite for the Vue 3 + TypeScript frontend, written with Vitest and `@vue/test-utils`. It covers component rendering, composable logic, parser utilities, and hook dispatcher behavior, and keeps requests that a test does not mock from leaving the machine.

## Requirements

### Requirement: Test file structure mirroring source hierarchy

Test files SHALL mirror the component and composable source hierarchy. Component tests SHALL reside in `reader-src/src/components/__tests__/`, composable tests in `reader-src/src/composables/__tests__/`, and tests of utilities in the `__tests__/` directory beside their source files. Vitest SHALL only collect `*.test.ts` files below a `__tests__/` directory.

#### Scenario: Component test file exists for each component
- **WHEN** a Vue component exists at `reader-src/src/components/ChatInput.vue`
- **THEN** a corresponding test file SHALL exist (e.g., `__tests__/ChatInput.test.ts`)

#### Scenario: Composable test file exists for each composable
- **WHEN** a composable exists at `reader-src/src/composables/useAuth.ts`
- **THEN** a corresponding test file SHALL exist (e.g., `__tests__/useAuth.test.ts`)

#### Scenario: Utility test file exists for parser modules
- **WHEN** a utility module exists at `reader-src/src/lib/string-utils.ts`
- **THEN** a corresponding test file SHALL exist covering its exported functions (e.g., `__tests__/string-utils.test.ts`)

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

### Requirement: Unmocked requests stay local and fail the test file

The frontend test environment SHALL answer every HTTP request that a test makes through `fetch` and that no test double handles, without opening a connection. When such a request is made before the last test hook of its file has run, the file SHALL fail with an error that names the method and the URL.

#### Scenario: Test sends an unmocked request
- **WHEN** a test calls `fetch` with a `POST` to `/api/unmocked` and no test double handles it
- **THEN** the call resolves with a non-2xx response from the test environment
- **AND** the check after the test throws an error that contains `POST` and the URL

#### Scenario: Reported request does not fail later tests
- **WHEN** the check has reported a request and no further request was made
- **THEN** the next check passes

#### Scenario: Stylesheet link is inserted
- **WHEN** a test inserts a `<link rel="stylesheet">` element into the document
- **THEN** no request is made and the test does not fail because of the link

### Requirement: Text utilities have plain function tests

`escapeHtml()` and `reinjectPlaceholders()` SHALL have dedicated unit tests that call them as plain functions and mount no Vue component, using Vitest `describe`/`it`/`expect`. Functions that extract or render a plugin's tags are tested in the repository of that plugin.

#### Scenario: HTML escaping
- **WHEN** `escapeHtml()` receives a string with `<`, `>`, `&`, `"` characters
- **THEN** it SHALL return the string with all special characters replaced by HTML entities

#### Scenario: Placeholder reinsertion
- **WHEN** `reinjectPlaceholders()` receives HTML with comment placeholders and a map of extracted blocks
- **THEN** it SHALL replace each placeholder with the corresponding block content

### Requirement: Component tests with mount

Vue component tests SHALL mount components with `mount()` from `@vue/test-utils` in the test DOM environment, verifying rendering from props, emitted events with correct payloads, conditional rendering (`v-if`/`v-show`), and slot content where applicable. A test that does not need a child component MAY replace it with a stub.

#### Scenario: Component renders correctly with props
- **WHEN** `VentoErrorCard` is mounted with the props `message` and `suggestion`
- **THEN** the rendered HTML SHALL contain both texts

#### Scenario: Component emits events on interaction
- **WHEN** `ChatInput` is mounted and the user triggers a submit action
- **THEN** the component SHALL emit a `send` event with the message string as payload, verifiable via `wrapper.emitted('send')`

#### Scenario: Conditional rendering based on props
- **WHEN** `VentoErrorCard` is mounted without the prop `suggestion`
- **THEN** no element for a suggestion SHALL be present in the rendered DOM

### Requirement: Tests of composables

Composable functions SHALL be tested by calling them, inside a mounted wrapper component when they use lifecycle hooks. Composable tests SHALL verify: (1) initial reactive state values, (2) state changes after calling composable methods, (3) computed values updating when dependencies change, (4) side effects triggered by `watch`/`watchEffect`.

#### Scenario: useAuth initial state
- **WHEN** `useAuth()` is invoked in a test context
- **THEN** `isAuthenticated` SHALL be `false` and `passphrase` SHALL be an empty string

#### Scenario: useAuth verify updates state
- **WHEN** `useAuth().verify()` is called with a valid passphrase and the API returns success
- **THEN** `isAuthenticated` SHALL become `true`

#### Scenario: useChapterNav computed values update
- **WHEN** `useChapterNav()` is invoked and `chapters` is populated with 5 items, then `currentIndex` is set to 0
- **THEN** `isFirst` SHALL be `true`, `isLastChapter` SHALL be `false`, and `totalChapters` SHALL be `5`

#### Scenario: useStorySelector cascading state
- **WHEN** `useStorySelector().selectedSeries` is set to a new value
- **THEN** `storyList` SHALL reactively update (via watch) by fetching stories for the selected series, and `selectedStory` SHALL reset

### Requirement: Test doubles for browser APIs

Tests that need a browser API or a network answer SHALL use Vitest mocking utilities (`vi.fn()`, `vi.mock()`, `vi.stubGlobal()`) to provide test doubles. `fetch` SHALL always be a double that returns controlled responses. `localStorage` MAY be the implementation of happy-dom.

#### Scenario: Fetch mock for API calls
- **WHEN** a composable test calls a function that invokes `fetch('/api/auth/verify', ...)`
- **THEN** `fetch` SHALL be mocked with `vi.fn()` returning a controlled response, and the test SHALL verify the request URL, method, and headers

#### Scenario: Browser API that the test DOM lacks
- **WHEN** a test covers code that uses a browser API without an implementation in happy-dom
- **THEN** the test SHALL provide a double for it and SHALL restore the original afterwards
