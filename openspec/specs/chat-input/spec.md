# Chat Input

## Purpose

Frontend chat input UI for submitting user messages to the story writer backend.

## Requirements

### Requirement: Input UI

The reader frontend SHALL render a `ChatInput.vue` below the story content with a textarea bound via `v-model` to a reactive ref and a submit button, scrolling naturally with no sticky or fixed positioning. It SHALL accept configuration props (e.g., `series`, `storyName`) and emit events rather than accepting callbacks. It SHALL render only in backend mode on the last chapter (or when the story has zero chapters) and SHALL re-evaluate reactively within the same Vue tick.

#### Scenario: Input area placement on the last chapter
- **WHEN** the reader page is loaded with a story selected AND the user is positioned on the last chapter
- **THEN** the `ChatInput.vue` component SHALL render a textarea and submit button below the story content, scrolling naturally with the page

#### Scenario: Input area hidden on non-last chapters
- **WHEN** the reader page is loaded with a multi-chapter story selected AND the user is positioned on any chapter that is not the last
- **THEN** the chat input SHALL NOT be rendered

#### Scenario: Input area without story
- **WHEN** no story is selected or loaded
- **THEN** the chat input component SHALL be hidden or disabled via Vue directive

#### Scenario: Backend-mode entry from cold start

- **WHEN** `MainLayout.vue` mounts while no story is loaded (no backend context, e.g. on application boot or on a non-reading route) and the user subsequently triggers a backend story load (via the story-selector, deeplink, or programmatic API)
- **THEN** the chat input SHALL become visible as soon as the load completes on the last chapter of the loaded story, without requiring a page reload
- **AND** the visibility predicate's subscription to `series` / `story` / `isBackendMode` SHALL be established at predicate-definition time so that the cold-start transition propagates reactively

#### Scenario: Direct `loadFromBackend` from non-reading surfaces

- **WHEN** a UI surface (e.g. `StorySelector.vue`) calls `loadFromBackend(series, story, undefined, { syncRoute: false })` directly, without driving a Vue Router transition
- **THEN** any already-mounted consumer of the chat-input visibility predicate SHALL re-evaluate and the chat input SHALL render correctly for the post-load state, without requiring a page reload

#### Scenario: Single-chapter story selected via story-selector

- **WHEN** the user opens the story-selector (top-left `<details>` element) while viewing any other story and chooses a story whose chapter count is exactly one
- **THEN** the chat input SHALL be visible after the in-app navigation completes, without requiring a page reload (F5)
- **AND** no transient render between the click and the destination state SHALL render the page with `chapters.length === 1` but the chat input hidden

#### Scenario: Multi-chapter story, header `goToLast` button (B1 — MainLayout mounted before backend mode)

- **GIVEN** `MainLayout.vue` mounted before any backend story was loaded (the chat-input visibility predicate first evaluated with `isBackendMode === false` and short-circuited before reading `isLastChapter` / `chapters`)
- **WHEN** the user subsequently loads a multi-chapter story via the selector, lands on a non-last chapter, and clicks the header `goToLast` (`⇉`) control
- **THEN** the chat input SHALL be visible after the navigation completes, without requiring a page reload (F5)
- **AND** the visibility predicate SHALL have re-evaluated reactively when backend mode was entered, establishing the subscription to `isLastChapter` and `chapters`

#### Scenario: Multi-chapter story, header `goToLast` button (B2 — direct deeplink entry)

- **GIVEN** the page is loaded via deeplink onto chapter 1 of a multi-chapter story (so backend mode is `true` from first paint)
- **WHEN** the user clicks the header `goToLast` (`⇉`) control
- **THEN** the chat input SHALL be visible synchronously after the chapter index updates, without requiring a page reload (F5)

#### Scenario: Navigate away from the last chapter hides the chat input

- **WHEN** the user is positioned on the last chapter (chat input visible) and navigates to any earlier chapter via header controls, keyboard shortcuts, or browser back/forward
- **THEN** the chat input SHALL be hidden after the navigation completes, without requiring a page reload (F5)

#### Scenario: New-story creation flow remains unblocked

- **WHEN** the reader enters backend mode against a series/story whose loaded chapter list is empty (new-story creation flow)
- **THEN** the chat input SHALL be rendered, consistent with the pre-existing behavior that uses the chat input as the first-chapter creation surface

### Requirement: Submit behavior

