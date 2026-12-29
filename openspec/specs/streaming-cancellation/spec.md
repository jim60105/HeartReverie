# Streaming Cancellation

## Purpose

Defines the end-to-end contract for cancelling in-flight LLM chat generations (HTTP client disconnect, WebSocket `chat:abort`, WebSocket connection close) and for detecting mid-stream provider errors that arrive on the SSE response. Centralises the abort discriminator (`signal.aborted === true`, reason-agnostic) and the partial-content preservation guarantees so the HTTP and WebSocket routes can share `executeChat()` without duplicating cleanup logic.

## Requirements

### Requirement: Abort signal propagated to upstream LLM fetch

`executeChat()` in `writer/lib/chat-shared.ts` SHALL accept an optional `signal: AbortSignal` and pass it directly to the upstream `fetch()` call so an abort tears down the TCP/HTTP connection and, for providers supporting cancellation, stops processing and billing. The HTTP route SHALL provide `c.req.raw.signal`, and the WebSocket route SHALL pass the `signal` of an `AbortController` that the connection tracks until the request ends.

#### Scenario: Signal forwarded to upstream fetch

- **WHEN** `executeChat()` is invoked with an `AbortSignal` that is later aborted
- **THEN** every upstream transport attempt's `fetch()` SHALL receive the same signal in its `init` parameter, causing the connection to abort when the signal fires
- **AND** the HTTP route signal SHALL be the request signal supplied by Hono, and the upstream `fetch()` target `URL` SHALL be the configured LLM API endpoint

#### Scenario: HTTP client disconnect aborts upstream

- **WHEN** an HTTP client disconnects while `POST /api/stories/:series/:name/chat` is streaming the LLM response
- **THEN** the request signal (`c.req.raw.signal`) SHALL be aborted by the runtime, the upstream LLM connection SHALL be torn down, and `executeChat()` SHALL throw `ChatAbortError`

#### Scenario: WebSocket disconnect aborts all in-flight generations

- **WHEN** a WebSocket connection closes (clean close or error) while one or more LLM generations are still streaming
- **THEN** the connection-scoped cleanup SHALL call `abort()` on every `AbortController` that it tracks, the upstream LLM connections SHALL be torn down, and the chapter files SHALL retain whatever content was streamed before the abort

### Requirement: Abort detection is reason-agnostic and narrowly scoped

The chat execution function SHALL discriminate aborts by `signal?.aborted === true`, never the thrown error's class or name. The discriminator SHALL guard only the `await fetch(...)` and `await reader.read()` calls, leaving file writes, JSON parsing, hook dispatch, and `onDelta` callbacks outside so their errors propagate unmodified. Cleanup SHALL emit one log entry (`errorCode: "aborted"` before the file opens, `aborted: true` after) and throw `ChatAbortError("Generation aborted by client")`.

#### Scenario: Abort with default DOMException reason

- **GIVEN** an in-flight `executeChat()` invocation whose `signal` is from a controller created by the WebSocket route
- **WHEN** the route handler calls `controller.abort()` with no arguments
- **THEN** `signal.aborted` SHALL be `true`, the abort cleanup branch in `executeChat()` SHALL run, and the function SHALL throw `ChatAbortError`
- **AND** the WebSocket route SHALL call `controller.abort()` without a `reason` in both the per-request `chat:abort` handler and the on-disconnect cleanup, letting the default `DOMException("AbortError")` propagate; detection SHALL remain correct if a reason is passed

#### Scenario: Abort discriminator scope and log shapes are exact
- **WHEN** the abort handling is implemented
- **THEN** aborts SHALL be initiated through `AbortController.abort()`, the fetch discriminator SHALL guard the entire `try { await fetch(...) }` body, and the streaming discriminator SHALL wrap only `await reader.read()`
- **AND** the post-open abort log entry SHALL be of the form `{ type: "response", aborted: true, latencyMs, ... }`

#### Scenario: Abort with custom Error reason

- **GIVEN** an in-flight `executeChat()` invocation
- **WHEN** the route handler calls `controller.abort(new ChatAbortError("Connection closed"))` (a custom reason rather than letting the default DOMException flow through)
- **THEN** `signal.aborted` SHALL still be `true`, the abort cleanup branch SHALL run, and the public throw SHALL still be a freshly constructed `ChatAbortError("Generation aborted by client")` — NOT a `ChatError` and NOT the original reason rethrown

