# Chapter Navigation

## Purpose

Manages chapter-by-chapter navigation through a multi-file markdown story, including next/previous controls, progress tracking, URL hash state persistence, and scroll-to-top behavior.

## Requirements

### Requirement: Load first chapter on folder selection
When the user selects a folder and chapter files are successfully identified, the application SHALL automatically load and render the first chapter (lowest numeric index) without requiring additional user interaction. Navigation state SHALL be managed by a `useChapterNav()` Vue composable that exposes reactive refs (e.g., `currentIndex`, `chapters`, `totalChapters`). The composable SHALL replace the former module-scoped `state` object.

#### Scenario: First chapter loads automatically
- **WHEN** the user selects a folder containing `001.md`, `002.md`, and `003.md`
- **THEN** the `useChapterNav()` composable SHALL set its `currentIndex` ref to `0` and the application SHALL reactively render the content of `001.md` as the current chapter

### Requirement: Next chapter navigation
The application SHALL provide a "Next" navigation button in a Vue header component. Clicking it SHALL update the `currentIndex` ref in `useChapterNav()`, reactively loading and rendering the next chapter in numeric order. Its visibility SHALL be a computed property derived from the composable's reactive state. Polling-detected new chapters SHALL enable the button when the user is on the last known chapter.

#### Scenario: Next button loads subsequent chapter via reactive state
- **WHEN** the user clicks the "Next" button in the header component
- **THEN** the `useChapterNav()` composable SHALL increment `currentIndex`, and the component SHALL reactively render the next chapter in numeric order

