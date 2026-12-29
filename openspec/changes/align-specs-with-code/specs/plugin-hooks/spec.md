# plugin-hooks

## MODIFIED Requirements

### Requirement: Frontend hook stages

The hook system SHALL define these frontend hook stages: `frontend-render` (tag extractors and renderers), `chapter:render:after` (mutate the final `RenderToken[]`), `chapter:dom:ready` (inspect committed DOM), `chapter:dom:dispose` (release container-keyed state), `chat:send:before` (transform the outgoing message), `story:switch`, `chapter:change`, `notification`, and `action-button:click`. Each stage SHALL pass handlers a well-defined context object.

#### Scenario: Frontend-render stage invocation
- **WHEN** the frontend `md-renderer` processes chapter content for display
- **THEN** the hook system SHALL invoke all `frontend-render` handlers to register tag extractors and renderers before the rendering pipeline executes

#### Scenario: Notification stage invocation
- **WHEN** the frontend receives a WebSocket event that warrants user notification (e.g., `'chat:done'`, `'chat:error'`)
- **THEN** the hook system SHALL invoke all `notification` handlers in priority order, passing a context object containing `event` (string event type), `data` (event payload), and `notify` (the notification composable's notify function)

#### Scenario: Action-button:click stage invocation
- **WHEN** the user clicks a plugin-contributed button in `PluginActionBar` whose owning plugin is `state` and whose `buttonId` is `recompute-state`
- **THEN** the dispatcher SHALL invoke only handlers registered by the `state` plugin for the `action-button:click` stage, in priority order, passing a context with `buttonId: "recompute-state"`, `pluginName: "state"`, `series`, `name`, `storyDir`, `lastChapterIndex`, and the curried helpers `runPluginPrompt`, `notify`, `reload`
- **AND** the curried helper functions SHALL be `runPluginPrompt(promptFile, opts?)`, `notify(input)`, and `reload()`

#### Scenario: Action-button:click handlers are filtered by owning plugin
- **WHEN** plugin A and plugin B both register `action-button:click` handlers and the user clicks a button owned by plugin A
- **THEN** the dispatcher SHALL invoke plugin A's handlers and SHALL NOT invoke plugin B's handlers, regardless of whether plugin B's handler internally checks `buttonId`

#### Scenario: Action-button:click awaits async handlers
- **WHEN** an `action-button:click` handler returns a promise
- **THEN** the dispatcher SHALL await every handler's promise (in priority order) and the bar's qualified `pendingKey` (`${pluginName}:${buttonId}`) SHALL stay set until the aggregate dispatch settles

#### Scenario: Action-button:click default error notification
- **WHEN** an `action-button:click` handler rejects without itself emitting a notification
- **THEN** the dispatcher SHALL emit a default error toast via the notification system that contains `<plugin name>:<button id>` and the error message, and SHALL still resolve the dispatch (no unhandled rejection)

#### Scenario: chapter:render:after stage invocation
- **WHEN** `useMarkdownRenderer.renderChapter()` has finished markdown parsing, DOMPurify sanitization, and placeholder reinjection
- **THEN** it SHALL dispatch `chapter:render:after` once per chapter render with the final `RenderToken[]` passed by reference, so handlers may mutate it in place to add, remove, or decorate tokens, for every chapter (not just the last)

#### Scenario: chapter:dom:ready stage invocation
- **WHEN** Vue commits a chapter's `v-html` token render to the live DOM
- **THEN** the hook SHALL dispatch once on mount and on every subsequent render commit (e.g. when `tokens` change or `renderEpoch` bumps) for every chapter, passing `container` (the chapter's root `HTMLElement`, e.g. `div.chapter-content`), `tokens` (the same `RenderToken[]` passed through `chapter:render:after`), `rawMarkdown` (the original chapter string), and `chapterIndex` (zero-based)
- **AND** the stage SHALL be the canonical entry point for inspecting, measuring, or annotating live DOM nodes (`Range` construction, `IntersectionObserver` attachment, computed-style reads) and MUST NOT be used for content mutation that would re-trigger a render commit cycle

#### Scenario: chapter:dom:dispose stage invocation
- **WHEN** a `ChapterContent` instance is about to unmount (route navigation, story switch, or component teardown)
- **THEN** the hook SHALL dispatch with `container` (the same `HTMLElement` previously passed via `chapter:dom:ready`) and `chapterIndex`, so plugins release container-keyed references (e.g. `Range` objects registered against `Highlight` instances) and prevent detached-DOM leaks across long sessions

#### Scenario: chat:send:before dispatch timing
- **WHEN** `useChatApi.sendMessage()` or `useChatApi.resendMessage()` sends a chat message
- **THEN** the hook SHALL dispatch strictly before the WebSocket `chat:send`/`chat:resend` message is sent or, on the fallback path, before the HTTP POST body is serialised

#### Scenario: story:switch stage invocation
- **WHEN** the active story changes
- **THEN** the hook SHALL dispatch from `useChapterNav.loadFromBackend()` after the new story's metadata is committed to module state but before chapter content is displayed, so plugins can reset or initialise per-story state

#### Scenario: chapter:change stage invocation
- **WHEN** the currently displayed chapter index changes
- **THEN** the hook SHALL dispatch from `useChapterNav.navigateTo()`, `reloadToLast()`, and the route-watcher branches inside `initRouteSync()`, and SHALL also dispatch once during initial story load with `previousIndex: null`
