# chat-input

## ADDED Requirements

### Requirement: Reason of a template error

When sending, resending or continuing fails because the prompt template cannot be rendered, `useChatApi()` SHALL provide the server's description of the error in the ref `templateError`, and `ChatInput.vue` SHALL show it in a `VentoErrorCard` below the generic message. The ref SHALL be `null` for every other failure and as soon as a new request starts.

#### Scenario: Failure over WebSocket
- **WHEN** a `chat:error` for a send, resend or continue request carries a `ventoError` with a `message`
- **THEN** `templateError` SHALL contain its `message`, `source`, `line`, `suggestion` and `expressions`, as far as they are present
- **AND** `errorMessage` SHALL contain the same generic message as for other failures

#### Scenario: Failure over the HTTP fallback
- **WHEN** the response to a send, resend or continue request has the status 422 and its body has the type `vento-error` or a type that starts with `multi-message:`
- **THEN** `templateError` SHALL contain the same fields, taken from the body

#### Scenario: Other failures
- **WHEN** the request fails for another reason, for example with another `type` in a 422 body or a body that is not JSON
- **THEN** `templateError` SHALL be `null`

#### Scenario: New request
- **WHEN** the user starts another chat request or a plugin action after a template error
- **THEN** the card SHALL disappear

## MODIFIED Requirements

### Requirement: Submit behavior

`ChatInput.vue` SHALL emit a `send` event on submit; the parent or a `useChatApi()` composable SHALL perform the API call. With WebSocket active it SHALL send `{ type: "chat:send", id, series, story, message }` and stream `chat:delta` into `streamingContent`; otherwise it SHALL `POST /api/stories/:series/:name/chat` with `X-Passphrase`. `isLoading` SHALL disable inputs and swap Send for Stop, success SHALL emit `sent`, and errors SHALL show generic text.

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
- **THEN** the component SHALL display a generic, user-friendly error message via a reactive `errorMessage` ref and SHALL NOT expose the raw server error detail
- **AND** the requirement "Reason of a template error" SHALL apply when the message carries a `ventoError`

#### Scenario: Error during HTTP submission shows generic message
- **WHEN** the chat HTTP API returns an error (e.g., HTTP 500)
- **THEN** the component SHALL display a generic, user-friendly error message via a reactive `errorMessage` ref and SHALL NOT expose the raw server error response
- **AND** the requirement "Reason of a template error" SHALL apply when the response describes a template error

#### Scenario: Network error shows generic message
- **WHEN** a network error occurs during the chat request (either channel)
- **THEN** the component SHALL display a generic error message (e.g., "無法連線伺服器") via a reactive ref and SHALL NOT display technical error details

#### Scenario: Resend via WebSocket
- **WHEN** the user clicks the resend button and WebSocket is connected
- **THEN** the composable SHALL send `{ type: "chat:resend", id, series, story, message }` over WebSocket and process the streaming response identically to `chat:send`

#### Scenario: Resend via HTTP fallback with passphrase header
- **WHEN** the user clicks the resend button and WebSocket is disconnected
- **THEN** the component SHALL emit a `resend` event, and the API composable SHALL include the `X-Passphrase` header on both the DELETE and POST HTTP requests

#### Scenario: Empty message prevention
- **WHEN** the user clicks submit with an empty or whitespace-only message
- **THEN** the component SHALL NOT emit a `send` event and SHALL indicate that a message is required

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

On success (`chat:done` or HTTP 200) `continueLastChapter` SHALL call `useUsage().pushRecord(usage)` with the returned record, or `useUsage().load(series, story)` when the response omits `usage`, and resolve `true`. On error it SHALL set a generic zh-TW `errorMessage` without exposing raw `detail`, dispatch a `notification` frontend hook shaped like the send path, and resolve `false`; on abort it SHALL resolve `false` without setting `errorMessage`.

#### Scenario: Error surfaces generic message

- **GIVEN** a continue request that fails with `chat:error` (or HTTP 502)
- **WHEN** the failure arrives
- **THEN** `errorMessage.value` SHALL be set to a generic Traditional-Chinese error string and SHALL NOT contain the raw server `detail` text; the function SHALL resolve `false`; AND `isLoading.value` SHALL be `false`
- **AND** the generic message SHALL be e.g. `"續寫失敗"`
- **AND** the handler SHALL dispatch `frontendHooks.dispatch("notification", { event: "chat:error", … })` with the same shape as the send path

#### Scenario: Abort resolves false without error message

- **GIVEN** an in-flight continue request
- **WHEN** `chat:aborted` arrives (or HTTP 499 / `AbortError` is thrown)
- **THEN** `continueLastChapter` SHALL resolve `false` and SHALL NOT set `errorMessage`
