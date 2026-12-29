# Vue Component Architecture

## Purpose

Vue 3 component hierarchy, Single File Component structure, composables for shared reactive state, Vite build integration, and migration of the vanilla JS frontend to a type-safe component-based architecture.

## Requirements

### Requirement: Component hierarchy

The Vue application SHALL follow a single root hierarchy: `App.vue` → `PassphraseGate` → router-view, rendering `MainLayout`, `SettingsLayout` or `ToolsLayout`. `PassphraseGate` SHALL gate all content behind authentication. `MainLayout` SHALL arrange `AppHeader`, `ContentArea`, `UsagePanel`, `PluginActionBar` and `ChatInput`; `StorySelector` SHALL be part of `AppHeader`, and `Sidebar` and `ChapterContent` part of `ContentArea`.

#### Scenario: App mounts root component
- **WHEN** the application entry point (`main.ts`) is executed
- **THEN** `createApp(App)` SHALL mount `App.vue` to the `#app` element in `index.html`

#### Scenario: PassphraseGate blocks unauthenticated access
- **WHEN** the user has not authenticated
- **THEN** `PassphraseGate` SHALL render the passphrase overlay and SHALL NOT render `MainLayout`, `SettingsLayout`, `ToolsLayout`, or any child components

#### Scenario: MainLayout renders after authentication on reader routes
- **WHEN** the user successfully authenticates and is on a reader route (`/`, `/:series/:story`, or `/:series/:story/chapter/:chapter`)
- **THEN** `MainLayout` SHALL render and display `AppHeader`, `ContentArea`, `Sidebar`, `ChatInput`, and other child components according to current application state

### Requirement: SettingsLayout branch and plugin-agnostic tree

`SettingsLayout` SHALL be a top-level routed component alongside `MainLayout`, not nested within it: it renders a sidebar with tab navigation and a `<router-view />` content area rendering `PromptEditorPage`, which wraps `PromptEditor` and inline `PromptPreview`. The hierarchy SHALL NOT include plugin-specific components such as `StatusBar`, `OptionsPanel`, or `VariableDisplay`, which plugins render as HTML strings in their `frontend.js` and inject via `v-html` in `html` tokens.

#### Scenario: SettingsLayout renders on settings routes
- **WHEN** the user navigates to `/settings/prompt-editor`
- **THEN** `SettingsLayout` SHALL render with a sidebar and content area, and the content area SHALL display `PromptEditorPage`
- **AND** the router-view SHALL select `SettingsLayout` or `MainLayout` from the current route

#### Scenario: No plugin-specific Vue components in reader-src
- **WHEN** listing Vue component files in `reader-src/src/components/`
- **THEN** no `StatusBar.vue`, `OptionsPanel.vue`, or `VariableDisplay.vue` SHALL exist — plugin rendering is done by plugin `frontend.js` modules producing HTML strings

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

### Requirement: ContentArea gates ChapterContent and relocation dependencies

`ContentArea` SHALL gate `<ChapterContent>` on a non-empty `currentContent` AND `pluginsSettled === true`, rendering a minimal loading placeholder while plugins settle, and SHALL relocate `.plugin-sidebar` elements into `<Sidebar>` via an explicit `watch` whose dependencies cover every render-invalidation signal (`currentContent`, `isLastChapter`, `pluginsReady`, `renderEpoch`).

#### Scenario: ContentArea defers ChapterContent until plugins are settled
- **WHEN** `currentContent` is non-empty but `pluginsSettled` is still `false`
- **THEN** `ContentArea` SHALL render the loading placeholder element and SHALL NOT mount `<ChapterContent>`

### Requirement: Deep-link chapter loading ownership

`App.vue#handleUnlocked` SHALL continue to await `Promise.all([initPlugins(), applyOnMount()])` before any `loadFromBackend()` call; ownership of deep-link backend chapter loading SHALL NOT be relocated by this capability, and moving it to the route watcher is out of scope.

#### Scenario: Deep-link loading order preserved

