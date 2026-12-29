# Chat input

## ADDED Requirements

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
- **THEN** the component SHALL emit a `resend` event, and the API composable SHALL send one `POST` request to `/api/stories/:series/:name/chat/resend` with the `X-Passphrase` header

#### Scenario: Empty message prevention
- **WHEN** the user clicks submit with an empty or whitespace-only message
- **THEN** the component SHALL NOT emit a `send` event and SHALL indicate that a message is required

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

## REMOVED Requirements

### Requirement: Resend button

**Reason**: The reader no longer deletes the last chapter itself; it sends one request.

**Migration**: None. The requirement "Resend button and request" takes its place.
