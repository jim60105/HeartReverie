# WebSocket Chat Streaming

## Purpose

Enables real-time bidirectional chat over WebSocket, with dual-write to disk and WebSocket for streaming LLM responses, while maintaining backward compatibility with the existing HTTP chat endpoint.

## Requirements

### Requirement: Chat send over WebSocket

An authenticated client SHALL send `{ type: "chat:send", id: string, series: string, story: string, message: string }` to start a generation, with `id` correlating request and responses. The server SHALL process it identically to `POST /chat` and SHALL additionally forward each LLM delta as `{ type: "chat:delta", id, content }` and terminate with `{ type: "chat:done", id, usage: TokenUsageRecord | null }` or `{ type: "chat:error", id, detail }`.

#### Scenario: `chat:done` includes usage when provider emits it
- **GIVEN** a successful generation where the upstream LLM emits `usage: { prompt_tokens, completion_tokens, total_tokens }`
- **WHEN** the server sends `chat:done`
- **THEN** the frame SHALL include a non-null `usage` field containing a `TokenUsageRecord` matching the record appended to `_usage.json`
- **AND** `usage` SHALL be the token usage record defined by the `token-usage-tracking` capability

#### Scenario: `chat:done` sets usage to null when provider omits it
- **GIVEN** a successful generation where the upstream LLM does not emit a `usage` object
- **WHEN** the server sends `chat:done`
- **THEN** the frame SHALL include `usage: null` and no record SHALL be appended to `_usage.json`

#### Scenario: Successful streaming chat over WebSocket
- **WHEN** the client sends `{ type: "chat:send", id: "msg-1", series: "s1", story: "n1", message: "走向藥妝店" }`
- **THEN** the server SHALL stream LLM deltas as `{ type: "chat:delta", id: "msg-1", content: "..." }` messages, write each chunk to the chapter file, and send `{ type: "chat:done", id: "msg-1" }` when complete
- **AND** the server SHALL call the LLM API with `stream: true` exactly as `POST /chat` does

#### Scenario: Chat error returns error message
- **WHEN** the LLM API returns an error during WebSocket chat
- **THEN** the server SHALL send `{ type: "chat:error", id: "msg-1", detail: "LLM API error" }` and SHALL NOT close the WebSocket connection

#### Scenario: Request-response correlation
- **WHEN** the client sends a chat message with `id: "msg-1"`
- **THEN** all `chat:delta`, `chat:done`, `chat:error`, and `chat:aborted` messages related to this request SHALL include `id: "msg-1"`

#### Scenario: Abort controller created per generation
- **WHEN** a `chat:send` or `chat:resend` generation starts
- **THEN** the server SHALL create an `AbortController`, track it on the connection together with the request `id`, pass its `signal` to the LLM fetch, and stop tracking it when this generation ends by completion, error, or abort

### Requirement: Chat resend over WebSocket

An authenticated client SHALL send `{ type: "chat:resend", id: string, series: string, story: string, message: string }` to delete the last chapter and re-send a message. The server SHALL first consult `isGenerationActive(series, story)` and SHALL refuse to delete or chat while a generation is active. Otherwise it SHALL delete the last chapter through the shared `deleteLastChapter()` helper, then process the message identically to `chat:send`.

#### Scenario: Resend deletes last chapter then streams
- **WHEN** the client sends `{ type: "chat:resend", id: "msg-2", series: "s1", story: "n1", message: "改去便利商店" }` and no generation is active for `s1/n1`
- **THEN** the server SHALL delete the last chapter file of story `n1` via the shared helper (pruning its usage record), then stream the new LLM response as `chat:delta` messages with `id: "msg-2"` under the same delta streaming and correlation rules as `chat:send`, and finalize with `chat:done`

#### Scenario: Resend when no chapters exist
- **WHEN** the client sends `chat:resend` for a story with zero chapters
- **THEN** the server SHALL send `{ type: "chat:error", id, detail: "No chapters to delete" }` and SHALL NOT proceed with the chat

#### Scenario: Resend rejected during active generation
- **WHEN** the client sends `chat:resend` for a story that currently has an active generation (registry refcount greater than zero)
- **THEN** the server SHALL send `{ type: "chat:error", id, detail: "Generation in progress for this story" }`, SHALL NOT delete any chapter, and SHALL NOT proceed with the chat

#### Scenario: Resend deletion failure is logged, not swallowed
- **WHEN** the shared deletion helper throws a filesystem error other than `ENOENT` during a `chat:resend`
- **THEN** the server SHALL log the failure server-side with context (the request `id`, `series`, `story`, and the error message) before emitting `{ type: "chat:error", id, detail: "Failed to delete last chapter" }`