- **WHEN** a deep link is opened and `PassphraseGate` unlocks
- **THEN** `handleUnlocked` SHALL await `Promise.all([initPlugins(), applyOnMount()])` before calling `loadFromBackend()`
- **AND** the route watcher SHALL NOT take over that loading responsibility

### Requirement: Single File Component structure

All Vue components SHALL use the `<script setup lang="ts">` syntax with the Composition API. Each `.vue` file SHALL contain exactly three blocks: `<script setup lang="ts">`, `<template>`, and optionally `<style scoped>`. Components SHALL NOT use the Options API. Component files SHALL reside in `reader-src/src/components/`.

#### Scenario: Component uses script setup with TypeScript
- **WHEN** a developer opens any `.vue` component file
- **THEN** the file SHALL contain a `<script setup lang="ts">` block using Composition API patterns (`ref`, `computed`, `watch`, `onMounted`)

#### Scenario: No Options API usage
- **WHEN** the codebase is searched for Options API patterns (`data()`, `methods:`, `computed:` as object keys, `watch:` as object key)
- **THEN** no Vue component SHALL contain these patterns

#### Scenario: Component file location
- **WHEN** listing component files
- **THEN** all `.vue` files (except `App.vue` at `reader-src/src/App.vue`) SHALL reside under `reader-src/src/components/`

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

### Requirement: TypeScript strict mode with interface definitions

All frontend TypeScript code SHALL compile under `strict: true` with `noImplicitAny`, `strictNullChecks`, and `noUncheckedIndexedAccess` enabled. Component props SHALL use `defineProps<T>()` and emits `defineEmits<T>()` with explicit interfaces, and every composable except `useChatInput()` and `usePluginActions()` SHALL declare its return type. The shared types module (`reader-src/src/types/index.ts`) SHALL NOT contain plugin-specific interfaces; these belong in the plugins.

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

### Requirement: Vite build integration

The frontend SHALL be built using Vite with `@vitejs/plugin-vue`. Build scripts SHALL be defined in `package.json`: `build:reader` (production build) and `dev:reader` (development server with HMR). The Vite config SHALL reside at `reader-src/vite.config.ts`. The build output SHALL target `reader-dist/` directory. The backend's static file serving route SHALL serve from the build output directory in production.

#### Scenario: Production build task
- **WHEN** `bun run build:reader` is executed
- **THEN** Vite SHALL compile all Vue SFCs and TypeScript into bundled JavaScript in `reader-dist/`

#### Scenario: Development server task
- **WHEN** `bun run dev:reader` is executed
- **THEN** Vite SHALL start a development server with Hot Module Replacement for `.vue` files

#### Scenario: Vite config location and plugin
- **WHEN** the Vite configuration is loaded
- **THEN** `reader-src/vite.config.ts` SHALL exist and SHALL include `@vitejs/plugin-vue` in its plugins array

#### Scenario: Build output directory
- **WHEN** a production build completes
- **THEN** the output SHALL be written to `reader-dist/` containing `index.html`, bundled JS, and CSS assets

#### Scenario: Backend serves build output
- **WHEN** the Hono server serves static frontend files in production
- **THEN** it SHALL serve from the Vite build output directory (`reader-dist/`) instead of raw `reader-src/` source files

### Requirement: CSS strategy

Shared theme variables (colors, fonts, spacing, transitions) SHALL be defined in a single CSS custom properties file (`reader-src/src/styles/theme.css`) and imported in `App.vue`. Component-specific styles SHALL use `<style scoped>` to prevent class name collisions. The inline CSS currently in `index.html` SHALL be fully extracted — no inline `<style>` blocks SHALL remain in the production `index.html`. Tailwind CSS SHALL be integrated via PostCSS plugin (replacing CDN script tag).

#### Scenario: Theme variables defined centrally
- **WHEN** a component references a CSS custom property (e.g., `var(--color-primary)`)
- **THEN** that property SHALL be defined in `reader-src/src/styles/theme.css` and imported at the application root

#### Scenario: Component styles are scoped
- **WHEN** a component defines styles in its `<style scoped>` block
- **THEN** those styles SHALL NOT leak to sibling or parent components