#### Scenario: Abort during initial fetch resolution

- **GIVEN** an `AbortController` whose signal is aborted before the upstream `fetch()` has returned a response (i.e. before `executeChat()` reaches the chapter-file-creation step)
- **WHEN** `executeChat()` is invoked with that signal
- **THEN** the function SHALL throw `ChatAbortError` (NOT `ChatError("llm-api", "AI service request failed", 502)`); SHALL log the abort via `llmLog.info("LLM error", { type: "error", errorCode: "aborted", latencyMs })`; AND SHALL NOT create or open any chapter file (no chapter file is opened until after the upstream fetch validates).

#### Scenario: Abort during streaming after partial output

- **GIVEN** an in-flight `executeChat()` that has already opened a chapter file and written N content deltas to it
- **WHEN** the signal is aborted while `await reader.read()` is pending
- **THEN** the narrowed abort `catch` around `reader.read()` SHALL set `aborted = true` and break the loop, the `finally { file.close(); }` SHALL run, the dedicated abort cleanup branch SHALL emit one LLM-interaction-log entry with `type: "response"`, `aborted: true`, and `latencyMs` set to the elapsed time since `executeChat()` started, the function SHALL throw `ChatAbortError`, and the chapter file SHALL retain exactly the leading `<user_message>` block plus the N deltas already written

### Requirement: Mid-stream provider errors detected and surfaced

On the Chat Completions transport, the SSE parser SHALL detect mid-stream errors per OpenRouter's format by an object in `parsed.error` or `parsed.choices?.[0]?.finish_reason === "error"`. On either signal it SHALL extract a message, log exactly one `errorCode: "stream-error"` entry, and throw `ChatError("llm-stream", <extracted message>, 502)`. The outer catch SHALL rethrow `ChatError` without a second `"stream"` log, and `ChatError.code` SHALL include `"llm-stream"`.

#### Scenario: Mid-stream error chunk after partial output

- **GIVEN** the upstream LLM has streamed two normal `data: {"choices":[{"delta":{"content":"…"}}]}` chunks and then a chunk `data: {"id":"…","object":"chat.completion.chunk","created":…,"error":{"message":"Provider connection lost","code":502},"choices":[{"finish_reason":"error","delta":{}}]}`
- **WHEN** `executeChat()` parses that error chunk
- **THEN** the function SHALL throw `ChatError("llm-stream", "Provider connection lost", 502)`, the chapter file SHALL contain the two streamed deltas, and the LLM interaction log SHALL include an entry with `errorCode: "stream-error"`
- **AND** the log entry SHALL carry `type: "error"`, the extracted message, the partial content length, and `latencyMs` elapsed since the first upstream request started; the chapter file SHALL be closed via the existing `finally` block, and the outer catch SHALL NOT log a second `errorCode: "stream"` entry
- **AND** detection SHALL run outside the `try/catch` that swallows only `SyntaxError` from `JSON.parse`, so the thrown `ChatError` is not silently dropped

#### Scenario: Mid-stream error without a message field falls back

- **GIVEN** an SSE error chunk that contains `error: { code: 502 }` without a `message` field
- **WHEN** `executeChat()` parses that chunk
- **THEN** the message SHALL fall back from `parsed.error.message` (string) to `String(parsed.error.code)` when only `code` is present, and to the literal `"Mid-stream provider error"` when both are absent, and the resulting `ChatError` message SHALL be a non-empty string

#### Scenario: SSE error indicated only by finish_reason

- **GIVEN** an SSE chunk of the Chat Completions transport whose `parsed.choices[0].finish_reason === "error"` but `parsed.error` is missing
- **WHEN** `executeChat()` parses that chunk
- **THEN** the function SHALL still abort the stream, throw `ChatError("llm-stream", ...)`, and log `errorCode: "stream-error"`
- **AND** the parser SHALL read the payload with `JSON.parse(payload)`, whose `try/catch` SHALL only swallow parse failures, and inspect `parsed.error` / `parsed.choices` outside it

#### Scenario: HTTP client receives RFC 9457 Problem Details on mid-stream error