#### Scenario: Resend deletion reuses the shared helper
- **WHEN** a `chat:resend` proceeds with the deletion
- **THEN** the server SHALL delete the highest-numbered chapter file through the same `deleteLastChapter()` helper used by `DELETE /api/stories/:series/:name/chapters/last`, which best-effort removes the chapter's state/diff sidecar artifacts and prunes its usage record from `_usage.json`, and SHALL NOT re-implement chapter listing, deletion, sidecar cleanup, or usage pruning inline

#### Scenario: Resend on a missing story reports not found
- **WHEN** the deletion throws `ENOENT` during a `chat:resend`
- **THEN** the server SHALL emit `{ type: "chat:error", id, detail: "Story not found" }` and SHALL NOT proceed with the chat

### Requirement: Dual-write file and WebSocket

During WebSocket-initiated generation the server SHALL dual-write each upstream SSE chunk: first write the chunk content to the chapter file with the incremental `file.write()` pattern, then send it as a `chat:delta` message, both sequentially within the same async iteration. A chunk for a closed WebSocket SHALL NOT be sent and SHALL NOT cause an error. The requirement "Connection close aborts in-flight generations" then ends the generation.

#### Scenario: Each chunk written to file and WebSocket
- **WHEN** the LLM streams a chunk "今天天氣很好"
- **THEN** the server SHALL first append "今天天氣很好" to the chapter file, then send `{ type: "chat:delta", id, content: "今天天氣很好" }` over WebSocket

#### Scenario: WebSocket lost during generation
- **WHEN** the WebSocket connection drops while the server is streaming LLM output
- **THEN** the server SHALL abort the generation, SHALL keep the chunks that are already in the chapter file, and SHALL NOT throw errors for failed WebSocket sends

#### Scenario: Post-response hooks still execute
- **WHEN** LLM generation completes via WebSocket chat
- **THEN** the server SHALL execute all post-response hooks (e.g., state plugin) identically to HTTP-initiated chat

### Requirement: HTTP chat endpoint backward compatibility

The existing `POST /chat` HTTP endpoint SHALL remain functional. Clients that do not use WebSocket SHALL continue to send chat messages via HTTP. The endpoint SHALL NOT be deprecated in this change. The JSON response body SHALL include the existing `chapter` and `content` fields and SHALL additionally include `usage: TokenUsageRecord | null`, matching the record appended to `_usage.json` for this generation (or `null` when the upstream LLM did not emit usage).

#### Scenario: HTTP chat still works
- **WHEN** a client sends `POST /chat` with appropriate headers and body
- **THEN** the server SHALL process the request identically to pre-WebSocket behavior, blocking until generation completes and returning the full response

#### Scenario: HTTP response includes usage when provider emits it
- **GIVEN** a successful HTTP chat request where the upstream LLM emits usage
- **WHEN** the server returns the JSON response
- **THEN** the body SHALL include `usage` set to the appended `TokenUsageRecord`

#### Scenario: HTTP response sets usage to null when provider omits it
- **GIVEN** a successful HTTP chat request where the upstream LLM omits usage
- **WHEN** the server returns the JSON response
- **THEN** the body SHALL include `usage: null` and no record SHALL be appended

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
- **WHEN** the server has written 3 chunks to the chapter file and the client sends `chat:abort`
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

When a WebSocket connection closes while generations are in flight, the connection-scoped cleanup SHALL call `abort()` on every registered `AbortController`. The resulting `ChatAbortError`s SHALL NOT be sent to the client, chapter files SHALL retain their partial content, and the aborts SHALL tear down the upstream LLM connections (saving tokens).

#### Scenario: Connection close aborts all in-flight generations
- **GIVEN** a WebSocket connection has two in-flight generations registered (`id: "a"` and `id: "b"`)
- **WHEN** the connection closes (client disconnect or transport error)
- **THEN** the cleanup handler SHALL call `abort()` on both controllers with no `reason`, both upstream LLM `fetch()` connections SHALL be torn down, both chapter files SHALL retain whatever content was written before the abort, and no `chat:aborted` or `chat:error` frame SHALL be sent for those ids because the connection is already closed
- **AND** see the `streaming-cancellation` capability for the complete cancellation contract

#### Scenario: Abort succeeds regardless of abort reason argument
- **GIVEN** any future code path that calls `controller.abort(<reason>)` where `<reason>` is undefined, a `DOMException`, a `ChatAbortError`, or any custom `Error`
- **WHEN** an in-flight `executeChat()` is using that controller's signal
- **THEN** the abort SHALL be detected via `signal.aborted === true`, the dedicated abort cleanup branch SHALL run, and the public throw SHALL be a freshly constructed `ChatAbortError` regardless of the reason value
- **AND** calling `abort()` with no `reason` argument SHALL let the default `DOMException("AbortError")` propagate