#### Scenario: Next button hidden before story is loaded
- **WHEN** no story folder has been selected (composable's `chapters` ref is empty)
- **THEN** the "Next" button SHALL not be visible, controlled by a Vue `v-if` or `v-show` directive bound to reactive state

#### Scenario: Next button enabled when new chapter appears
- **WHEN** the user is viewing the last chapter and a new chapter file is detected by polling
- **THEN** the composable's `chapters` ref SHALL update reactively, and the "Next" button's disabled state (a computed property) SHALL become `false`

### Requirement: Previous chapter navigation
The application SHALL provide a "Previous" navigation button rendered within the Vue header component. Clicking it SHALL decrement the `currentIndex` reactive ref in `useChapterNav()`, causing Vue's reactivity system to load and render the previous chapter. The button's visibility SHALL be controlled by a computed property derived from reactive state.

#### Scenario: Previous button loads preceding chapter via reactive state
- **WHEN** the user clicks the "Previous" button in the header component
- **THEN** the `useChapterNav()` composable SHALL decrement `currentIndex`, and the component SHALL reactively render the previous chapter in numeric order

#### Scenario: Previous button hidden before story is loaded
- **WHEN** no story folder has been selected (composable's `chapters` ref is empty)
- **THEN** the "Previous" button SHALL not be visible, controlled by a Vue directive bound to reactive state

### Requirement: Disable navigation at boundaries
The "Previous" button SHALL be disabled when `currentIndex` equals `0`. The "Next" button SHALL be disabled when `currentIndex` equals `totalChapters - 1`. Disabled state SHALL be derived from computed properties in the `useChapterNav()` composable (e.g., `isFirst`, `isLast`). Disabled buttons SHALL be visually distinguishable from active buttons. When no story is loaded, all navigation controls SHALL be hidden via Vue directives rather than disabled.

#### Scenario: Previous button disabled on first chapter
- **WHEN** the composable's `currentIndex` ref is `0`
- **THEN** the "Previous" button SHALL be disabled via a bound `:disabled="isFirst"` computed property and visually distinguishable from an active button

#### Scenario: Next button disabled on last chapter
- **WHEN** the composable's `currentIndex` ref equals `totalChapters - 1`
- **THEN** the "Next" button SHALL be disabled via a bound `:disabled="isLast"` computed property and visually distinguishable from an active button

#### Scenario: All navigation controls hidden when no story is loaded
- **WHEN** no story folder has been selected (composable's `chapters` ref is empty)
- **THEN** all navigation controls SHALL be hidden via Vue directives (`v-if` or `v-show`), not merely disabled

### Requirement: Chapter progress indicator
The application SHALL display a chapter progress indicator in the header component showing the current chapter number and the total number of chapters (e.g., "Chapter 3 / 10"). Values SHALL be derived from `useChapterNav()` computed properties. The indicator SHALL be hidden via Vue directive until a story folder is selected.

#### Scenario: Progress indicator shows current and total chapters
- **WHEN** a story is loaded and the user is viewing a chapter
- **THEN** the header component SHALL display a chapter progress indicator using the composable's reactive `currentIndex` and `totalChapters` values (e.g., `{{ currentIndex + 1 }} / {{ totalChapters }}`)

#### Scenario: Progress indicator hidden before story is loaded
- **WHEN** no story folder has been selected
- **THEN** the chapter progress indicator SHALL not be visible, controlled by a Vue directive bound to the composable's reactive state

### Requirement: Current chapter state tracking

The `useChapterNav()` composable SHALL synchronize `currentIndex` with the Vue Router params. When it changes, the composable SHALL call `router.replace()` to `/:series/:story/chapter/:chapter`, where `:chapter` is the **1-indexed sequential position** (`currentIndex + 1`), never `ChapterData.number`. On initialization it SHALL read `:chapter`, parse it as a 1-indexed position, and set `currentIndex` to `position - 1`. The param is therefore a contiguous integer from 1 to `totalChapters`.

#### Scenario: URL updates on navigation

- **WHEN** the user navigates to the third chapter in sorted order (composable's `currentIndex` becomes `2`)
- **THEN** the composable SHALL call `router.replace()` to update the URL to `/:series/:story/chapter/3`

#### Scenario: Route param sets initial chapter

- **WHEN** the page is loaded with route `/my-series/my-story/chapter/5` and the story contains at least 5 chapters
- **THEN** the composable SHALL read the `:chapter` route param, parse it as an integer position, and set `currentIndex` to `4` (position 5 → index 4)

#### Scenario: Non-sequential chapter numbers do not affect URL

- **WHEN** a story has chapters with `ChapterData.number` values `[29, 30, 31, ..., 64]` (36 chapters total) and the user is viewing the 5th chapter in sorted order (number 33)
- **THEN** the URL SHALL be `/:series/:story/chapter/5` and the progress indicator SHALL display "5 / 36"

#### Scenario: External route change via browser back/forward

- **WHEN** the browser navigates to `/:series/:story/chapter/10` via back/forward
- **THEN** the route watcher SHALL set `currentIndex` to `9` (position 10 → index 9) and display the 10th chapter in sorted order

### Requirement: Backend-mode context refs are reactive

The composable's series, story, and backend-mode flag SHALL be reactive Vue refs (or computed values derived from them), so any consumer reading them inside a `computed` or `watchEffect` receives updates when backend mode is entered, left, or switched to another series/story. `getBackendContext()` SHALL read these refs so reactive consumers, including the chat-input visibility predicate, subscribe transitively.

#### Scenario: Backend-mode flags are reactive

- **WHEN** a Vue computed reads `useChapterNav().getBackendContext().isBackendMode` and the composable subsequently loads a story from the backend for the first time
- **THEN** the computed SHALL re-evaluate on the same Vue tick that the backend-mode transition completes, without requiring a page reload

### Requirement: Atomic chapter and index updates on backend load

When the composable loads or reloads a story from the backend (`loadFromBackend`, `reloadToLast`, `refreshAfterEdit`, or the `chapters:updated` WebSocket handler), the `chapters` and `currentIndex` writes SHALL occur in one synchronous path with no `await` or `nextTick`/microtask boundary between them. No plugin hook SHALL fire until both writes complete. Default-flush consumers SHALL never see the new `chapters.length` with a stale `currentIndex` (wrong `isLastChapter`).

#### Scenario: Atomic update of `chapters` and `currentIndex` on backend load

- **WHEN** `loadFromBackend` (or `reloadToLast`, `refreshAfterEdit`, or the `chapters:updated` WebSocket handler) finishes resolving a story whose loaded chapter list has length `N`, and the resolved start index is `startIdx`
- **THEN** any default-flush consumer (computed, default-flush watcher, render) and any plugin hook that observes `chapters.length` to be `N` SHALL also observe `currentIndex` to be `startIdx` (and not the index from any previously loaded story), so that `isLastChapter` evaluates consistently for the post-load state

#### Scenario: Chapter-list growth while user is on last chapter

- **WHEN** the user is positioned on the last chapter (`isLastChapter === true`) and a `chapters:updated` event causes the chapter list to grow from `N` to `N+1`
- **THEN** the composable SHALL resolve the new `currentIndex` (typically `N` for "follow to new last") and apply the `chapters` and `currentIndex` writes atomically as specified above, so that `isLastChapter` transitions `true → true` (or `true → false` exactly once) without an intermediate render in which `chapters.length === N+1` and `currentIndex === N-1`

#### Scenario: Plugin hooks fire only after refs settle

- **WHEN** `loadFromBackend` is invoked for a transition between two distinct stories
- **THEN** `dispatchStorySwitch` and the subsequent `dispatchChapterChange` SHALL fire only after `chapters.value` AND `currentIndex.value` have both been assigned to their post-load values

#### Scenario: Sync-flush watcher observability is outside the contract

- **WHEN** a `flush: "sync"` watcher observes the `chapters` and `currentIndex` writes during a backend load
- **THEN** it MAY run between the two writes; the atomicity contract applies only to plugin hooks, default-flush effects, and rendered output

### Requirement: Auto-reload polling with content awareness

In backend mode, `useChapterNav()` SHALL receive chapter updates over two channels. WebSocket push is primary: it SHALL process `chapters:updated` by refreshing the `chapters` ref, and `chapters:content` by updating the cached content of the specified chapter, re-rendering if that chapter is displayed. When the WebSocket is unavailable it SHALL fall back to 3-second HTTP polling of the last chapter's content, compared against the cached content.

#### Scenario: New chapter detected via WebSocket push
- **WHEN** the WebSocket delivers `{ type: "chapters:updated", series: "s1", story: "n1", count: 6 }` and the current chapter count is 5
- **THEN** the composable SHALL update its `chapters` reactive ref to reflect 6 chapters, triggering a full reload of chapter metadata from the backend

#### Scenario: Last chapter content updated via WebSocket push
- **WHEN** the WebSocket delivers `{ type: "chapters:content", series: "s1", story: "n1", chapter: 6, content: "新的內容" }` and the user is viewing chapter 6
- **THEN** the cached content SHALL be updated reactively and Vue's reactivity SHALL trigger a re-render showing the new content immediately (no 3-second delay)

#### Scenario: New chapter detected during HTTP polling fallback
- **WHEN** the WebSocket is disconnected and the polling mechanism detects that the chapter count has changed
- **THEN** the composable SHALL update its `chapters` reactive ref, triggering a full reload of all chapters from the backend

#### Scenario: Last chapter content changes during HTTP polling fallback
- **WHEN** the WebSocket is disconnected and the polling mechanism detects that the last chapter's content has changed compared to the cached version
- **THEN** the cached content SHALL be updated reactively and, if the user is currently viewing that chapter, Vue's reactivity SHALL trigger a re-render

#### Scenario: Content unchanged during polling
- **WHEN** the polling mechanism fetches the last chapter's content and it matches the cached version
- **THEN** no reactive update SHALL occur and the cached state SHALL remain unchanged

### Requirement: User message blocks are stripped from rendered output

The rendering pipeline SHALL strip `<user_message>…</user_message>` blocks and their enclosed content from chapter markdown before conversion to HTML.

#### Scenario: User message hidden in rendered output
- **WHEN** a chapter's raw content contains a `<user_message>…</user_message>` block
- **THEN** the rendering pipeline SHALL remove the block and its content so that only the AI-generated story content is displayed to the reader

### Requirement: Single chapter display
The application SHALL display only one chapter at a time. The Vue component SHALL reactively render only the content corresponding to `currentIndex`. When navigating to a new chapter, Vue's reactivity SHALL replace the displayed content without manual DOM manipulation.

#### Scenario: Only current chapter is visible
- **WHEN** the user navigates from chapter 2 to chapter 3
- **THEN** only the content of chapter 3 SHALL be visible; Vue's template binding SHALL ensure chapter 2 content is no longer rendered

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

### Requirement: Vue composable API contract

The `useChapterNav()` composable SHALL return a well-typed interface including reactive refs `currentIndex` (`Ref<number>`), `chapters` (`Ref<ChapterData[]>`), `currentContent` (`ShallowRef<string>`), `renderEpoch` and `remountToken` (`Ref<number>`), `folderName` (`Ref<string>`); computed `totalChapters`, `isFirst`, `isLast`, `isLastChapter`; and the methods enumerated in the "Composable returns typed reactive interface" scenario.

#### Scenario: Composable returns typed reactive interface
- **WHEN** a Vue component calls `useChapterNav()`
- **THEN** the returned object SHALL contain typed reactive refs (`currentIndex`, `chapters`, `currentContent` as `ShallowRef<string>`, `renderEpoch`, `remountToken`, `folderName`), computed properties (`totalChapters`, `isFirst`, `isLast`, `isLastChapter`), and methods (`next`, `previous`, `loadFromBackend`, `reloadToLast`, `refreshAfterEdit`, `notifyRenderInvalidated`, `forceTokenRemount`, `getBackendContext`)
- **AND** `reloadToLast(): Promise<void>` and `forceTokenRemount(): void` SHALL carry those exact signatures, and callers on non-reading routes (`/settings/*`, `/tools/*`) SHALL reach the composable through `StorySelector` and `useStorySelector`, which SHALL call `loadFromBackend(..., { syncRoute: false })` so the user remains on the current page while the story loads

#### Scenario: Backend context available for prompt preview
- **WHEN** the prompt preview component calls `useChapterNav()`
- **THEN** it SHALL have access to `getBackendContext()` which returns `{ series, story, isBackendMode }` to construct API requests for prompt rendering

### Requirement: Content commits flow through commitContent

`currentContent` SHALL be a `shallowRef<string>` so `triggerRef` can invalidate dependents when committing a `===` value. All internal writes SHALL go through a private `commitContent(next: string): void` that assigns `next` if different (or calls `triggerRef` if equal) and always increments `renderEpoch`; it SHALL NOT touch `remountToken`. Direct `currentContent.value = ...` assignments SHALL NOT exist outside `commitContent`, and external consumers SHALL treat `currentContent` as read-only.

#### Scenario: commitContent never touches remountToken
- **WHEN** any code path (load, navigation, edit save, polling, WebSocket `chapters:content` handler) invokes `commitContent(next)`
- **THEN** `currentContent` SHALL be updated (assigned or `triggerRef`'d) AND `renderEpoch` SHALL be incremented AND `remountToken` SHALL remain at its previous value

#### Scenario: All content writes go through commitContent
- **WHEN** any load path (`loadFromBackend`, `reloadToLast`, `refreshAfterEdit`, `pollBackend`, the WebSocket `chapters:content` handler) commits a chapter content value
- **THEN** the value SHALL be assigned via the private `commitContent` helper, the `renderEpoch` ref SHALL be incremented, `remountToken` SHALL NOT change, and a string-equal commit SHALL additionally call `triggerRef(currentContent)` so dependents that read `currentContent` re-evaluate

### Requirement: Render-invalidation signals

`renderEpoch` SHALL be a monotonic `ref<number>` for the page lifetime, used by other composables/components (notably the `ContentArea.vue` sidebar relocation watch and `ChapterContent.vue`'s `chapter:dom:ready` dispatch watch) to react to render invalidations not surfacing as a `currentContent` reference change. It is a notification signal and SHALL NOT be a v-for key suffix. `notifyRenderInvalidated(): void` SHALL increment `renderEpoch` only.

#### Scenario: notifyRenderInvalidated bumps renderEpoch only
- **WHEN** a caller (currently `usePlugins.ts#subscribeSettingsChanged`) invokes `notifyRenderInvalidated()`
- **THEN** `renderEpoch` SHALL increment by 1, and `remountToken` SHALL remain unchanged, so downstream watchers re-run but the v-html DOM is not remounted

#### Scenario: Plugin settings change does not remount rendered tokens
- **WHEN** the user toggles a plugin setting that affects rendering (e.g. dialogue-colorize colors) and `usePlugins.ts` calls `notifyRenderInvalidated()` after the debounce timer fires
- **THEN** `ChapterContent.vue`'s rendered token elements SHALL NOT be remounted (their DOM instances persist), AND `chapter:dom:ready` SHALL be dispatched at least once so the plugin can re-walk and re-apply

### Requirement: Force-remount signal

`remountToken` SHALL be a monotonic `ref<number>` for the page lifetime. It is a force-remount signal consulted by `ChapterContent.vue`'s v-for key so a change remounts each rendered token element. `remountToken` SHALL be incremented ONLY by `forceTokenRemount()`, which SHALL increment both `remountToken` and `renderEpoch`, in that order, within one synchronous call. `commitContent()`, `notifyRenderInvalidated()`, and all streaming paths SHALL NOT touch `remountToken`.

#### Scenario: forceTokenRemount bumps both counters
- **WHEN** a caller (currently only `ChapterContent.vue#cancelEditAction`) invokes `forceTokenRemount()`
- **THEN** both `remountToken` and `renderEpoch` SHALL increment by 1, in the same synchronous call

### Requirement: Replace bumpRenderEpoch with narrower helpers

The previously-exported `bumpRenderEpoch()` function is REMOVED; callers SHALL use the narrower helper matching intent: `usePlugins.ts#subscribeSettingsChanged` → `notifyRenderInvalidated()` (no external DOM mutation), `ChapterContent.vue#cancelEditAction` → `forceTokenRemount()`. Future call sites SHALL audit whether they externally mutated the rendered DOM. Test mocks that exposed `bumpRenderEpoch` SHALL expose `notifyRenderInvalidated`, `forceTokenRemount`, and a `remountToken: Ref<number>`.

#### Scenario: bumpRenderEpoch is no longer exported
- **WHEN** a component or test mock consumes the `useChapterNav()` return value
- **THEN** `bumpRenderEpoch` SHALL be absent, and the mock SHALL instead expose `notifyRenderInvalidated`, `forceTokenRemount`, and a `remountToken` ref

### Requirement: Navigation and loadFromBackend semantics

`next()` and `previous()` SHALL update `currentIndex`, whose `watch` calls `syncRoute()` to update the URL. `loadFromBackend(series, story, startChapter?, options?)` SHALL load chapters, set `currentIndex` to `startChapter` (clamped) or `0`, and, unless `options.syncRoute === false`, call `syncRoute()`. Story navigation SHALL use `navigateToStory()` (`router.push()`); on non-reading routes it SHALL load with `{ syncRoute: false }`, and `syncRoute()` SHALL do nothing.

#### Scenario: next() updates route
- **WHEN** the user clicks the Next button viewing chapter 3 of 10
- **THEN** `next()` SHALL increment `currentIndex` to `3`, and the `watch(currentIndex)` effect SHALL call `syncRoute()` → `router.replace()` to update the URL to `/:series/:story/chapter/4`

#### Scenario: Story loading triggers via route watcher
- **WHEN** the story selector calls `navigateToStory('my-series', 'my-story')` which pushes to `/:series/:story`
- **THEN** the route watcher in `useChapterNav` SHALL detect the series/story params change and call `loadFromBackend()` to load the story's chapters

#### Scenario: loadFromBackend with syncRoute:false does not change URL
- **WHEN** a caller invokes `loadFromBackend('my-series', 'my-story', undefined, { syncRoute: false })` while the current route is `/settings/prompt-editor`
- **THEN** chapters SHALL be loaded, `folderName` SHALL be set to `my-series / my-story`, the `story:switch` hook SHALL dispatch, and `router.replace()` SHALL NOT be called — the URL SHALL remain `/settings/prompt-editor`

#### Scenario: Chapter index changes on a settings page
- **WHEN** chapter 5 of a story is loaded, the user opens a page below `/settings/` or `/tools/`, and another story is loaded there or the server announces new chapters
- **THEN** `currentIndex` SHALL change, and `router.replace()` SHALL NOT be called

#### Scenario: loadFromBackend without options preserves existing behavior
- **WHEN** an existing caller invokes `loadFromBackend('my-series', 'my-story')` without the `options` parameter on a reading route
- **THEN** the behavior SHALL be unchanged from before this change: chapters load AND `syncRoute()` is invoked to update the URL to the chapter route

### Requirement: reloadToLast targets the new last chapter

`reloadToLast()` SHALL reload chapters and update the route to the new last chapter. It is reserved for post-LLM-stream navigation in `MainLayout`, the rewind toolbar action, and the branch toolbar action. The edit-save flow SHALL NOT use it; it SHALL use `refreshAfterEdit(targetChapter)` so the user stays on the edited chapter.

#### Scenario: reloadToLast navigates to the newest chapter
- **WHEN** the chat input component calls `reloadToLast()` after sending a message
- **THEN** the composable SHALL reload chapters from the backend API, set `currentIndex` to the last chapter, commit the new content via `commitContent`, and call `syncRoute()` to update the URL

#### Scenario: refreshAfterEdit stays on the edited chapter
- **WHEN** `ChapterContent.vue#saveEdit` calls `refreshAfterEdit(targetChapter)`
- **THEN** the composable SHALL reload the chapter list, clamp `targetChapter` into the valid range, set `currentIndex` to `targetChapter - 1`, commit the new content via `commitContent` (which invalidates dependents even when string-equal), and call `syncRoute()`

### Requirement: Load guard and WebSocket subscription

A module-level `loadToken` counter SHALL protect against stale results from concurrent loads. `loadFromBackend` SHALL trigger a WebSocket `subscribe` message for the loaded story when a WebSocket connection is active, regardless of the `options.syncRoute` value.

#### Scenario: Concurrent loads discard stale results
- **WHEN** `loadFromBackend()` is called twice in rapid succession (e.g., user switches stories quickly)
- **THEN** the first load's results SHALL be discarded via the `loadToken` counter, and only the second load's results SHALL be applied

#### Scenario: loadFromBackend subscribes via WebSocket
- **WHEN** `loadFromBackend('my-series', 'my-story')` is called and a WebSocket connection is active
- **THEN** the composable SHALL send `{ type: "subscribe", series: "my-series", story: "my-story" }` via the WebSocket to receive real-time chapter updates

### Requirement: Initial deep-link backend load ownership

This capability SHALL NOT relocate ownership of the initial deep-link backend load away from `App.vue#handleUnlocked`. The existing path — `Promise.all([initPlugins(), applyOnMount()])` then `loadFromBackend(...)` — combined with the `pluginsSettled` gate in `ContentArea.vue` is sufficient to guarantee chapter rendering does not run before plugins settle. Relocating this ownership to a route watcher remains out of scope.

#### Scenario: Deep-link load stays in App.vue
- **WHEN** the user unlocks the app on a deep link to a story chapter
- **THEN** `App.vue#handleUnlocked` SHALL await `Promise.all([initPlugins(), applyOnMount()])` before calling `loadFromBackend(...)`, and `ContentArea.vue`'s `pluginsSettled` gate SHALL hold rendering until plugins settle

### Requirement: refreshAfterEdit preserves the edited chapter and forces re-render

The `useChapterNav()` composable SHALL expose `refreshAfterEdit(targetChapter: number): Promise<void>` for callers such as `ChapterContent.vue#saveEdit` that must reload the chapter list while staying on the chapter they just modified. It SHALL NOT navigate to the last chapter; that contract belongs exclusively to `reloadToLast()`.

#### Scenario: Edit save stays on the edited chapter
- **WHEN** the user is viewing chapter 2 of a 5-chapter story, edits chapter 2, and saves
- **THEN** `ChapterContent.vue` SHALL call `refreshAfterEdit(2)`; after the call resolves, `currentIndex.value` SHALL be `1` (chapter 2), `currentContent.value` SHALL hold the new content of chapter 2, and the URL SHALL be `/<series>/<story>/chapter/2`

### Requirement: refreshAfterEdit reload, clamp, commit, and sync

`refreshAfterEdit` SHALL reuse the `loadToken` discard mechanism, call `loadFromBackendInternal(currentSeries, currentStory)`, clamp `targetChapter` into `[1, chapters.length]`, set `currentIndex` to `targetChapter - 1`, and commit `chapters[targetChapter - 1].content` via `commitContent` so a byte-identical edit still invalidates the view. It SHALL dispatch `chapter:change` only if `currentIndex` actually changed, then call `syncRoute()` and `startPollingIfNeeded()`.

#### Scenario: Byte-identical edit invalidates the rendered view
- **WHEN** the user opens the editor on chapter 3, makes no changes, clicks save, and the server returns the unchanged content
- **THEN** `refreshAfterEdit(3)` SHALL invalidate the rendered chapter view (via `triggerRef` on `currentContent` and incrementing `renderEpoch`), and `chapter:render:after` SHALL be dispatched at least once for the resulting render

#### Scenario: Edit on a non-current chapter navigates and re-renders
- **WHEN** (hypothetically) the UI permits editing a chapter that is not the currently displayed chapter and the user edits chapter 1 while viewing chapter 4
- **THEN** `refreshAfterEdit(1)` SHALL set `currentIndex` to `0`, dispatch the `chapter:change` hook with `previousIndex: 3, index: 0`, and re-evaluate `tokens` for chapter 1

#### Scenario: Concurrent edit refreshes are token-protected
- **WHEN** `refreshAfterEdit(2)` is in flight and the user triggers a second save before the first completes
- **THEN** the second call SHALL increment `loadToken` and the first call's results SHALL be discarded, leaving the composable in a consistent state aligned with the second call

### Requirement: Singleton initialization guard for side effects
The composable SHALL initialize side effects (polling intervals, route param watchers, scroll-to-top `watch` effects) exactly once on first invocation, guarded by a module-level `initialized` flag. Subsequent `useChapterNav()` calls SHALL return the shared reactive state and methods without duplicate timers, listeners, or watchers. The composable SHALL watch the route's `:chapter` param to sync `currentIndex` on external route changes.

#### Scenario: First call initializes side effects
- **WHEN** the first Vue component calls `useChapterNav()`
- **THEN** the composable SHALL set the `initialized` flag to `true` and register all side effects (polling, route param watcher, scroll watcher) exactly once

#### Scenario: Subsequent calls skip initialization
- **WHEN** a second Vue component calls `useChapterNav()` after another component has already called it
- **THEN** the composable SHALL detect that `initialized` is `true` and return the shared reactive state without creating additional polling intervals, watchers, or route param listeners

#### Scenario: No duplicate polling timers
- **WHEN** three components simultaneously use `useChapterNav()` in backend mode
- **THEN** only one polling timer SHALL be active, not three

#### Scenario: Route change syncs currentIndex
- **WHEN** the user presses the browser back button, changing the route from `/s/n/chapter/5` to `/s/n/chapter/3`
- **THEN** the route param watcher SHALL update `currentIndex` to `2` and trigger a re-render of chapter 3

### Requirement: Polling cleanup on component unmount
The `useChapterNav()` composable SHALL use Vue's `onUnmounted` lifecycle hook to clear any active polling intervals (`setInterval` / `setTimeout`) when the component using the composable is unmounted. Shared reactive refs (`currentIndex`, `chapters`, cached content) SHALL NOT be cleared on individual component unmount because the composable uses a singleton pattern — other components may still reference the same shared state. Only polling timers and fetch abort controllers SHALL be cleaned up.

#### Scenario: Polling stops on unmount
- **WHEN** the component using `useChapterNav()` is unmounted
- **THEN** all active polling intervals SHALL be cleared and no further fetch requests SHALL be made

#### Scenario: Shared refs survive component unmount
- **WHEN** a component using `useChapterNav()` is unmounted while another component still references the same composable
- **THEN** the shared `chapters`, `currentIndex`, and cached content refs SHALL retain their current values

### Requirement: No per-chapter content requests during initial load
During the initial story load or story switching, the chapter navigation system SHALL NOT make individual `GET /chapters/:num` requests for chapter content. Individual chapter requests are only permitted during HTTP polling fallback for the last chapter's streaming updates.

#### Scenario: Initial load uses only batch endpoint
- **WHEN** a user opens a story URL and the chapters are loaded for the first time
- **THEN** the browser network log SHALL show zero individual `/chapters/:num` requests for chapter content — only the single batch request `/chapters?include=content`

#### Scenario: HTTP polling only fetches last chapter individually
- **WHEN** WebSocket is disconnected and the HTTP polling fallback activates
- **THEN** each poll cycle SHALL make at most 1 request to `/chapters` (count check) and at most 1 request to `/chapters/:lastNum` (last chapter content) — never requests to multiple individual chapter numbers

### Requirement: First-chapter jump button

The reader header SHALL render a first-chapter jump button immediately left of `← 上一章`. The button SHALL display `⇇` (U+21C7), set `title="第一章"` and `aria-label="第一章"`, and invoke the public `goToFirst()` from `useChapterNav()`, which sets `currentIndex` to `0` through the same FSA/backend branching as `next()` and `previous()`. It SHALL be disabled when `isFirst` is `true` and SHALL NOT render when `chapters.value.length === 0`, gated by `v-if="hasChapters"`.

#### Scenario: First-chapter button jumps to chapter index 0

- **WHEN** the user is on chapter index `5` in a story with 11 chapters and clicks the `⇇` button
- **THEN** `useChapterNav().goToFirst()` SHALL run, `currentIndex` SHALL become `0`, the `chapter:change` hook SHALL fire with `previousIndex: 5` and `currentIndex: 0`, and the chapter content SHALL be re-rendered

#### Scenario: First-chapter button disabled at boundary

- **WHEN** the user is already on chapter index `0`
- **THEN** the `⇇` button SHALL render with `:disabled="isFirst"` resolving to `true`, click events SHALL be ignored by the browser, and `goToFirst()` SHALL NOT be invoked

#### Scenario: First-chapter button hidden before story load

- **WHEN** no story has been selected (the composable's `chapters` ref is empty and `hasChapters` is `false`)
- **THEN** the `⇇` button SHALL NOT render any DOM at all, mirroring the existing previous / next button behaviour

#### Scenario: First-chapter tooltip

- **WHEN** the user hovers the `⇇` button on a viewport where it is visible
- **THEN** the browser SHALL show the native tooltip `第一章` from the `title` attribute

### Requirement: First-chapter button responsive visibility

The first-chapter button SHALL carry the stable CSS class hook `header-btn--boundary` on its root `<button>` so a viewport-scoped media query can hide it without affecting the other icon-only header buttons (`🔄`, `⚙️`). At 767 px or less it SHALL NOT be visible, focusable, or exposed to assistive tech. Resizing from below 768 px to 768 px or wider SHALL restore visibility without remounting `AppHeader`.

#### Scenario: First-chapter button has stable class hook

- **WHEN** inspecting the rendered `⇇` button
- **THEN** the `<button>` element SHALL carry the class `header-btn--boundary` in addition to its existing classes

#### Scenario: First-chapter button hidden on phone-size viewports

- **WHEN** the viewport width is 767 px or less and a story is loaded
- **THEN** the `⇇` button SHALL NOT be visible, focusable, or exposed to assistive tech

### Requirement: Last-chapter jump button

The reader header SHALL render a last-chapter jump button immediately right of `下一章 →`. The button SHALL display `⇉` (U+21C9), set `title="最後一章"` and `aria-label="最後一章"`, and invoke the public `goToLast()` from `useChapterNav()`, which sets `currentIndex` to `chapters.value.length - 1` through the same FSA/backend branching as `next()` and `previous()`. It SHALL be disabled when `isLast` is `true` and SHALL NOT render when `chapters.value.length === 0`.

#### Scenario: Last-chapter button jumps to highest index

- **WHEN** the user is on chapter index `2` in a story with 11 chapters and clicks the `⇉` button
- **THEN** `useChapterNav().goToLast()` SHALL run, `currentIndex` SHALL become `10`, the `chapter:change` hook SHALL fire with `previousIndex: 2` and `currentIndex: 10`, and the chapter content SHALL be re-rendered

#### Scenario: Last-chapter button disabled at boundary

- **WHEN** the user is already on the last chapter (`currentIndex === chapters.value.length - 1`)
- **THEN** the `⇉` button SHALL render with `:disabled="isLast"` resolving to `true` and click events SHALL be ignored

#### Scenario: Last-chapter button hidden before story load

- **WHEN** no story has been selected (`chapters` ref empty)
- **THEN** the `⇉` button SHALL NOT render any DOM, mirroring the existing previous / next button behaviour

#### Scenario: Last-chapter tooltip

- **WHEN** the user hovers the `⇉` button on a viewport where it is visible
- **THEN** the browser SHALL show the native tooltip `最後一章`

### Requirement: Last-chapter button responsive visibility

The last-chapter button SHALL carry the stable CSS class hook `header-btn--boundary` on its root `<button>`. At 767 px or less it SHALL NOT be visible, focusable, or exposed to assistive tech. Resizing from below 768 px to 768 px or wider SHALL restore visibility without remounting `AppHeader`.

#### Scenario: Last-chapter button has stable class hook

- **WHEN** inspecting the rendered `⇉` button
- **THEN** the `<button>` element SHALL carry the class `header-btn--boundary` in addition to its existing classes

#### Scenario: Last-chapter button hidden on phone-size viewports

- **WHEN** the viewport width is 767 px or less and a story is loaded
- **THEN** the `⇉` button SHALL NOT be visible, focusable, or exposed to assistive tech

### Requirement: Boundary jump helpers in useChapterNav

The `useChapterNav()` composable SHALL expose two new public functions, `goToFirst(): void` and `goToLast(): void`. Both SHALL be no-ops when `chapters.value.length === 0`. Both SHALL route through `navigateTo(index)` and SHALL therefore inherit the existing `chapter:change` hook dispatch and `commitContent()` semantics — neither helper SHALL bypass those side-effects by mutating `currentIndex` directly.

#### Scenario: goToFirst is a no-op on empty chapter list

- **WHEN** `chapters.value.length === 0` and `goToFirst()` is invoked
- **THEN** the function SHALL return without dispatching any hook or mutating any reactive ref

#### Scenario: goToLast is a no-op on empty chapter list

- **WHEN** `chapters.value.length === 0` and `goToLast()` is invoked
- **THEN** the function SHALL return without dispatching any hook or mutating any reactive ref

#### Scenario: Single-chapter story disables both boundary buttons

- **WHEN** a story with exactly one chapter is loaded (`chapters.value.length === 1`, `currentIndex.value === 0`)
- **THEN** both `⇇` and `⇉` SHALL render (because `hasChapters` is `true`) and both SHALL be disabled (because `isFirst` and `isLast` are both `true`)