- **GIVEN** a mid-stream error during an HTTP `POST /api/stories/:series/:name/chat` request
- **WHEN** `executeChat()` throws `ChatError("llm-stream", <message>, 502)`
- **THEN** the HTTP response SHALL be 502 with body `{ "type": "...", "title": "...", "status": 502, "detail": <message> }`
- **AND** the `ERROR_TITLES` map in `writer/lib/chat-error-translate.ts` SHALL include an entry for `"llm-stream"` so the body carries a meaningful `title`, and the SSE loop SHALL NOT continue past the error chunk

#### Scenario: WebSocket client receives chat:error envelope on mid-stream error

- **GIVEN** a mid-stream error during a WebSocket `chat:send` request
- **WHEN** `executeChat()` throws `ChatError("llm-stream", <message>, 502)`
- **THEN** the server SHALL send `{ type: "chat:error", id: <request-id>, detail: <message> }` and SHALL NOT send `chat:done` or `chat:aborted` for that request
- **AND** the envelope shape SHALL be `{ type: "chat:error", id, detail: <extracted message> }`

### Requirement: Partial chapter content preserved on abort paths

When an in-flight generation other than a resend is cancelled by HTTP client disconnect, WebSocket `chat:abort`, or WebSocket close, the chapter file (if already opened) SHALL retain exactly the bytes flushed at cancellation, including the leading `<user_message>` block, and the server SHALL NOT delete, truncate, or rewrite it. If the abort fires before the upstream `fetch()` resolves, no file is opened. A resend SHALL restore the old chapter instead.

#### Scenario: Abort preserves user message block

- **GIVEN** a chat request whose chapter file has been opened and the `<user_message>…</user_message>\n\n` prefix written
- **WHEN** the signal is aborted before any content delta is written
- **THEN** the chapter file SHALL retain the `<user_message>…</user_message>\n\n` block on disk and SHALL NOT be deleted

#### Scenario: Abort before chapter open creates no file

- **GIVEN** a chat request whose signal is aborted before the upstream `fetch()` resolves (and therefore before the chapter file is opened)
- **WHEN** `executeChat()` rejects with `ChatAbortError`
- **THEN** the target chapter path SHALL NOT exist on disk (no file is created or opened)
- **AND** `executeChat()` SHALL still throw `ChatAbortError`, while the route handler SHALL NOT expect a chapter file to exist

### Requirement: Partial chapter content preserved on mid-stream provider error

When the upstream LLM signals a mid-stream error in any generation but a resend, the chapter file SHALL retain exactly the bytes flushed before the error chunk arrived, including the leading `<user_message>` block, and the server SHALL NOT delete, truncate, or rewrite it. Mid-stream errors SHALL yield `ChatError` / 502 / `chat:error`, distinct from cancellation's `ChatAbortError` / 499 / `chat:aborted`. A resend SHALL restore the old chapter.

#### Scenario: Mid-stream error preserves streamed deltas

- **GIVEN** a chat request that has streamed N content deltas before a mid-stream error chunk arrives
- **WHEN** `executeChat()` throws `ChatError("llm-stream", ...)`
- **THEN** the chapter file SHALL contain the user message block plus exactly those N deltas, and SHALL NOT be deleted or truncated

### Requirement: Generation lock also guards chapter-edit and rewind mutations

The per-story generation lock, acquired by `runUnderGenerationLock` and `tryMarkGenerationActive` in the chapter-mutation routes, SHALL be one mutual-exclusion domain covering generations and chapter mutations. Neither an edit/rewind nor a generation SHALL proceed while the other holds the lock for the same `<series>/<name>` key, and both SHALL use the same registry instance. A chat, resend or continue request SHALL acquire the lock before it reads the story for its prompt.

#### Scenario: Edit and generation cannot interleave on the same story
- **WHEN** a chapter edit or rewind for `(series, story)` and an LLM generation for the same `(series, story)` are both attempted with overlapping timing
- **THEN** whichever acquires the lock first SHALL proceed and the other SHALL be rejected (HTTP 409 for the edit/rewind, or the generation's existing concurrent-generation refusal) until the holder releases the lock

#### Scenario: Single registry domain
- **WHEN** the chat path acquires the lock via `runUnderGenerationLock` and an edit handler attempts `tryMarkGenerationActive` for the same story
- **THEN** the edit handler's acquisition SHALL fail because both operate on the same registry keyed by `"<series>/<name>"`