#### Scenario: No inline styles in production HTML
- **WHEN** the production `index.html` (in `reader-dist/`) is inspected
- **THEN** it SHALL NOT contain inline `<style>` blocks; all styles SHALL be in external CSS files or component-scoped styles

#### Scenario: Tailwind via PostCSS
- **WHEN** Tailwind CSS utility classes are used in component templates
- **THEN** Tailwind SHALL be processed via PostCSS plugin during the Vite build, not loaded from a CDN `<script>` tag

### Requirement: Plugin system integration

The `FrontendHookDispatcher` class SHALL be preserved as a TypeScript class to maintain backward compatibility with existing plugin `frontend.js` modules. The `usePlugins()` composable SHALL wrap `FrontendHookDispatcher` initialization and plugin loading. The plugin `register(frontendHooks)` contract SHALL remain unchanged — existing plugins SHALL work without modification. Dynamic `import()` of plugin frontend modules SHALL continue to use the path pattern `/plugins/{name}/frontend.js`.

#### Scenario: FrontendHookDispatcher preserved as TypeScript class
- **WHEN** a plugin's `frontend.js` calls `register(frontendHooks)`
- **THEN** `frontendHooks` SHALL be an instance of `FrontendHookDispatcher` with the same API surface as the vanilla JS version

#### Scenario: Plugin register contract unchanged
- **WHEN** an existing plugin `frontend.js` module exports `register(frontendHooks)`
- **THEN** it SHALL work without modification after the Vue migration

#### Scenario: Plugin dynamic import path preserved
- **WHEN** the plugin loader imports a frontend module
- **THEN** it SHALL use `import('/plugins/{name}/frontend.js')` matching the current path convention

### Requirement: NPM package imports replace CDN dependencies

CDN-loaded dependencies (`marked`, `DOMPurify`, Tailwind CSS, Google Fonts script) SHALL be replaced with npm package imports managed by the Vite build. `marked` SHALL be imported as `import { marked } from 'marked'`. `DOMPurify` SHALL be imported as `import DOMPurify from 'dompurify'`. These packages SHALL be declared in `package.json` and bundled by Vite.

#### Scenario: marked imported as npm package
- **WHEN** the markdown rendering composable uses `marked`
- **THEN** it SHALL import from the npm package (`import { marked } from 'marked'`) not from a CDN URL

#### Scenario: DOMPurify imported as npm package
- **WHEN** HTML sanitization is performed
- **THEN** `DOMPurify` SHALL be imported from the npm package (`import DOMPurify from 'dompurify'`) not from a CDN URL

#### Scenario: No CDN script tags in production
- **WHEN** the production `index.html` is inspected
- **THEN** it SHALL NOT contain `<script>` tags loading from `cdn.tailwindcss.com`, `cdn.jsdelivr.net`, or other CDN hosts for libraries that have been replaced by npm imports

### Requirement: Build output directory structure

The Vite production build SHALL output a valid single-page application structure in `reader-dist/`. The output SHALL include an `index.html` entry point, hashed JS bundle(s) in `reader-dist/assets/`, hashed CSS file(s) in `reader-dist/assets/`, and source maps for debugging. The `reader-dist/` directory SHALL be gitignored.

#### Scenario: Production build output structure
- **WHEN** `bun run build:reader` completes
- **THEN** `reader-dist/` SHALL contain `index.html`, and `assets/` with hashed `.js` and `.css` files

#### Scenario: Source maps generated
- **WHEN** the production build completes
- **THEN** `.js.map` files SHALL be present alongside the bundled JavaScript files in `reader-dist/assets/`. This requires `build.sourcemap` to be explicitly set to `true` in `reader-src/vite.config.ts`.

### Requirement: RenderToken type definition

The frontend type system SHALL define and export a discriminated union `RenderToken` from a shared types module (`reader-src/src/types/index.ts`), with exactly two variants: `HtmlToken` (`type: 'html'`, `content: string`) and `VentoErrorToken` (`type: 'vento-error'`, `data: VentoErrorCardProps`). `RenderToken` SHALL NOT include plugin-specific variants; plugin content is embedded as HTML strings within `html` tokens after `frontend-render` dispatch and placeholder reinsertion.

