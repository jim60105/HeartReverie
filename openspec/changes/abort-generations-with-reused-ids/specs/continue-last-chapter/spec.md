# continue-last-chapter

## MODIFIED Requirements

### Requirement: Streaming, abort, mid-stream-error, and token-usage pipelines reused

The continue path SHALL share the streaming and lifecycle infrastructure of `executeChat()`: the same SSE parser for content deltas, `data: [DONE]` sentinels, mid-stream `error` chunks and `usage` blocks; the same `signal?.aborted === true` abort discriminator throwing `ChatAbortError("Generation aborted by client")`; and the same `TokenUsageRecord` handling. Both transports SHALL map outcomes exactly as `POST /chat` and `chat:send` do.

#### Scenario: Transport outcome mapping and abort controller lifecycle

- **WHEN** a continue request ends in abort, error or success
- **THEN** the HTTP route SHALL answer 499 (Client Closed Request, RFC 9457) for `ChatAbortError` and the declared `httpStatus` with a Problem Details body for `ChatError`, while the WS route emits `chat:delta` per delta transformed by `response-stream`, `chat:done` on success, `chat:aborted` on abort and `chat:error` on `ChatError`
- **AND** the connection SHALL track the `AbortController` of the request in the same way as for `chat:send`, and the same on-close cleanup SHALL abort it
- **AND** a mid-stream provider error SHALL surface as `ChatError("llm-stream", <provider message>, 502)` with bytes appended before the error chunk preserved on disk
- **AND** a `usage` block SHALL append a `TokenUsageRecord` to the story's `_usage.json` with `chapter: <n>` and `model: <resolved model>`, included in the response or `null` when the upstream omitted `usage`

#### Scenario: Abort during continue preserves appended bytes

- **GIVEN** a continue request that has streamed three content deltas to the existing chapter tail
- **WHEN** the client sends `chat:abort` (or disconnects HTTP) before the stream completes
- **THEN** `executeContinue()` SHALL throw `ChatAbortError`, the chapter file SHALL contain the original pre-continue bytes followed by exactly the three deltas already written, the WS route SHALL send `{ type: "chat:aborted", id }`, and the HTTP route SHALL respond 499

#### Scenario: Mid-stream error during continue preserves appended bytes

- **GIVEN** a continue request that has streamed two content deltas and then receives an SSE error chunk (`error.message: "Provider connection lost"`)
- **WHEN** `executeContinue()` parses the error chunk
- **THEN** the function SHALL throw `ChatError("llm-stream", "Provider connection lost", 502)`, the chapter file SHALL contain the original pre-continue bytes followed by exactly the two deltas written before the error, the LLM interaction log SHALL include exactly one entry with `errorCode: "stream-error"`, the HTTP route SHALL respond 502 with the provider message in `detail`, and the WS route SHALL emit `{ type: "chat:error", id, detail: "Provider connection lost" }`

#### Scenario: Token usage record appended

- **GIVEN** a successful continue invocation whose upstream emits `usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }`
- **WHEN** the function returns
- **THEN** `_usage.json` for the story SHALL gain one new record with `chapter: <n>` (the same chapter number that received the appended bytes), `model: <resolved llmConfig.model>`, and the three token counts; AND the HTTP response (or `chat:done` envelope) SHALL include that record
