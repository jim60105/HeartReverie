# Websocket chat streaming

## ADDED Requirements

### Requirement: Resend message over WebSocket

An authenticated client SHALL send `{ type: "chat:resend", id: string, series: string, story: string, message: string }` to replace the last chapter with the answer to `message`. The server SHALL validate and answer it like `chat:send`, and the requirements of `chapter-editing` about resends SHALL apply.

#### Scenario: Resend replaces the last chapter
- **WHEN** the client sends `{ type: "chat:resend", id: "msg-2", series: "s1", story: "n1", message: "改去便利商店" }` and no generation is active for `s1/n1`
- **THEN** the server SHALL stream the new LLM response as `chat:delta` messages with `id: "msg-2"` under the same delta streaming and correlation rules as `chat:send`, and finalize with `chat:done` when the new version of the last chapter is final

#### Scenario: Resend when no chapters exist
- **WHEN** the client sends `chat:resend` for a story with zero chapters, or for one whose directory does not exist
- **THEN** the server SHALL process the message like `chat:send`

#### Scenario: Resend rejected during active generation
- **WHEN** the client sends `chat:resend` for a story that currently has an active generation (registry refcount greater than zero)
- **THEN** the server SHALL send the `chat:error` that it sends for a `chat:send` in this case, and SHALL NOT change any file

#### Scenario: Old chapter cannot be set aside
- **WHEN** a filesystem error occurs while the server sets the old chapter aside
- **THEN** the server SHALL restore what it had moved, log the failure with the `series`, the `story` and the error message, send a `chat:error` with a generic `detail`, and SHALL NOT call the LLM

#### Scenario: Resend is aborted
- **WHEN** the client sends `chat:abort` for a running `chat:resend`
- **THEN** the server SHALL restore the old chapter and then send `{ type: "chat:aborted", id }`

## MODIFIED Requirements

### Requirement: Dual-write file and WebSocket

During WebSocket-initiated generation the server SHALL dual-write each upstream SSE chunk: first write the chunk content to the chapter file with the incremental `file.write()` pattern, then send it as a `chat:delta` message, both sequentially within the same async iteration. A chunk for a closed WebSocket SHALL NOT be sent and SHALL NOT cause an error. The requirement "Connection close aborts in-flight generations" then ends the generation.

#### Scenario: Each chunk written to file and WebSocket
- **WHEN** the LLM streams a chunk "今天天氣很好"
- **THEN** the server SHALL first append "今天天氣很好" to the chapter file, then send `{ type: "chat:delta", id, content: "今天天氣很好" }` over WebSocket

#### Scenario: WebSocket lost during generation
- **WHEN** the WebSocket connection drops while the server is streaming LLM output
- **THEN** the server SHALL abort the generation, SHALL keep the chunks that are already in the chapter file unless the generation is a resend, and SHALL NOT throw errors for failed WebSocket sends

#### Scenario: Post-response hooks still execute
- **WHEN** LLM generation completes via WebSocket chat
- **THEN** the server SHALL execute all post-response hooks (e.g., state plugin) identically to HTTP-initiated chat

### Requirement: Chat abort over WebSocket

An authenticated client SHALL send `{ type: "chat:abort", id: string }`, where `id` is that of a running generation or plugin action. The server SHALL call `abort()` on the `AbortController` of every one with that `id` on this connection. Each SHALL detect the abort via `signal.aborted === true` and end with its own message, `chat:aborted` or `plugin-action:aborted`. A chat generation SHALL close the chapter file with the content written so far.

#### Scenario: Abort active generation
- **WHEN** the client sends `{ type: "chat:abort", id: "msg-1" }` while the server is streaming LLM output for `id: "msg-1"`
- **THEN** the server SHALL call `abort()` on the `AbortController` of `msg-1` with no `reason` argument, abort the upstream LLM fetch, stop streaming `chat:delta` messages, close the chapter file with partial content, send `{ type: "chat:aborted", id: "msg-1" }`, stop tracking the controller, and SHALL NOT send `chat:done`