#### Scenario: RenderToken discriminated union enables type narrowing
- **WHEN** a component iterates over a `RenderToken[]` array
- **THEN** TypeScript SHALL allow narrowing via `token.type` to access the correct data shape (`content: string` when `token.type === 'html'`, `data: VentoErrorCardProps` when `token.type === 'vento-error'`)
- **AND** `RenderToken` SHALL be `HtmlToken | VentoErrorToken`, where `HtmlToken` is `{ type: 'html'; content: string }` and `VentoErrorToken` is `{ type: 'vento-error'; data: VentoErrorCardProps }`
- **AND** `VentoErrorCardProps` SHALL contain the `message`, `source?`, `line?`, `suggestion?`, and `expressions?` fields from the vento-error-handling spec

#### Scenario: RenderToken type used by markdown renderer
- **WHEN** the `useMarkdownRenderer()` composable returns rendered output
- **THEN** the return type SHALL be `RenderToken[]` (or a `Ref<RenderToken[]>`), not a single HTML string

#### Scenario: No plugin-specific token types in RenderToken
- **WHEN** the `RenderToken` type definition is inspected
- **THEN** it SHALL contain only `html` and `vento-error` variants — no `status`, `options`, `variable`, or other plugin-specific types SHALL exist in the union

### Requirement: ChapterContent token-based rendering

`ChapterContent.vue` SHALL receive a `RenderToken[]` array from `useMarkdownRenderer()` and render it via `v-for`. `{ type: 'html' }` tokens SHALL render as `<div v-html="token.content"></div>`, including plugin-rendered HTML (status bars, options panels, variable displays) embedded during `frontend-render` processing; `{ type: 'vento-error' }` tokens SHALL render as `<VentoErrorCard v-bind="token.data" />`. The component SHALL NOT import or branch on plugin-specific Vue components.

#### Scenario: Mixed prose and plugin-rendered blocks render correctly
- **WHEN** the markdown renderer returns tokens containing prose HTML and plugin-rendered HTML (from `frontend-render` hooks that extracted and rendered `<status>` and `<options>` blocks)
- **THEN** `ChapterContent.vue` SHALL render all content in document order using `v-html` for `html` tokens, with plugin-rendered HTML appearing at the correct positions within the prose

#### Scenario: Only two token type branches exist
- **WHEN** inspecting the `ChapterContent.vue` template
- **THEN** the `v-for` loop SHALL branch on exactly two token types: `html` (rendered via `v-html`) and `vento-error` (rendered as `<VentoErrorCard>`)

#### Scenario: Empty token array renders nothing
- **WHEN** the markdown renderer returns an empty `RenderToken[]` array
- **THEN** `ChapterContent.vue` SHALL render no content blocks without errors

### Requirement: ContentArea gates ChapterContent on pluginsSettled

`reader-src/src/components/ContentArea.vue` SHALL render `<ChapterContent>` only when `currentContent` (from `useChapterNav()`) is non-empty AND `pluginsSettled` (from `usePlugins()`) is `true`. When content exists but plugins have not settled, it SHALL render a minimal loading placeholder so no half-rendered chapter appears; when `currentContent` is empty the existing welcome content SHALL render unchanged. The gate intentionally uses `pluginsSettled` rather than `pluginsReady`.

#### Scenario: ChapterContent waits for pluginsSettled on initial load
- **WHEN** the user reloads the page at a chapter URL and `currentContent` becomes non-empty before `pluginsSettled` is `true`
- **THEN** `ContentArea` SHALL render the loading placeholder and SHALL NOT mount `<ChapterContent>` until `pluginsSettled` flips

#### Scenario: ChapterContent mounts on plugin failure
- **WHEN** `pluginsSettled` flips to `true` because plugin loading failed (with `pluginsReady` still `false`) and `currentContent` is non-empty
- **THEN** `<ChapterContent>` SHALL mount and render against the empty `frontend-render` handler set

#### Scenario: Welcome state is unaffected
- **WHEN** `currentContent` is empty (no story loaded)
- **THEN** the welcome section SHALL render regardless of `pluginsSettled`

