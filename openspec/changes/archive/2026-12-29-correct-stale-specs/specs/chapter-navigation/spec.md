## MODIFIED Requirements

### Requirement: Chat input visibility based on current chapter

The `useChapterNav()` composable SHALL expose a reactive computed property `isLastChapter` and the ref `chapters`, which is empty when the story has no chapters. Parent Vue components SHALL use these reactive properties to conditionally show or hide the chat input component via `v-if` or `v-show` directives. The former callback-based `onChapterChange` pattern SHALL be replaced by reactive computed properties.

#### Scenario: Chat input visible on last chapter
- **WHEN** the composable's `isLastChapter` computed property is `true` in backend mode
- **THEN** the chat input component SHALL be visible via a Vue directive bound to `isLastChapter`

#### Scenario: Chat input hidden on previous chapters
- **WHEN** the composable's `isLastChapter` computed property is `false`
- **THEN** the chat input component SHALL be hidden via a Vue directive

#### Scenario: Chat input visible when no chapters exist
- **WHEN** a story is loaded in backend mode but the composable's `chapters` ref is empty
- **THEN** the chat input component SHALL remain visible so the user can send the first message

#### Scenario: Chat input visibility updates on navigation
- **WHEN** the user navigates from a previous chapter to the last chapter using the Next button
- **THEN** the composable's `isLastChapter` computed property SHALL reactively become `true`, and the chat input component SHALL become visible

### Requirement: Initial deep-link backend load ownership

This capability SHALL NOT relocate ownership of the initial deep-link backend load away from `App.vue#handleUnlocked`. The existing path — `Promise.all([initPlugins(), applyOnMount()])` then `loadFromBackend(...)` — combined with the `pluginsSettled` gate in `ContentArea.vue` is sufficient to guarantee chapter rendering does not run before plugins settle. Relocating this ownership to a route watcher remains out of scope.

#### Scenario: Deep-link load stays in App.vue
- **WHEN** the user unlocks the app on a deep link to a story chapter
- **THEN** `App.vue#handleUnlocked` SHALL await `Promise.all([initPlugins(), applyOnMount()])` before calling `loadFromBackend(...)`, and `ContentArea.vue`'s `pluginsSettled` gate SHALL hold rendering until plugins settle