#### Scenario: Abort during initial fetch resolution emits chat:aborted (not chat:error)
- **GIVEN** the WebSocket route has dispatched `chat:send` to `executeChat()` and the per-request controller is registered
- **WHEN** the client sends `{ type: "chat:abort", id }` before the upstream `fetch()` has resolved its initial response (i.e. before any SSE chunk has been parsed)
- **THEN** the server SHALL emit `{ type: "chat:aborted", id }` to the client, NOT `{ type: "chat:error", id, detail: "AI service request failed" }`

#### Scenario: Partial content preserved on abort
- **WHEN** the server has written 3 chunks of a `chat:send` to the chapter file and the client sends `chat:abort`
- **THEN** the chapter file SHALL retain the 3 chunks of content already written and SHALL NOT be deleted or truncated

#### Scenario: Abort after generation completes
- **WHEN** the client sends `{ type: "chat:abort", id: "msg-1" }` but the generation for `msg-1` has already completed
- **THEN** the server SHALL silently ignore the abort request (no error, no `chat:aborted` message)

#### Scenario: Id used for two generations
- **GIVEN** a client has sent two `chat:send` messages with the same `id` for two stories, and the second generation has ended
- **WHEN** the client sends `chat:abort` with this `id`
- **THEN** the server SHALL abort the first generation and send `{ type: "chat:aborted", id }`

#### Scenario: Abort with unknown id is silently ignored
- **WHEN** the client sends `{ type: "chat:abort", id: "never-issued-id" }` for an id that was never registered
- **THEN** the server SHALL NOT send any response message and SHALL NOT log an error

#### Scenario: Abort stops token consumption
- **WHEN** the client sends `chat:abort` and the server aborts the upstream LLM API fetch
- **THEN** the TCP connection to the LLM API SHALL be torn down immediately, preventing further output token generation and billing

#### Scenario: Post-response hooks skipped on abort
- **WHEN** LLM generation is aborted via `chat:abort`
- **THEN** the server SHALL NOT execute post-response hooks (e.g., state plugin) for the aborted generation

### Requirement: Connection close aborts in-flight generations

When a WebSocket connection closes while generations are in flight, the connection-scoped cleanup SHALL call `abort()` on every registered `AbortController`. The resulting `ChatAbortError`s SHALL NOT be sent to the client, chapter files SHALL retain their partial content unless the generation is a resend, and the aborts SHALL tear down the upstream LLM connections (saving tokens).

#### Scenario: Connection close aborts all in-flight generations
- **GIVEN** a WebSocket connection has two in-flight generations of `chat:send` registered (`id: "a"` and `id: "b"`)
- **WHEN** the connection closes (client disconnect or transport error)
- **THEN** the cleanup handler SHALL call `abort()` on both controllers with no `reason`, both upstream LLM `fetch()` connections SHALL be torn down, both chapter files SHALL retain whatever content was written before the abort, and no `chat:aborted` or `chat:error` frame SHALL be sent for those ids because the connection is already closed
- **AND** see the `streaming-cancellation` capability for the complete cancellation contract

#### Scenario: Abort succeeds regardless of abort reason argument
- **GIVEN** any future code path that calls `controller.abort(<reason>)` where `<reason>` is undefined, a `DOMException`, a `ChatAbortError`, or any custom `Error`
- **WHEN** an in-flight `executeChat()` is using that controller's signal
- **THEN** the abort SHALL be detected via `signal.aborted === true`, the dedicated abort cleanup branch SHALL run, and the public throw SHALL be a freshly constructed `ChatAbortError` regardless of the reason value
- **AND** calling `abort()` with no `reason` argument SHALL let the default `DOMException("AbortError")` propagate

## REMOVED Requirements

### Requirement: Chat resend over WebSocket

**Reason**: The server no longer deletes the last chapter before the generation, so the scenarios about this deletion no longer apply.

**Migration**: None. The requirement "Resend message over WebSocket" takes its place.