### Requirement: ChapterContent v-html token list keys on remountToken

`ChapterContent.vue` SHALL render its rendered-token list with a `v-for` whose `:key` includes the current `remountToken` value (e.g. `:key="\`${idx}-${remountToken}\`"`) and SHALL NOT include `renderEpoch`. Ordinary `commitContent()` invocations, which bump `renderEpoch` but not `remountToken`, SHALL therefore not unmount any `<div v-html="token.content">`; Vue's `v-html` SHALL patch the existing element's `innerHTML` in place when the bound string changes.

#### Scenario: Streaming commit does not remount v-html nodes
- **WHEN** `commitContent()` is invoked with a new chapter content string (e.g. on each WebSocket `chapters:content` push during LLM streaming) so that `currentContent` and `renderEpoch` change but `remountToken` does NOT
- **THEN** the existing rendered `<div v-html>` root element instance SHALL be reused (Vue patches its `innerHTML` in place, which still re-parses descendants — only the wrapper element instance is guaranteed stable); an imperative marker placed on the v-html ROOT element before the commit (e.g. `el.setAttribute('data-test-marker', 'kept')`) SHALL survive the commit; the document scroll position SHALL be preserved for a reader who has scrolled below the fold
- **AND** the `v-for` producing that list SHALL live in `reader-src/src/components/ChapterContent.vue` and key on the current `remountToken` value

#### Scenario: Chapter navigation reuses v-html root and re-parses descendants
- **WHEN** `currentContent` changes to a different chapter's content (different `tokens` string contents) without `remountToken` changing — e.g. the user clicks Next while the WebSocket subscription stays on the same story
- **THEN** the v-html ROOT element instance at v-for index 0 SHALL still be reused (Vue patches `innerHTML`); the rendered descendants are re-parsed from the new content; `chapter:dom:ready` SHALL be dispatched via the `renderEpoch` bump so plugins re-walk the new descendants

### Requirement: Force-remount for externally mutated v-html DOM

A force-remount SHALL be required only when a caller externally mutated the rendered DOM in a way Vue cannot recover from — `ContentArea.vue`'s relocation watch moving `.plugin-sidebar` children out via `appendChild`, where a byte-identical re-render makes `v-html` short-circuit. Such callers SHALL use the dedicated `forceTokenRemount()` helper from `useChapterNav()`, which increments `remountToken` AND `renderEpoch` so sidebar relocation and `chapter:dom:ready` dispatch still fire.

#### Scenario: Byte-identical re-render via forceTokenRemount restores externally-mutated v-html children
- **WHEN** a caller invokes `forceTokenRemount()` while the rendered-token list is byte-identical to the previous render
- **THEN** `ChapterContent` SHALL remount each token element so that any DOM children removed externally (e.g. by the sidebar relocation watch) are recreated from the v-html string

### Requirement: Cancel edit forces a token remount

When `ChapterContent` exits edit mode via `cancelEdit` (the user pressed 取消), the `v-if`-gated tokens template re-mounts and recreates `.plugin-sidebar` nodes, but cancel does not mutate chapter content, so no other signal notifies the relocation watch. `cancelEdit` SHALL therefore call `forceTokenRemount()` so the watch re-runs, clears stale sidebar copies, and moves the fresh panels into place; without it the user sees duplicated panels.

#### Scenario: Cancel from edit mode does not duplicate sidebar panels
- **WHEN** the user clicks 編輯 to enter edit mode and then 取消 to leave without saving
- **THEN** `cancelEdit` SHALL call `forceTokenRemount()` so `ContentArea`'s sidebar relocation watch re-runs, leaving exactly one set of `.plugin-sidebar` panels in the sidebar and zero in chapter content

### Requirement: ContentArea sidebar relocation tracks render invalidation

`ContentArea.vue` SHALL relocate every `.plugin-sidebar` element produced inside `<ChapterContent>` into `<Sidebar>`. The relocation effect SHALL track `currentContent`, `isLastChapter`, `pluginsReady`, and `renderEpoch` as dependencies, run with `flush: "post"`, and `await nextTick()` before reading panels. It SHALL skip relocation when `pluginsSettled` is `false` or `currentContent` is empty, and be idempotent across streaming bumps by fingerprinting candidate panels via their serialized DOM.

