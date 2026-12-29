# streaming-cancellation

## MODIFIED Requirements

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
