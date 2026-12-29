## MODIFIED Requirements

### Requirement: Vue component tests

The test suite SHALL include component tests for Vue SFCs using `@vue/test-utils`. Component tests SHALL verify rendering output, prop handling, event emission, and composable integration for key components. Component tests SHALL mount components with `mount()` and assert on the rendered DOM and emitted events.

#### Scenario: Component renders with props
- **WHEN** a Vue component (e.g., `VentoErrorCard.vue`) is mounted with test props via `@vue/test-utils`
- **THEN** the rendered HTML SHALL reflect the prop values correctly

#### Scenario: Component emits events
- **WHEN** a user interaction is simulated on a Vue component (e.g., submitting `ChatInput.vue`)
- **THEN** the component SHALL emit the expected event (e.g., `send`) verifiable via `wrapper.emitted()`

#### Scenario: Composable logic tested in isolation
- **WHEN** a composable (e.g., `useSidebarDrawer()`) is tested directly
- **THEN** it SHALL be testable by calling the composable function and asserting on its returned reactive refs and methods
