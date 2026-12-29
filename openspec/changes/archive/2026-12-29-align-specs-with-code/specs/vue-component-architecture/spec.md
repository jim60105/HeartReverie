# vue-component-architecture

## MODIFIED Requirements

### Requirement: Reactive state management

All mutable UI state SHALL use Vue reactivity primitives: `ref()` or `shallowRef()` for scalar values, `ref()` or `reactive()` for objects and arrays, `computed()` for derived values, and `watch()`/`watchEffect()` for side effects. State that a template renders SHALL NOT be a plain module-scoped variable unless a `ref` announces its changes. No component SHALL directly mutate state owned by another component; parent-child communication SHALL use props (down) and emits (up).

#### Scenario: Scalar state uses ref
- **WHEN** a composable or component declares a single-value reactive state (e.g., current chapter index, loading flag)
- **THEN** it SHALL use `ref()` or `shallowRef()` and access the value via `.value` in script and directly in templates

#### Scenario: Derived state uses computed
- **WHEN** state is derived from other reactive values (e.g., `isFirst` from `currentIndex`)
- **THEN** it SHALL be declared with `computed()` and SHALL automatically update when dependencies change

#### Scenario: Module-level reactive singletons are the approved shared state pattern
- **WHEN** a composable needs to share state across multiple components (e.g., `useAuth`, `usePlugins`, `useChapterNav`)
- **THEN** it SHALL declare module-scoped `ref()`, `shallowRef()` or `reactive()` instances outside the composable function body, and the composable function SHALL return references to these module-level reactive objects — this is the approved singleton pattern replacing vanilla JS module-scoped `let` variables

#### Scenario: No non-reactive module-scoped mutable state
- **WHEN** a composable keeps state at module scope that a template renders, directly or through `computed()`
- **THEN** this state SHALL use `ref()`, `reactive()` or `shallowRef()`, or a `ref` that the rendering reads SHALL announce its changes, as `pluginsReady` does for the compiled strip patterns
- **AND** plain variables MAY hold what no template renders, such as timers, sequence numbers, sockets and caches

#### Scenario: Parent-child communication via props and emits
- **WHEN** a child component needs data from its parent
- **THEN** the parent SHALL pass it via props; when the child needs to notify the parent, it SHALL use `emit()` — not direct state mutation or global events