#### Scenario: Sidebar relocation re-runs after byte-identical edit
- **WHEN** the user edits the current chapter to byte-identical content and saves
- **THEN** the rendered chapter view is invalidated, `renderEpoch` increments, and the relocation watch SHALL re-run, populating `<Sidebar>` with the freshly-rendered `.plugin-sidebar` panels
- **AND** the effect SHALL clear `<Sidebar>` when `currentContent` actually changed (chapter navigation, `edit/save`) OR `<Sidebar>` is currently empty, moving every candidate panel into it
- **AND** when the fingerprint matches AND `<Sidebar>` already has panels, the effect SHALL NOT clear `<Sidebar>` (no `innerHTML = ""`) and the existing sidebar child node references SHALL remain identical before and after the run

#### Scenario: Sidebar is cleared when navigating to a chapter without plugin panels
- **WHEN** the user navigates from a chapter whose render produced `.plugin-sidebar` panels to a chapter whose render does not
- **THEN** the `<Sidebar>` SHALL be empty after the watch settles — no leaked panels from the previous chapter

#### Scenario: Sidebar relocation re-runs after pluginsReady transitions
- **WHEN** `pluginsReady` flips from `false` to `true` while `currentContent` is non-empty (e.g. async plugin registration completes after the initial render)
- **THEN** the relocation watch SHALL re-run and SHALL relocate any newly-produced `.plugin-sidebar` panels into `<Sidebar>`

### Requirement: Sidebar relocation branch selection

On each run the effect SHALL compare candidate panels against those already in `<Sidebar>`: a fingerprint match with a populated sidebar SHALL leave the sidebar nodes untouched and remove the duplicate candidates from `<ChapterContent>`; a changed `currentContent` or empty sidebar SHALL clear `<Sidebar>` and move every candidate in; same content with a differing fingerprint and populated sidebar SHALL drop the candidates and keep the existing sidebar panels.

#### Scenario: Streaming bumps do not destroy already-relocated sidebar panels
- **WHEN** `commitContent()` fires repeatedly during LLM streaming, bumping `renderEpoch` once per chunk, AND the produced `.plugin-sidebar` panels serialize to the same HTML as the panels already in `<Sidebar>`
- **AND** fingerprints SHALL be derived from each panel's serialized DOM (`outerHTML` joined with a separator that cannot appear in HTML such as `\u0000`)
- **THEN** sidebar panels already moved into `<Sidebar>` by an earlier relocation pass SHALL remain in place across every chunk; the relocation watch SHALL NOT clear `<Sidebar>` and SHALL NOT re-append the panels; duplicate panel nodes in `<ChapterContent>` for that chunk SHALL be removed so the panel does not appear twice

#### Scenario: Streaming bump that actually changes chapter text re-relocates
- **WHEN** a streaming chunk extends `currentContent` (chapter text grows) AND the produced `.plugin-sidebar` panels serialize differently from the panels currently in `<Sidebar>`
- **THEN** the watch SHALL clear `<Sidebar>` and move the freshly-rendered panels into it (branch 2 — `contentChanged` path)