### Requirement: Chat continue over WebSocket

An authenticated client SHALL send `{ type: "chat:continue", id: string, series: string, story: string }` to resume generation on the latest chapter without creating a new chapter file; `id` correlates all responses and no `message` field SHALL be accepted. The server SHALL dispatch to `executeContinue()` from `writer/lib/chat-shared.ts` with the `signal` of a fresh `AbortController`, streaming each delta as `chat:delta`.

#### Scenario: Successful continue streaming over WebSocket

- **GIVEN** an authenticated WebSocket and a story whose latest chapter is non-empty
- **WHEN** the client sends `{ type: "chat:continue", id: "msg-7", series: "s1", story: "n1" }`
- **THEN** the server SHALL stream `{ type: "chat:delta", id: "msg-7", content: "..." }` for each delta, append the corresponding bytes to the latest chapter file, and emit `{ type: "chat:done", id: "msg-7", usage: <TokenUsageRecord | null> }` on completion
- **AND** the server SHALL invoke `executeContinue()` from `writer/lib/chat-shared.ts` (see the `continue-last-chapter` capability) with the signal of a fresh controller that the connection tracks until the generation ends, `id` being a client-generated unique identifier used for `request/response` correlation
- **AND** the `content` field of each `chat:delta` SHALL be the post-`response-stream`-hook delta bytes, i.e. the same bytes appended to the chapter file

### Requirement: Chat continue terminal frames and error reporting

On `chat:done` the server SHALL report the `usage` record appended to `_usage.json`, or `null` when the upstream LLM omits usage. Aborts SHALL emit `{ type: "chat:aborted", id }` while the connection is open and SHALL leave the bytes already appended in the chapter file. A `ChatError` from `executeContinue()` SHALL surface as `{ type: "chat:error", id, detail }`. On every terminal path the idle timer SHALL start anew, unless another generation or a story subscription is active.

#### Scenario: Continue refused for empty story

- **GIVEN** a story with zero chapter files
- **WHEN** the client sends `chat:continue`
- **THEN** the server SHALL emit `{ type: "chat:error", id, detail: "Cannot continue: no existing chapter file" }`, SHALL NOT send `chat:done` or `chat:aborted`, AND SHALL NOT modify any file on disk
- **AND** `detail` SHALL be the `ChatError.message` raised by `executeContinue()`

#### Scenario: Continue refused for empty latest chapter

- **GIVEN** a story whose latest chapter file is whitespace-only
- **WHEN** the client sends `chat:continue`
- **THEN** the server SHALL emit `{ type: "chat:error", id, detail: "Latest chapter is empty; nothing to continue" }`, AND SHALL NOT open the chapter file for writing

#### Scenario: Abort during continue

- **GIVEN** an in-flight `chat:continue` request that has streamed two `chat:delta` messages
- **WHEN** the client sends `{ type: "chat:abort", id }` for that same id
- **THEN** the server SHALL call `abort()` on its `AbortController` (with no reason argument), the upstream LLM fetch SHALL be torn down, the chapter file SHALL retain exactly the original pre-continue bytes plus the two streamed deltas, the server SHALL emit `{ type: "chat:aborted", id }`, AND SHALL NOT emit `chat:done` for that id

#### Scenario: Connection close aborts in-flight continue

- **GIVEN** an in-flight `chat:continue` request whose controller the connection tracks
- **WHEN** the WebSocket connection closes (clean close or error close)
- **THEN** the connection-scoped cleanup SHALL call `abort()` on the controller, the chapter file SHALL retain whatever bytes were appended before the abort, AND the upstream LLM fetch SHALL be torn down (saving tokens)

#### Scenario: Mid-stream error during continue

- **GIVEN** an in-flight `chat:continue` whose upstream sends an SSE `error` chunk after two normal deltas
- **WHEN** the SSE parser detects the error chunk
- **THEN** the server SHALL emit `{ type: "chat:error", id, detail: "<provider message>" }`, the chapter file SHALL retain the original pre-continue bytes plus the two deltas written before the error, AND SHALL NOT emit `chat:done` or `chat:aborted` for that id
- **AND** the error SHALL originate as `ChatError("llm-stream", …)`, whose message the `chat:error` `detail` carries

#### Scenario: Concurrent continue rejected

