# Streaming cancellation

## MODIFIED Requirements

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