`ChatInput.vue` SHALL emit a `send` event on submit; the parent or a `useChatApi()` composable SHALL perform the API call. With WebSocket active it SHALL send `{ type: "chat:send", id, series, story, message }` and stream `chat:delta` into `streamingContent`; otherwise it SHALL `POST /api/stories/:series/:name/chat` with `X-Passphrase`. `isLoading` SHALL disable inputs and swap Send for Stop, success SHALL emit `sent`, and errors SHALL show a generic message.

#### Scenario: Successful message submission via WebSocket
- **WHEN** the user types a message, clicks submit, and WebSocket is connected
- **THEN** the composable SHALL send `{ type: "chat:send", id, series, story, message }` over WebSocket, receive streaming `chat:delta` messages updating the reactive `streamingContent` ref, and emit a `sent` event after receiving `chat:done`

#### Scenario: Successful message submission via HTTP fallback
- **WHEN** the user types a message, clicks submit, and WebSocket is disconnected
- **THEN** the composable SHALL POST to the chat endpoint with the `X-Passphrase` header, the component's `isLoading` ref SHALL disable inputs, and a `sent` event SHALL be emitted after a successful response

#### Scenario: Message retained after successful send
- **WHEN** a chat request completes successfully (via either channel)
- **THEN** the textarea's `v-model` bound ref SHALL retain the user's message text

