## REMOVED Requirements

### Requirement: Component tests with mount and shallowMount

**Reason**: No test uses `shallowMount()`.

**Migration**: None. "Component tests with mount" takes its place.

### Requirement: Composable tests

**Reason**: It named members that do not exist, such as `authenticate()`, `isFirstChapter` and `templateContent`.

**Migration**: None. "Tests of composables" takes its place.

### Requirement: Mock patterns for browser APIs

**Reason**: It named jsdom and code that no longer exists, such as copying to the clipboard.

**Migration**: None. "Test doubles for browser APIs" takes its place.

## ADDED Requirements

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

Tests that need a browser API or a network answer SHALL use Vitest mocking utilities (`vi.fn()`, `vi.mock()`, `vi.stubGlobal()`) to provide test doubles. `fetch` SHALL always be a double that returns controlled `Response` objects. `localStorage` MAY be the implementation of happy-dom.

#### Scenario: Fetch mock for API calls
- **WHEN** a composable test calls a function that invokes `fetch('/api/auth/verify', ...)`
- **THEN** `fetch` SHALL be mocked with `vi.fn()` returning a controlled `Response` object, and the test SHALL verify the request URL, method, and headers


#### Scenario: Browser API that the test DOM lacks
- **WHEN** a test covers code that uses a browser API without an implementation in happy-dom
- **THEN** the test SHALL provide a double for it and SHALL restore the original afterwards
