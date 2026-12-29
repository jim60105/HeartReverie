# plugin-hooks

## MODIFIED Requirements

### Requirement: Frontend hook stages

The hook system SHALL define these frontend hook stages: `frontend-render` (tag extractors and renderers), `chapter:render:after` (mutate the final `RenderToken[]`), `chapter:dom:ready` (inspect committed DOM), `chapter:dom:dispose` (release container-keyed state), `chat:send:before` (transform the outgoing message), `story:switch`, `chapter:change`, `notification`, `action-button:click`, and `hook-inspector:report`. Each stage SHALL pass handlers a well-defined context object.

#### Scenario: Frontend-render stage invocation
- **WHEN** `useMarkdownRenderer.renderChapter()` processes chapter content for display
- **THEN** the hook system SHALL invoke all `frontend-render` handlers, which replace their tags in `text` with placeholders, before it applies `displayStripTags` and parses the markdown

#### Scenario: Notification stage invocation
- **WHEN** the frontend receives a WebSocket event that warrants user notification (e.g., `'chat:done'`, `'chat:error'`)
- **THEN** the hook system SHALL invoke all `notification` handlers in priority order, passing a context object containing `event` (string event type), `data` (`{ id }` of the request over the WebSocket, an empty object over HTTP), and `notify` (the notification composable's notify function)

#### Scenario: Action-button:click stage invocation
- **WHEN** the user clicks a plugin-contributed button in `PluginActionBar` whose owning plugin is `state` and whose `buttonId` is `recompute-state`
- **THEN** the dispatcher SHALL invoke only handlers registered by the `state` plugin for the `action-button:click` stage, in priority order, passing a context with `buttonId: "recompute-state"`, `pluginName: "state"`, `series`, `name`, `storyDir`, `lastChapterIndex`, and the curried helpers `runPluginPrompt`, `notify`, `reload`, `getChatInputText`
- **AND** the curried helper functions SHALL be `runPluginPrompt(promptFile, opts?)`, `notify(input)`, `reload()`, and `getChatInputText()`

#### Scenario: Action-button:click handlers are filtered by owning plugin
- **WHEN** plugin A and plugin B both register `action-button:click` handlers and the user clicks a button owned by plugin A
- **THEN** the dispatcher SHALL invoke plugin A's handlers and SHALL NOT invoke plugin B's handlers, regardless of whether plugin B's handler internally checks `buttonId`

#### Scenario: Action-button:click awaits async handlers
- **WHEN** an `action-button:click` handler returns a promise
- **THEN** the dispatcher SHALL await every handler's promise (in priority order) and the bar's qualified `pendingKey` (`${pluginName}:${buttonId}`) SHALL stay set until the aggregate dispatch settles

#### Scenario: Action-button:click default error notification
- **WHEN** an `action-button:click` handler throws or rejects, whether or not it has emitted a notification itself
- **THEN** the dispatcher SHALL emit a default error toast via the notification system that contains `<plugin name>:<button id>` and the error message, and SHALL still resolve the dispatch (no unhandled rejection)

#### Scenario: chapter:render:after stage invocation
- **WHEN** `useMarkdownRenderer.renderChapter()` has finished markdown parsing, DOMPurify sanitization, and placeholder reinjection
- **THEN** it SHALL dispatch `chapter:render:after` once per chapter render with the final `RenderToken[]` passed by reference, so handlers may mutate it in place to add, remove, or decorate tokens, for every chapter (not just the last)

#### Scenario: chapter:dom:ready stage invocation
- **WHEN** Vue commits a chapter's `v-html` token render to the live DOM
- **THEN** the hook SHALL dispatch once on mount and on every subsequent render commit (e.g. when `tokens` change or `renderEpoch` bumps) for every chapter, passing `container` (the chapter's root `HTMLElement`, e.g. `div.chapter-content`), `tokens` (the same `RenderToken[]` passed through `chapter:render:after`), `rawMarkdown` (the original chapter string), and `chapterIndex` (zero-based)
- **AND** the stage SHALL be the canonical entry point for inspecting, measuring, or annotating live DOM nodes (`Range` construction, `IntersectionObserver` attachment, computed-style reads) and MUST NOT be used for content mutation that would re-trigger a render commit cycle

#### Scenario: chapter:dom:dispose stage invocation
- **WHEN** a `ChapterContent` instance is about to unmount (for example when the user leaves the reading page or opens an empty chapter; moving between chapters with content reuses the instance)
- **THEN** the hook SHALL dispatch with `container` (the same `HTMLElement` previously passed via `chapter:dom:ready`) and `chapterIndex`, so plugins release container-keyed references (e.g. `Range` objects registered against `Highlight` instances) and prevent detached-DOM leaks across long sessions

#### Scenario: chat:send:before dispatch timing
- **WHEN** `useChatApi.sendMessage()` or `useChatApi.resendMessage()` sends a chat message
- **THEN** the hook SHALL dispatch strictly before the WebSocket `chat:send`/`chat:resend` message is sent or, on the fallback path, before the HTTP POST body is serialised

#### Scenario: story:switch stage invocation
- **WHEN** the active story changes
- **THEN** the hook SHALL dispatch from `useChapterNav.loadFromBackend()` after the new story's metadata is committed to module state but before chapter content is displayed, so plugins can reset or initialise per-story state

#### Scenario: chapter:change stage invocation
- **WHEN** the reader moves to another chapter, through navigation, the chapter in the route, a reload to the last chapter, a refresh after an edit, or a jump to a new last chapter
- **THEN** the hook SHALL dispatch from the site in `useChapterNav` that makes the move
- **AND** it SHALL dispatch once with `previousIndex: null` after each `story:switch`

### Requirement: chapter:change hook context and dispatch

The `chapter:change` stage SHALL pass `{ previousIndex: number | null, index: number, chapter: number, series: string, story: string }`, where `previousIndex` is `null` on the dispatch after `story:switch`. It SHALL dispatch from exactly one canonical site per transition: `navigateTo()`, `reloadToLast()`, `refreshAfterEdit()`, the chapter-param watcher, polling or `chapters:updated` on a new last chapter, and `loadFromBackend()` after `story:switch`. Handler return values SHALL be ignored.

#### Scenario: Navigate next
- **WHEN** `next()` is called while `currentIndex === 2` for `series/story`
- **THEN** the hook SHALL dispatch with `previousIndex: 2, index: 3, chapter, series, story`, where `index` is zero-based and `chapter` is the `ChapterData.number` of the new chapter (typically `index + 1`)

#### Scenario: Initial load after story:switch
- **WHEN** `loadFromBackend("s", "st")` has just dispatched `story:switch` and committed the initial chapter index
- **THEN** the hook SHALL dispatch exactly once with `previousIndex: null` and the initial `index`

#### Scenario: No-op navigation does not fire
- **WHEN** a route watcher triggers with a chapter param equal to the current `currentIndex + 1`
- **THEN** the `chapter:change` hook SHALL NOT be dispatched

### Requirement: Notification hook context

The `notification` frontend stage SHALL pass `{ event: string, data: Record<string, unknown>, notify: (options: NotifyOptions) => string }`, where `event` is the type of the WebSocket event, also on the HTTP path. Handlers SHALL emit notifications by calling `context.notify()`; the dispatcher itself SHALL NOT emit any notification. Core code SHALL dispatch the stage for WebSocket and HTTP-fallback completions; plugins SHALL only register handlers.

#### Scenario: Plugin receives notify function in context
- **WHEN** a `notification` hook handler is invoked
- **THEN** the context SHALL contain a callable `notify` function with the same signature as `useNotification().notify`

#### Scenario: Core code owns dispatch across transport paths
- **WHEN** a WebSocket `chat:done`/`chat:error` event arrives or an HTTP fallback chat completes
- **THEN** core application code (e.g. `useChatApi.ts`) SHALL dispatch `notification` via `frontendHooks.dispatch('notification', ctx)`, and plugins SHALL only call `register('notification', handler)` and `ctx.notify(...)`, never dispatching the hook themselves

#### Scenario: Multiple plugins can emit different notifications
- **WHEN** two plugins both have `notification` handlers for the same event
- **THEN** each plugin can independently call `context.notify()` with different options, resulting in multiple notifications

#### Scenario: Notification dispatched on HTTP fallback completion
- **WHEN** a chat request completes via the HTTP fallback path (not WebSocket)
- **THEN** the core code SHALL dispatch the `notification` hook with `event: 'chat:done'` as on the WebSocket path, but with an empty `data` object, because an HTTP request has no `id`
