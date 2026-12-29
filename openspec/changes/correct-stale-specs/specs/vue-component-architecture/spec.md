## REMOVED Requirements

### Requirement: Composables for shared state

**Reason**: It named members that do not exist, such as `hookDispatcher`, `loadSeries()` and `templateContent`.

**Migration**: None. "Composables hold shared state" takes its place.

## MODIFIED Requirements

### Requirement: Component hierarchy

The Vue application SHALL follow a single root hierarchy: `App.vue` → `PassphraseGate` → router-view, rendering `MainLayout`, `SettingsLayout` or `ToolsLayout`. `App.vue` SHALL be the mount point registered via `createApp()`, and `PassphraseGate` SHALL gate all content behind authentication. `MainLayout` SHALL arrange `AppHeader`, `ContentArea`, `UsagePanel`, `PluginActionBar` and `ChatInput`; `StorySelector` SHALL be part of `AppHeader`, and `Sidebar` and `ChapterContent` part of `ContentArea`.

#### Scenario: App mounts root component
- **WHEN** the application entry point (`main.ts`) is executed
- **THEN** `createApp(App)` SHALL mount `App.vue` to the `#app` element in `index.html`

#### Scenario: PassphraseGate blocks unauthenticated access
- **WHEN** the user has not authenticated
- **THEN** `PassphraseGate` SHALL render the passphrase overlay and SHALL NOT render `MainLayout`, `SettingsLayout`, `ToolsLayout`, or any child components

#### Scenario: MainLayout renders after authentication on reader routes
- **WHEN** the user successfully authenticates and is on a reader route (`/`, `/:series/:story`, or `/:series/:story/chapter/:chapter`)
- **THEN** `MainLayout` SHALL render and display `AppHeader`, `ContentArea`, `Sidebar`, `ChatInput`, and other child components according to current application state

### Requirement: AppHeader settings navigation and chapter navigation markup

`AppHeader` in `MainLayout` SHALL replace the previous `⚙️ Prompt` button with a gear icon navigating to the route `settings-prompt-editor`, the first settings page, and SHALL NOT contain `showEditor`, `showPreview` state, or `<Teleport>` directives for editor/preview overlays. It SHALL wrap the 5 chapter navigation controls (first/prev/progress/next/last) in a `<nav data-chapter-list>` element marking the navigation area, not a full chapter list.

#### Scenario: AppHeader uses gear icon for settings navigation
- **WHEN** the `AppHeader` component is rendered within `MainLayout`
- **THEN** it SHALL display a gear icon button that calls `router.push({ name: "settings-prompt-editor" })` when clicked, replacing the previous `⚙️ Prompt` button and removing any `showEditor`/`showPreview` state or `<Teleport>` overlay logic

#### Scenario: AppHeader exposes chapter navigation via data attributes
- **WHEN** a story with chapters is loaded and `AppHeader` renders the chapter navigation controls
- **THEN** the navigation controls SHALL be wrapped in a `<nav data-chapter-list>` element
- **AND** each of the 5 navigation elements (first, previous, progress, next, last) SHALL carry a `data-chapter-number` attribute with the appropriate 1-based chapter number
- **AND** those attributes SHALL be annotated on the 5 elements for plugin discoverability, as documented by the `chapter-list-data-attrs` capability

#### Scenario: Deep-link loading ownership is not relocated
- **WHEN** the plugin readiness gate is introduced for chapter rendering
- **THEN** this change SHALL NOT relocate ownership of deep-link backend chapter loading from `App.vue#handleUnlocked`, which continues to await `Promise.all([initPlugins(), applyOnMount()])` before any `loadFromBackend()` call
- **AND** a future change MAY relocate that ownership to the route watcher; doing so is explicitly out of scope here

### Requirement: Deep-link chapter loading ownership

`App.vue#handleUnlocked` SHALL continue to await `Promise.all([initPlugins(), applyOnMount()])` before any `loadFromBackend()` call; ownership of deep-link backend chapter loading SHALL NOT be relocated by this capability, and moving it to the route watcher is out of scope.

#### Scenario: Deep-link loading order preserved

- **WHEN** a deep link is opened and `PassphraseGate` unlocks
- **THEN** `handleUnlocked` SHALL await `Promise.all([initPlugins(), applyOnMount()])` before calling `loadFromBackend()`
- **AND** the route watcher SHALL NOT take over that loading responsibility

### Requirement: Reactive state management

All mutable UI state SHALL use Vue reactivity primitives: `ref()` for scalar values, `reactive()` for objects, `computed()` for derived values, and `watch()`/`watchEffect()` for side effects. Module-scoped mutable variables (`let state = { ... }`) from the vanilla JS codebase SHALL be replaced entirely by composable-managed reactive state. No component SHALL directly mutate state owned by another component; parent-child communication SHALL use props (down) and emits (up).

#### Scenario: Scalar state uses ref
- **WHEN** a composable or component declares a single-value reactive state (e.g., current chapter index, loading flag)
- **THEN** it SHALL use `ref()` and access the value via `.value` in script and directly in templates

#### Scenario: Derived state uses computed
- **WHEN** state is derived from other reactive values (e.g., `isFirst` from `currentIndex`)
- **THEN** it SHALL be declared with `computed()` and SHALL automatically update when dependencies change