- **GIVEN** a `chat:send` is currently in flight for `(series, story)` with the per-story generation lock held
- **WHEN** another client (or the same client in a second tab) sends `chat:continue` for the same `(series, story)`
- **THEN** the server SHALL emit `{ type: "chat:error", id: <continue id>, detail: "Another generation is already in progress for this story" }` AND SHALL NOT modify any file on disk

#### Scenario: Idle timer reset after continue

- **GIVEN** an authenticated WebSocket without another generation and without a story subscription
- **WHEN** a `chat:continue` round completes (via `chat:done`, `chat:aborted`, or `chat:error`)
- **THEN** the idle timer SHALL start anew, as after a `chat:send`; it does not run while a generation is running

#### Scenario: Continue refused for invalid names
- **GIVEN** a `chat:continue` whose `series` or `story` fails the `isValidParam` precheck
- **WHEN** the server handles the message
- **THEN** the server SHALL emit `{ type: "chat:error", id, detail: "Invalid series or story name" }` and SHALL NOT modify any file on disk

### Requirement: Continue uses the same correlation envelope as send

All response messages emitted by the server in response to `chat:continue` (`chat:delta`, `chat:done`, `chat:error`, `chat:aborted`) SHALL carry the same `id` field that the client supplied in the `chat:continue` envelope. This is the same correlation contract already documented for `chat:send` and `chat:resend`. Clients SHALL be able to multiplex a `chat:continue` and a separate `chat:send` (for a different story) over the same WebSocket connection by distinguishing on `id`.

#### Scenario: Correlation across continue and send

- **GIVEN** a single WebSocket connection
- **WHEN** the client sends `chat:continue` with `id: "c-1"` for story A and concurrently `chat:send` with `id: "s-1"` for story B (different stories, no per-story lock conflict)
- **THEN** every `chat:delta` / `chat:done` / `chat:error` / `chat:aborted` message SHALL carry exactly one of `id: "c-1"` or `id: "s-1"`, and the client SHALL be able to route them to the originating request without ambiguity

### Requirement: Frontend WS chat request lifecycle preserves client-observable behavior under the shared wrapper

When the `useChatApi` WebSocket wrappers for `chat:send`, `chat:resend`, and `chat:continue` are consolidated behind the shared `wsRequest` helper, every client-observable behavior SHALL be preserved exactly with byte-identical envelopes and correlation fields. Messages SHALL be correlated by `msg.id` (chat family) or `msg.correlationId` (plugin-action family), ignoring non-matching messages. The per-function zh-TW user-facing error strings SHALL be preserved verbatim.

#### Scenario: Correlation guard ignores non-matching ids

- **WHEN** a `chat:done` message arrives whose correlation id does NOT match the in-flight request id
- **THEN** the wrapper SHALL ignore it and SHALL NOT resolve or reject the request promise

#### Scenario: Terminal paths reset streaming state

- **WHEN** any WS chat request reaches a terminal state (done, error, aborted, disconnect, or timeout)
- **THEN** `streamingContent.value` SHALL be reset to empty and `isLoading.value` SHALL be set to `false`
- **AND** `isLoading.value = false` SHALL be assigned on that same terminal path

#### Scenario: Disconnect mid-generation surfaces the disconnect message

- **WHEN** the WebSocket disconnects (`isConnected` becomes false) while a WS chat request is in flight
- **THEN** the wrapper SHALL clean up subscriptions and the timer and resolve the request along its disconnect path, surfacing the preserved zh-TW disconnect string ("連線中斷")

#### Scenario: Timeout path preserved

- **WHEN** a WS chat request exceeds its timeout (default 900000 ms) without a terminal message
- **THEN** the wrapper SHALL clean up and resolve along its timeout path with the preserved zh-TW timeout string ("請求逾時")

#### Scenario: Usage and notification dispatched on done where previously present

- **WHEN** a `chat:done` arrives for an in-flight `chat:send` request that previously pushed usage and dispatched a notification
- **THEN** the wrapper SHALL call `useUsage().pushRecord(...)` and dispatch the same notification as before the refactor

#### Scenario: Wire envelopes unchanged by the refactor
- **WHEN** the refactored wrappers send a `chat:send`, `chat:resend`, or `chat:continue` request
- **THEN** the envelope SHALL be byte-identical to the prior implementation: `{ type: "chat:send" | "chat:resend" | "chat:continue", id, … }` with the same correlation fields

#### Scenario: Per-function zh-TW error strings preserved
- **WHEN** a `chat:send`, `chat:resend`, `chat:continue`, or plugin-action request fails
- **THEN** the wrapper SHALL surface its original zh-TW string verbatim (e.g. "發送失敗", "連線中斷", "請求逾時", and the resend/continue/plugin variants) without normalization