#### Scenario: Input disabled during request
- **WHEN** a chat request is in progress (component's `isLoading` ref is `true`)
- **THEN** the textarea and resend button SHALL be disabled, the Send button SHALL be replaced by a Stop button, and a loading indicator SHALL be visible

#### Scenario: Stop button replaces Send during generation
- **WHEN** a chat request is in progress (`isLoading` is `true`)
- **THEN** the Send button SHALL be hidden and a Stop button (labeled "⏹ 停止") SHALL be displayed in its place

#### Scenario: Stop button aborts active generation
- **WHEN** the user clicks the Stop button during an active WebSocket generation
- **THEN** the composable's `abortCurrentRequest()` method SHALL be called, a `chat:abort` message SHALL be sent over WebSocket, and the UI SHALL return to the idle state after receiving `chat:aborted`

#### Scenario: Stop button aborts HTTP generation
- **WHEN** the user clicks the Stop button during an active HTTP chat request
- **THEN** the composable's `abortCurrentRequest()` method SHALL abort the HTTP fetch via `AbortController.abort()`, and the UI SHALL return to the idle state

#### Scenario: Error during WebSocket submission shows generic message
- **WHEN** the server sends `{ type: "chat:error", id, detail }` over WebSocket
- **THEN** the component SHALL display a generic, user-friendly error message via a reactive `errorMessage` ref, followed by the `detail` as the requirement "Reason of a failed chat request" says
- **AND** the requirement "Reason of a template error" SHALL apply when the message carries a `ventoError`

#### Scenario: Error during HTTP submission shows generic message
- **WHEN** the chat HTTP API returns an error (e.g., HTTP 500)
- **THEN** the component SHALL display a generic, user-friendly error message via a reactive `errorMessage` ref, followed by the `detail` of the response as the requirement "Reason of a failed chat request" says
- **AND** the requirement "Reason of a template error" SHALL apply when the response describes a template error

#### Scenario: Network error shows generic message
- **WHEN** a network error occurs during the chat request (either channel)
- **THEN** the component SHALL display a generic error message (e.g., "無法連線伺服器") via a reactive ref and SHALL NOT display technical error details

#### Scenario: Resend via WebSocket
- **WHEN** the user clicks the resend button and WebSocket is connected
- **THEN** the composable SHALL send `{ type: "chat:resend", id, series, story, message }` over WebSocket and process the streaming response identically to `chat:send`

#### Scenario: Resend via HTTP fallback with passphrase header
- **WHEN** the user clicks the resend button and WebSocket is disconnected
- **THEN** the component SHALL emit a `resend` event, and the API composable SHALL send one `POST` request to `/api/stories/:series/:name/chat/resend` with the `X-Passphrase` header

#### Scenario: Empty message prevention
- **WHEN** the user clicks submit with an empty or whitespace-only message
- **THEN** the component SHALL NOT emit a `send` event and SHALL indicate that a message is required

### Requirement: Append text to chat input programmatically

The `ChatInput.vue` component SHALL expose `appendText(text: string)` via `defineExpose()` or a writable reactive model. A newline (`\n`) SHALL be prepended when the textarea already has content; an empty textarea receives the text directly. Plugins (e.g., options-panel) SHALL interact via Vue `provide`/`inject` or a template ref, replacing the former `appendToInput` module import.

#### Scenario: Appending to an empty textarea
- **WHEN** the chat textarea is empty and `appendText("走向藥妝店")` is called on the component
- **THEN** the textarea's `v-model` bound ref SHALL become `走向藥妝店` (no leading newline)

#### Scenario: Appending to a textarea with existing content
- **WHEN** the chat textarea contains `先回家` and `appendText("走向藥妝店")` is called
- **THEN** the textarea's `v-model` bound ref SHALL become `先回家\n走向藥妝店`

#### Scenario: Component not mounted
- **WHEN** `appendText(text)` is called but the `ChatInput.vue` component is not mounted
- **THEN** the operation SHALL do nothing and SHALL NOT throw an error

### Requirement: Enter key submits message

When the user presses Enter (without Shift) in the chat textarea, the component SHALL prevent the default newline insertion and trigger the same submit action as clicking the send button. This SHALL be implemented via a Vue `@keydown.enter.exact.prevent` event binding on the textarea.

#### Scenario: Enter submits message
- **WHEN** the user presses Enter without holding Shift in the chat textarea
- **THEN** the component SHALL prevent the default behavior via the Vue event modifier and invoke the send action

#### Scenario: Enter on empty textarea
- **WHEN** the user presses Enter without holding Shift and the textarea is empty or whitespace-only
- **THEN** the send action's empty-message validation SHALL execute (displaying an error) and no newline SHALL be inserted

### Requirement: Shift+Enter inserts newline

When the user presses Shift+Enter in the chat textarea, the component SHALL allow the default browser behavior, inserting a newline character into the textarea without triggering a submit.

#### Scenario: Shift+Enter inserts newline
- **WHEN** the user presses Shift+Enter in the chat textarea
- **THEN** the browser's default behavior SHALL occur, inserting a newline into the textarea content

### Requirement: Vue component event contract
The `ChatInput.vue` component SHALL define typed emits using `defineEmits<{ send: [message: string]; resend: [message: string]; sent: [] }>()`. Parent components SHALL listen for these events to orchestrate API calls and chapter reloading, replacing the former callback injection pattern.

#### Scenario: Parent receives typed events
- **WHEN** the user clicks the send button with a valid message
- **THEN** the component SHALL emit a typed `send` event with the message string, and the parent component SHALL receive it via `@send="handleSend"`

### Requirement: API logic in composable
All API calls (WebSocket messages, POST requests for chat, resend and continue) SHALL live in a `useChatApi()` composable, keeping `ChatInput.vue` UI-only. It SHALL take the connection from shared `useWebSocket` and fall back to HTTP with auth headers from the shared auth composable. `abortCurrentRequest()` SHALL send `{ type: "chat:abort", id }` over WebSocket or call `AbortController.abort()` on HTTP, coordinated by module-level request-ID and `AbortController` state.

#### Scenario: Component does not call fetch or WebSocket directly
- **WHEN** inspecting the `ChatInput.vue` component source
- **THEN** no direct `fetch()`, `XMLHttpRequest`, or `WebSocket.send()` calls SHALL exist within the component; all API interactions SHALL be delegated to a composable or service layer

#### Scenario: Composable uses WebSocket when available
- **WHEN** `useChatApi()` is initialized and a WebSocket connection is active
- **THEN** the composable SHALL route chat send/resend through the WebSocket channel instead of HTTP

#### Scenario: Composable falls back to HTTP when WebSocket unavailable
- **WHEN** `useChatApi()` is initialized and no WebSocket connection is active
- **THEN** the composable SHALL use the existing HTTP endpoints for chat send/resend

#### Scenario: Composable exposes abort method
- **WHEN** `useChatApi()` is initialized
- **THEN** the composable SHALL return an `abortCurrentRequest()` method that the component can call to abort the active generation

#### Scenario: Abort via WebSocket sends abort message
- **WHEN** `abortCurrentRequest()` is called while a WebSocket generation is active
- **THEN** the composable SHALL send `{ type: "chat:abort", id }` over the WebSocket connection using the tracked request ID

#### Scenario: Abort via HTTP cancels fetch
- **WHEN** `abortCurrentRequest()` is called while an HTTP chat request is active
- **THEN** the composable SHALL call `abort()` on the HTTP `AbortController`, the fetch SHALL throw an `AbortError`, and the composable SHALL handle it silently without displaying an error message

#### Scenario: Abort when idle is no-op
- **WHEN** `abortCurrentRequest()` is called but no generation is active
- **THEN** the method SHALL return without side effects

### Requirement: Persist input text via sessionStorage

`ChatInput.vue` SHALL persist its textarea content in `sessionStorage` under the story-scoped key `"heartreverie:chat-input:<series>:<story>"`. It SHALL save the text immediately before emitting `send` or `resend`, and on initialization SHALL populate its reactive ref from the stored value or default to an empty string. All access SHALL be wrapped in try/catch, falling back to an empty string on read and failing silently on write.

#### Scenario: Text saved on send
- **WHEN** the user clicks the send button with a non-empty message
- **THEN** the component SHALL write the textarea content to `sessionStorage.setItem("heartreverie:chat-input:<series>:<story>", text)` before emitting the `send` event

#### Scenario: Text saved on resend
- **WHEN** the user clicks the resend button with a non-empty message
- **THEN** the component SHALL write the textarea content to `sessionStorage.setItem("heartreverie:chat-input:<series>:<story>", text)` before emitting the `resend` event

#### Scenario: Text restored on component mount
- **WHEN** the `ChatInput.vue` component is initialized (mounted or re-mounted)
- **THEN** the component SHALL read `sessionStorage.getItem("heartreverie:chat-input:<series>:<story>")` and set the textarea's reactive ref to the stored value
- **AND** the read SHALL occur during component initialization in `<script setup>`

#### Scenario: No stored value on first mount
- **WHEN** the component is initialized and `sessionStorage.getItem(...)` returns `null`
- **THEN** the textarea's reactive ref SHALL default to an empty string

#### Scenario: Text survives component remount
- **WHEN** the user types a message, sends it, and the component is destroyed then recreated (e.g., due to chapter navigation toggling `v-if`)
- **THEN** the recreated component SHALL display the previously sent message text in the textarea

#### Scenario: Storage isolated per story
- **WHEN** the user sends "hello" in story A, then navigates to story B
- **THEN** story B's chat input SHALL NOT display "hello"; it SHALL display story B's own persisted value or an empty string

#### Scenario: Storage unavailable
- **WHEN** sessionStorage is unavailable or throws an error (e.g., private browsing restrictions)
- **THEN** the component SHALL render normally with an empty textarea and SHALL NOT throw or display an error

### Requirement: Continue button on the chat input

`ChatInput.vue` SHALL render a "Continue" (繼續) button alongside Send / Resend / Stop whenever a story is selected, disabled when the `disabled` prop, `isLoading`, a zero `chapterCount`, or `latestChapterIsEmpty` (from `useChapterNav()`) is `true`. Clicking it SHALL call `useChatApi().continueLastChapter(series, story)` once without clearing the textarea, sharing Send's `streamingContent`/`errorMessage`; while loading, Stop SHALL replace Continue and Send and call `abortCurrentRequest()`.

#### Scenario: Continue button hidden conditions

- **GIVEN** a reader page where no story is selected
- **WHEN** the user views the page
- **THEN** the chat input is hidden (existing behaviour); the Continue button is therefore not rendered

#### Scenario: Continue button disabled when no chapters

- **GIVEN** a story is selected but the story directory has zero chapter files
- **WHEN** the chat input renders
- **THEN** the Continue button SHALL be visible and SHALL have its native `disabled` attribute set to `true`

#### Scenario: Continue button disabled when latest chapter is empty

- **GIVEN** a story whose latest `NNN.md` file exists but contains only whitespace
- **WHEN** the chat input renders
- **THEN** the Continue button SHALL be visible and disabled, with the same opacity / cursor styling as other disabled chat buttons

#### Scenario: Continue button disabled while another generation is active

- **GIVEN** a chat send / resend / continue is currently in flight (`isLoading.value === true`)
- **WHEN** the chat input renders
- **THEN** the Continue button SHALL be disabled, the Send button SHALL be hidden and replaced by the Stop button, and the Resend button SHALL also be disabled (existing behaviour)

#### Scenario: Click invokes continueLastChapter

- **GIVEN** a story is selected, the chapter list is non-empty, the latest chapter has content, and no generation is active
- **WHEN** the user clicks the Continue button
- **THEN** the component SHALL call `useChatApi().continueLastChapter(series, story)` exactly once with the currently-loaded series and story names; SHALL NOT clear or modify the textarea; SHALL transition to `isLoading === true`; AND SHALL begin updating `streamingContent` from the streaming response

#### Scenario: Streaming preview shows continuation deltas

- **GIVEN** a continue request that streams three content deltas
- **WHEN** the deltas arrive
- **THEN** the existing `streamingContent` ref SHALL accumulate exactly the three deltas (in order), and the streaming preview block SHALL render them under the input card identically to the send flow

#### Scenario: Stop button aborts continue

- **GIVEN** a continue request is in flight (`isLoading.value === true`)
- **WHEN** the user clicks the Stop button
- **THEN** `abortCurrentRequest()` SHALL be invoked, dispatching `chat:abort` over WebSocket (or aborting the HTTP `AbortController` on fallback), AND the UI SHALL return to the idle state on receipt of `chat:aborted` (or HTTP 499)

### Requirement: useChatApi exposes continueLastChapter

`useChatApi()` in `reader-src/src/composables/useChatApi.ts` SHALL export `continueLastChapter(series: string, story: string): Promise<boolean>`, reusing the existing `isLoading`, `streamingContent`, and `errorMessage` refs. With an authenticated WebSocket it SHALL send `{ type: "chat:continue", id, series, story }`; otherwise it SHALL `POST /api/stories/:series/:name/chat/continue` with `useAuth().getAuthHeaders()` and a fresh `AbortController` in `httpAbortController`.

#### Scenario: WS path sends chat:continue envelope

- **GIVEN** WebSocket is connected and authenticated
- **WHEN** `continueLastChapter("s1", "n1")` is invoked
- **THEN** the composable SHALL emit exactly one `{ type: "chat:continue", id: <uuid>, series: "s1", story: "n1" }` over the WebSocket, and SHALL NOT issue any HTTP request
- **AND** the WebSocket branch SHALL be selected only under `useWebSocket().isConnected.value && useWebSocket().isAuthenticated.value`

#### Scenario: HTTP fallback POSTs to /chat/continue

- **GIVEN** WebSocket is disconnected
- **WHEN** `continueLastChapter("s1", "n1")` is invoked
- **THEN** the composable SHALL `POST` to `/api/stories/s1/n1/chat/continue` with the auth headers from `useAuth().getAuthHeaders()` and SHALL set `signal` on the fetch to a fresh `AbortController.signal`

#### Scenario: Streaming deltas update streamingContent

- **GIVEN** an in-flight continue request over WebSocket
- **WHEN** the server emits `{ type: "chat:delta", id, content: "看見店員微笑。" }`
- **THEN** the shared `streamingContent` ref SHALL be appended with exactly `"看見店員微笑。"`

#### Scenario: Continue refuses while a generation is loading

- **GIVEN** `isLoading.value === true`
- **WHEN** `continueLastChapter("s1", "n1")` is invoked
- **THEN** it SHALL resolve `false`, set `errorMessage` to a generic message, and issue no WebSocket or HTTP request
- **AND** the `isLoading`, `streamingContent`, and `errorMessage` refs SHALL be the same module-scoped refs already shared by `sendMessage()` and `resendMessage()`

#### Scenario: chat:send:before is not dispatched for continue

- **WHEN** `continueLastChapter("s1", "n1")` runs
- **THEN** `frontendHooks.dispatch("chat:send:before", …)` SHALL NOT be called and plugins relying on it SHALL not run

### Requirement: continueLastChapter result handling

On success (`chat:done` or HTTP 200) `continueLastChapter` SHALL call `useUsage().pushRecord(usage)` with the returned record, or `useUsage().load(series, story)` when the response omits `usage`, and resolve `true`. On error it SHALL set `errorMessage` as the requirement "Reason of a failed chat request" says, dispatch a `notification` frontend hook shaped like the send path, and resolve `false`; on abort it SHALL resolve `false` without setting `errorMessage`.

#### Scenario: Error surfaces generic message

- **GIVEN** a continue request that fails with `chat:error` (or HTTP 502)
- **WHEN** the failure arrives
- **THEN** `errorMessage.value` SHALL start with a generic Traditional-Chinese message, e.g. `"續寫失敗"`, followed by the reason that the server has sent; the function SHALL resolve `false`; AND `isLoading.value` SHALL be `false`
- **AND** the handler SHALL dispatch `frontendHooks.dispatch("notification", { event: "chat:error", … })` with the same shape as the send path

#### Scenario: Abort resolves false without error message

- **GIVEN** an in-flight continue request
- **WHEN** `chat:aborted` arrives (or HTTP 499 / `AbortError` is thrown)
- **THEN** `continueLastChapter` SHALL resolve `false` and SHALL NOT set `errorMessage`

### Requirement: Chapter list composable exposes continue gating refs

The chapter list composable (`useChapterNav()` in `reader-src/src/composables/useChapterNav.ts`, or equivalent) SHALL expose `chapterCount: Ref<number>` (known chapter files) and `latestChapterIsEmpty: Ref<boolean>` (mirroring the backend `executeContinue()` refusal condition, and `false` when `chapterCount === 0`) for the Continue button without re-fetching. Both SHALL update reactively on any chapter-list refresh, with no new fetch since chapter text is already in scope.

#### Scenario: Refs reflect zero chapters

- **GIVEN** a freshly created story directory with no `NNN.md` files
- **WHEN** the composable initialises and finishes its first chapter list load
- **THEN** `chapterCount.value === 0` AND `latestChapterIsEmpty.value === false`

#### Scenario: Refs reflect a non-empty latest chapter

- **GIVEN** a story whose latest chapter contains the prose `"他走進店裡。"`
- **WHEN** the composable's chapter list reflects the on-disk state
- **THEN** `chapterCount.value > 0` AND `latestChapterIsEmpty.value === false`

#### Scenario: Refs reflect a chapter with only `<user_message>` (no prose)

- **GIVEN** a story whose latest chapter contains `<user_message>探索藥妝店</user_message>\n\n` followed by no prose
- **WHEN** the composable's chapter list reflects the on-disk state
- **THEN** `chapterCount.value > 0` AND `latestChapterIsEmpty.value === false` (continue is allowed because `userMessageText` is non-empty)

#### Scenario: Refs reflect an empty latest chapter

- **GIVEN** a story whose latest chapter file is whitespace-only OR contains only stripped-away plugin tags (no `<user_message>` body and no prose)
- **WHEN** the composable's chapter list reflects the on-disk state
- **THEN** `chapterCount.value > 0` AND `latestChapterIsEmpty.value === true`

#### Scenario: latestChapterIsEmpty mirrors backend continue refusal

- **GIVEN** the loaded latest chapter text
- **WHEN** `latestChapterIsEmpty` is computed
- **THEN** it SHALL run a client-side equivalent of `parseChapterForContinue()` and be `true` only when both `userMessageText.trim() === ""` and `assistantPrefill.trim() === ""`
- **AND** both refs SHALL update on poll, manual reload, and post-`chat:done` reconciliation
- **AND** aligning with backend semantics SHALL avoid the silent UX bug where the button enables but the backend refuses with `no-content`

### Requirement: Chat textarea auto-resizes on paste and on stored-draft restore

The `ChatInput.vue` textarea (`textarea.chat-textarea`) SHALL resize to its content only on discrete content-replacement events: restoring a `sessionStorage` draft on mount, paste, and `appendText()`, never per keystroke. It SHALL never shrink below a three-text-line floor. Paste detection SHALL listen to both native `paste` and `input` events whose `InputEvent.inputType === "insertFromPaste"`, converging into one `requestAnimationFrame`-batched recompute.

#### Scenario: Long persisted draft is fully visible on mount

- **WHEN** `ChatInput.vue` mounts in a `(series, story)` whose `sessionStorage` key holds a 20-line draft
- **THEN** after the persisted text is restored, the textarea's measured `clientHeight` SHALL be tall enough to render every line of the draft without internal scrolling, and SHALL be at least the three-line floor

#### Scenario: Multi-line paste expands the textarea

- **WHEN** the user pastes a clipboard payload containing 15 newline-separated lines into the chat textarea
- **THEN** after the next animation frame the textarea's `clientHeight` SHALL be at least the three-line floor AND large enough to render all 15 lines without internal scrolling

#### Scenario: Programmatic appendText triggers growth

- **WHEN** the parent calls the exposed `appendText("…20-line block…")` method
- **THEN** after the next animation frame the textarea's `clientHeight` SHALL grow to accommodate the new content

#### Scenario: Single-character keystroke does not change height

- **WHEN** the user types a single non-newline character into a textarea that is already sized to the three-line floor
- **THEN** the textarea's `clientHeight` SHALL remain at the three-line floor (no auto-grow on per-keystroke input)

#### Scenario: Three-line floor is preserved for an empty draft

- **WHEN** the textarea mounts with an empty persisted draft
- **THEN** the textarea's `clientHeight` SHALL equal the three-line floor (computed from the resolved `line-height`, vertical padding, and vertical border-width)
- **AND** when `line-height` resolves to `normal`, the floor SHALL use a `1.2 × font-size` fallback, and the textarea's CSS `resize` SHALL remain `vertical` so manual drags persist between discrete resize events

### Requirement: Shared chat-input composable owns the textarea state

The reader frontend SHALL own the chat textarea text in a shared `useChatInput()` composable (`reader-src/src/composables/useChatInput.ts`) exposing one module-scoped reactive `inputText` as source of truth, with `ChatInput.vue` binding `v-model` to it and delegating story-scoped `sessionStorage` persistence and `appendText(text)` logic to it. `inputText` SHALL be readable by other reader code (e.g. the plugin action bar) so unsent text is observable.

#### Scenario: ChatInput binds to the shared composable ref

- **WHEN** the user types `"讓氣氛更陰鬱"` into the chat textarea
- **THEN** `useChatInput().inputText.value` SHALL equal `"讓氣氛更陰鬱"` synchronously after the input event, with no send/resend required
- **AND** the deliberate singleton design SHALL be documented, since concurrent `ChatInput` instances would share `inputText`

#### Scenario: Live unsent text is observable by other consumers

- **WHEN** the user types text into the chat textarea but does NOT click send or resend
- **THEN** a separate consumer reading `useChatInput().inputText.value` SHALL observe the freshly-typed text, NOT the previously-persisted sessionStorage value

#### Scenario: appendText still works through the composable

- **WHEN** the chat textarea contains `"先回家"` and `appendText("走向藥妝店")` is invoked (via the component's exposed method or the composable)
- **THEN** `useChatInput().inputText.value` SHALL become `"先回家\n走向藥妝店"` and the textarea SHALL reflect the same value

### Requirement: useChatInput is story-aware and re-seeds inputText

Because the ref is a singleton surviving story switches, the composable SHALL track the active `<series>:<story>` key and expose `syncToStory(series, story)`, re-seeding `inputText` from that story's `sessionStorage` value (empty when absent) whenever the key changes, via a watch on the active backend story context independent of `ChatInput` remounts. Readers outside `ChatInput` (e.g. the action-bar accessor) SHALL observe only the active story's value, never a previously-active story's.

#### Scenario: Per-story isolation preserved

- **WHEN** the user types and sends `"hello"` in story A, then the `ChatInput.vue` instance remounts for story B (story-scoped `:key` change) whose sessionStorage key holds no value
- **THEN** `useChatInput().inputText.value` SHALL be re-seeded to the empty string for story B and the textarea SHALL NOT display `"hello"`

#### Scenario: Unsent text does not leak across a story switch

- **WHEN** the user types `"讓氣氛更陰鬱"` into the chat textarea for story A WITHOUT sending, then the active story switches to story B (whose sessionStorage key holds no value)
- **THEN** after the switch both the textarea AND any external reader of the shared value (e.g. `getChatInputText()`) SHALL observe story B's value (the empty string), and SHALL NOT observe story A's unsent `"讓氣氛更陰鬱"`

#### Scenario: syncToStory reseeds before ChatInput remounts

- **GIVEN** the active backend story changes to `demo:ch01`, whose sessionStorage key holds `"draft"`
- **WHEN** the active-story watch runs before any `ChatInput` remount
- **THEN** `inputText` SHALL become `"draft"` (or the empty string when absent)
- **AND** reseeding SHALL happen at the composable layer `before/independent` of any `ChatInput` remount, via `syncToStory(...)`

#### Scenario: Restored multi-line draft re-fits the textarea after a story-driven reseed

- **WHEN** the active story switches to a story whose sessionStorage key holds a multi-line draft
- **THEN** after the composable reseeds `inputText`, the textarea SHALL recompute its height so the full draft is visible (at least the three-line floor), matching the pre-refactor restore-on-mount behaviour

#### Scenario: sessionStorage persistence unchanged on send

- **WHEN** the user clicks send with a non-empty message
- **THEN** the composable SHALL write the current `inputText` to `sessionStorage.setItem("heartreverie:chat-input:<series>:<story>", text)` before the `send` event is emitted, exactly as the component did previously
- **AND** the overall ordering SHALL remain `persist-before-send/resend`

### Requirement: Reason of a template error

When sending, resending or continuing fails because the prompt template cannot be rendered, `useChatApi()` SHALL provide the server's description of the error in the ref `templateError`, and `ChatInput.vue` SHALL show it in a `VentoErrorCard` below the generic message. The ref SHALL be `null` for every other failure and as soon as a new request starts.

#### Scenario: Failure over WebSocket
- **WHEN** a `chat:error` for a send, resend or continue request carries a `ventoError` with a `message`
- **THEN** `templateError` SHALL contain its `message`, `source`, `line`, `suggestion` and `expressions`, as far as they are present
- **AND** `errorMessage` SHALL contain only the generic message, because the card shows the reason

#### Scenario: Failure over the HTTP fallback
- **WHEN** the response to a send, resend or continue request has the status 422 and its body has the type `vento-error` or a type that starts with `multi-message:`
- **THEN** `templateError` SHALL contain the same fields, taken from the body

#### Scenario: Other failures
- **WHEN** the request fails for another reason, for example with another `type` in a 422 body or a body that is not JSON
- **THEN** `templateError` SHALL be `null`

#### Scenario: New request
- **WHEN** the user starts another chat request or a plugin action after a template error
- **THEN** the card SHALL disappear

### Requirement: Resend button and request

`ChatInput.vue` SHALL include a resend button (labeled "🔄 重送") alongside send. Clicking it SHALL emit a `resend` event with the current message text; the parent or API composable SHALL send one resend request, `chat:resend` over WebSocket or `POST /api/stories/:series/:name/chat/resend`. Both buttons SHALL be disabled during the resend via the shared `isLoading` ref, and a `sent` event SHALL be emitted on completion to reload chapters.

#### Scenario: Resend sends one request
- **WHEN** the user clicks the resend button with a non-empty message
- **THEN** the component SHALL emit a `resend` event, the API composable SHALL send one request with the message and SHALL NOT delete a chapter itself, and after a success a `sent` event SHALL be emitted

#### Scenario: Resend with empty textarea
- **WHEN** the user clicks the resend button with an empty textarea
- **THEN** the component SHALL NOT emit a `resend` event and SHALL display an error indicating that a message is required

#### Scenario: Resend error handling
- **WHEN** the resend request fails
- **THEN** the component SHALL display the error message via a reactive ref and re-enable all input controls by setting `isLoading` to `false`

#### Scenario: Controls disabled during resend
- **WHEN** a resend operation is in progress (`isLoading` is `true`)
- **THEN** the textarea, send button, and resend button SHALL all be disabled with a loading indicator on the resend button

### Requirement: Reason of a failed chat request

When the server refuses or ends a send, resend or continue request with an error, `useChatApi()` SHALL set `errorMessage` to the message of that request, followed by `：` and the `detail` that the server has sent. Without a `detail`, and when `templateError` is set, `errorMessage` SHALL contain only the message. `ChatInput.vue` SHALL show it as plain text, because the reason can contain text of the provider.

#### Scenario: Error over WebSocket
- **WHEN** a `chat:error` with the `detail` "the reason" answers a send, resend or continue request
- **THEN** `errorMessage` SHALL end with `：the reason`

#### Scenario: Error over the HTTP fallback
- **WHEN** the response to such a request has an error status and a JSON body with the `detail` "the reason"
- **THEN** `errorMessage` SHALL end with `：the reason`

#### Scenario: No reason
- **WHEN** the answer has no `detail`, or its body is not JSON
- **THEN** `errorMessage` SHALL contain only the message of the request

#### Scenario: Stop while the response is read
- **WHEN** the user stops the request while the body of an error response is still being read
- **THEN** the function SHALL resolve `false` and SHALL NOT set `errorMessage`

#### Scenario: Markup in the reason
- **WHEN** the reason contains HTML
- **THEN** `ChatInput.vue` SHALL show its characters and SHALL NOT create elements from it