#### Scenario: Module-level reactive singletons are the approved shared state pattern
- **WHEN** a composable needs to share state across multiple components (e.g., `useAuth`, `usePlugins`, `useChapterNav`)
- **THEN** it SHALL declare module-scoped `ref()` or `reactive()` instances outside the composable function body, and the composable function SHALL return references to these module-level reactive objects — this is the approved singleton pattern replacing vanilla JS module-scoped `let` variables

#### Scenario: No non-reactive module-scoped mutable state
- **WHEN** the codebase is searched for module-level `let` assignments for UI state
- **THEN** no composable or component file SHALL contain non-reactive mutable state (plain `let` variables, mutable objects/arrays) at module scope from the vanilla JS codebase — all module-scoped mutable state SHALL use Vue reactivity primitives (`ref()`, `reactive()`, `shallowRef()`)

#### Scenario: Parent-child communication via props and emits
- **WHEN** a child component needs data from its parent
- **THEN** the parent SHALL pass it via props; when the child needs to notify the parent, it SHALL use `emit()` — not direct state mutation or global events

### Requirement: TypeScript strict mode with interface definitions

All frontend TypeScript code SHALL compile under `strict: true` with `noImplicitAny`, `strictNullChecks`, and `noUncheckedIndexedAccess` enabled. Component props SHALL use `defineProps<T>()` and emits `defineEmits<T>()` with explicit TypeScript interfaces, and the composables that the requirement "Composables hold shared state" names SHALL have explicit return interfaces. The shared types module (`reader-src/src/types/index.ts`) SHALL NOT contain plugin-specific interfaces; these belong within their respective plugins.

#### Scenario: Props defined with TypeScript interface
- **WHEN** a component accepts props (e.g., `ChatInput` receiving the number of chapters)
- **THEN** it SHALL use `defineProps<ChatInputProps>()` where `ChatInputProps` is an explicitly defined interface

#### Scenario: Emits defined with TypeScript interface
- **WHEN** a component emits events (e.g., `ChatInput` emitting a message submission)
- **THEN** it SHALL use `defineEmits<…>()` with typed event payloads, such as `send: [message: string]`

#### Scenario: No plugin-specific types in shared types module
- **WHEN** inspecting `reader-src/src/types/index.ts`
- **THEN** no plugin-specific interfaces (such as `StatusBarProps`, `OptionItem`, `VariableDisplayProps`) SHALL be defined — only core application types
- **AND** the excluded plugin-specific interfaces SHALL also include `CloseUpEntry`, `OptionsPanelProps`, and `OptionsPanelEmits`

#### Scenario: Strict compilation passes
- **WHEN** `bun run build:reader` is executed
- **THEN** the Vite/Vue TypeScript compilation SHALL succeed with zero type errors under strict mode

## ADDED Requirements

### Requirement: Composables hold shared state

Shared reactive state SHALL live in composables named `use*()`, among them `useAuth()`, `useChapterNav()` (chapter index, content, navigation, polling, `renderEpoch`, `remountToken`, `notifyRenderInvalidated()`, `forceTokenRemount()`, `refreshAfterEdit(targetChapter)`), `usePlugins()` (loading, `pluginsReady`, `pluginsSettled`), `useStorySelector()`, and `usePromptEditor()`. Composable files SHALL reside in `reader-src/src/composables/`, and the return types of the composables below SHALL be interfaces in `reader-src/src/types/index.ts`.

#### Scenario: useAuth composable provides reactive auth state
- **WHEN** a component calls `useAuth()`
- **THEN** it SHALL receive a reactive `isAuthenticated` ref, a `passphrase` ref, and a `verify(passphrase?: string): Promise<boolean>` method that calls `GET /api/auth/verify` with the argument or, without one, with the stored passphrase

#### Scenario: useChapterNav composable manages navigation
- **WHEN** a component calls `useChapterNav()`
- **THEN** it SHALL receive reactive refs for `currentIndex`, `chapters`, `totalChapters`, `isLastChapter`, `currentContent` (a `shallowRef`), `renderEpoch`, and `remountToken`, plus functions `next()`, `previous()`, `loadFromBackend()`, `refreshAfterEdit(targetChapter)`, `notifyRenderInvalidated()`, and `forceTokenRemount()`

#### Scenario: usePlugins composable manages the plugins
- **WHEN** a component calls `usePlugins()`
- **THEN** it SHALL receive a reactive `plugins` ref listing loaded plugins, an `initPlugins()` function, and reactive `pluginsReady: Ref<boolean>` and `pluginsSettled: Ref<boolean>` flags
- **AND** the `FrontendHookDispatcher` SHALL be the singleton `frontendHooks` of `reader-src/src/lib/plugin-hooks.ts`

#### Scenario: useStorySelector composable provides cascading state
- **WHEN** a component calls `useStorySelector()`
- **THEN** it SHALL receive reactive refs for `seriesList`, `selectedSeries`, `storyList`, `selectedStory`, and functions `fetchSeries()`, `fetchStories(series)`, `createStory(series, name)`, `navigateToStory(series, story)`
- **AND** it SHALL encapsulate the `series/story` reactive selection state for the whole application

#### Scenario: usePromptEditor composable manages the template
- **WHEN** a component calls `usePromptEditor()`
- **THEN** it SHALL receive the reactive message cards and the raw source of the template, and functions `loadTemplate()`, `save()`, `resetTemplate()`
- **AND** the template SHALL be stored on the server through `/api/template`, not in localStorage