#### Scenario: Same chapter text but transient placeholder panel re-emitted
- **WHEN** `renderEpoch` bumps while `currentContent` remains byte-identical AND a candidate `.plugin-sidebar` panel appears in `<ChapterContent>` whose serialized HTML differs from the panel currently in `<Sidebar>` (e.g. plugin frontend-render hasn't re-injected its full output yet for this commit)
- **THEN** the watch SHALL remove the candidate panel from `<ChapterContent>` and SHALL leave the existing sidebar panel in place (branch 3); the populated sidebar panel SHALL be preserved until a subsequent commit either matches its fingerprint (branch 1) or invalidates `currentContent` (branch 2)

### Requirement: ChapterContent dispatches chapter:dom:ready after render commits

`ChapterContent.vue` SHALL dispatch the frontend hook stage `chapter:dom:ready` exactly once per render commit, including the initial mount and every commit caused by a change to its `tokens` prop or `renderEpoch`. The dispatch SHALL be wired via a Vue `watch` on `[tokens, renderEpoch]` configured with `flush: "post"` and `immediate: true`, so it fires after Vue applies the v-html update to the live DOM.

#### Scenario: Initial mount dispatches chapter:dom:ready once
- **WHEN** a `ChapterContent` instance mounts for the first time with a non-empty `tokens` prop
- **THEN** after Vue's first post-flush tick, `chapter:dom:ready` SHALL have been dispatched exactly once with the live container element

#### Scenario: Render-epoch bump dispatches again
- **WHEN** the parent calls `forceTokenRemount()` (e.g., after cancelling an edit) and the component re-mounts its v-html template
- **THEN** after the post-flush tick, `chapter:dom:ready` SHALL be dispatched again with the freshly-mounted container element; the new container element reference SHALL be different from the previous one (because the template was re-mounted)

### Requirement: chapter:dom:ready dispatch context

The dispatch context SHALL contain `container` (the chapter's root `<div class="chapter-content">` element), `tokens` (the same `RenderToken[]` consumed by the template), `rawMarkdown` (the original content string the tokens came from), and `chapterIndex` (the zero-based chapter index). `chapter:dom:ready` SHALL NOT dispatch in edit mode, where the rendered DOM does not exist; when edit mode exits and the v-html template re-mounts, the normal commit-driven dispatch SHALL fire.

#### Scenario: Edit mode does not dispatch
- **WHEN** the user enters edit mode (the chapter editor textarea is shown instead of rendered tokens)
- **THEN** `chapter:dom:ready` SHALL NOT be dispatched while edit mode is active

#### Scenario: Cancelling edit re-dispatches
- **WHEN** the user cancels an active edit, the component exits edit mode and remounts the rendered token template
- **THEN** after the post-flush tick following the remount, `chapter:dom:ready` SHALL be dispatched with the new container element

### Requirement: ChapterContent dispatches chapter:dom:dispose before unmount

The `ChapterContent.vue` component SHALL dispatch the frontend hook stage `chapter:dom:dispose` exactly once during `onBeforeUnmount`, passing the same `HTMLElement` previously used as the `container` for `chapter:dom:ready` plus the current `chapterIndex`. This allows plugins that maintain container-keyed state (e.g. `Range` registrations) to release that state and avoid leaking detached DOM across long sessions.

#### Scenario: Unmount dispatches chapter:dom:dispose
- **WHEN** a mounted `ChapterContent` instance is unmounted (e.g., the user navigates to a different route, switches stories, or the parent re-keys the component)
- **THEN** `chapter:dom:dispose` SHALL be dispatched exactly once with the previously-mounted container element and the current `chapterIndex` BEFORE Vue tears the element out of the DOM

#### Scenario: Dispose is skipped when no container exists
- **WHEN** unmount fires before the template ref ever populated (e.g., the component was never fully mounted)
- **THEN** the dispose dispatch SHALL be skipped without throwing

### Requirement: WebSocket request lifecycles consolidated behind a shared wrapper in useChatApi

`reader-src/src/composables/useChatApi.ts` SHALL implement the WebSocket request lifecycle for `sendMessage`, `resendMessage`, `continueLastChapter`, and `runPluginPrompt`'s WS path through a single private `wsRequest` helper rather than four near-identical inline Promise wrappers. The helper SHALL NOT be exported; the module's public surface SHALL remain those four functions with unchanged signatures.

#### Scenario: Public exports of useChatApi are unchanged

- **WHEN** the public exports of `useChatApi` are compared before and after the change
- **THEN** `sendMessage`, `resendMessage`, `continueLastChapter`, and `runPluginPrompt` SHALL retain their exact signatures and no new public symbol SHALL be exported

### Requirement: Shared WebSocket helper responsibilities

The helper SHALL encapsulate per-message-type subscriptions for delta / done / error / aborted via `onMessage`, guarded by a configurable correlation-id field (`"id"` or `"correlationId"`), a `watch(isConnected)` disconnect guard, one configurable timeout (default 900000 ms), and a unified `cleanup()` that clears the timer, stops the watcher, unsubscribes all four handlers, and clears the module-level current-id.

#### Scenario: cleanup runs before per-call callbacks and envelope ordering holds

- **WHEN** a done, error, or aborted message arrives
- **THEN** the handler SHALL call `cleanup()` before invoking its per-call callback
- **AND** the helper SHALL set the module-level current-id before subscribing and SHALL send the envelope last

#### Scenario: Duplicated timeouts and disconnect watchers are gone

- **WHEN** `useChatApi.ts` is searched after the change
- **THEN** `grep -c "setTimeout(" reader-src/src/composables/useChatApi.ts` SHALL be at most 2 and `grep -c "stopWatchClose" reader-src/src/composables/useChatApi.ts` SHALL be at most 1

### Requirement: Shared WebSocket helper error semantics

The helper SHALL support both resolve-on-error (chat paths) and reject-on-error (`runPluginPrompt`) by allowing the error callback to throw, in which case the returned promise rejects. The four duplicated WS wrappers SHALL be removed: the file SHALL contain at most one `setTimeout(` call (the wrapper's) plus at most one elsewhere, and at most one disconnect-watcher (`stopWatchClose`) reference.

#### Scenario: runPluginPrompt reject-on-error preserved

- **WHEN** a `plugin-action:error` message arrives for an in-flight `runPluginPrompt` WS request
- **THEN** the returned promise SHALL reject with an `Error` whose `code` property carries the problem `type` slug, exactly as before the refactor (not resolve `false`)

### Requirement: runPluginPrompt derives its error code from ApiError.type

`runPluginPrompt`'s HTTP fallback SHALL NOT hand-parse RFC 9457 problem-details bodies; it SHALL use the default-throwing `apiFetch`/`apiFetchJson` and, in its catch, derive the rethrown error's `code` property from `ApiError.type`. The rethrown shape SHALL remain `Error & { code?: string }`. `errorMessage` SHALL be the same human string as before — `detail ?? title ?? \`HTTP <status>\`` read from `ApiError.body` / `ApiError.title`.

#### Scenario: code slug sourced from ApiError.type

- **WHEN** `runPluginPrompt`'s HTTP fallback catches an `ApiError` carrying a `type` slug
- **THEN** it SHALL rethrow an `Error & { code }` whose `code` equals `ApiError.type`, preserving the cross-repo plugin error contract

#### Scenario: errorMessage preserves the prior detail-first wording

- **WHEN** `runPluginPrompt`'s HTTP fallback catches an `ApiError`
- **THEN** it SHALL set the reactive `errorMessage` to `detail ?? title ?? \`HTTP <status>\`` (read from `ApiError.body`/`ApiError.title`/`ApiError.status`) before rethrowing — byte-identical to the prior hand-parser's displayed message
- **AND** the fallback SHALL remain `HTTP <status>` rather than `res.statusText` when the body carries no human-readable detail

#### Scenario: Error-and-code rethrow contract preserved

- **WHEN** a plugin handler awaits `runPluginPrompt` and the request fails with a known problem `type`
- **THEN** the rejected error SHALL still expose that slug on its `code` property, unchanged from before this refactor
- **AND** the HTTP fallback SHALL NOT hand-parse RFC 9457 problem-details response bodies with a bespoke `!res.ok` block; `reader-src/src/composables/useChatApi.ts::runPluginPrompt` SHALL derive the rethrown error's `code` from `ApiError.type`, so cross-repo plugin handlers that branch on `err.code` continue to work unchanged

### Requirement: Composables hold shared state

Shared reactive state SHALL live in composables named `use*()`, among them `useAuth()`, `useChapterNav()` (chapter index, content, navigation, polling), `usePlugins()`, `useStorySelector()`, and `usePromptEditor()`. The return types of these five SHALL be interfaces in `reader-src/src/types/index.ts`. Composable files SHALL reside in `reader-src/src/composables/`.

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
