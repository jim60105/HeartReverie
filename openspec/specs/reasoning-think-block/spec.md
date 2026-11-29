# Reasoning Think Block

## Purpose

Defines how upstream LLM reasoning text deltas are extracted from SSE chunks and streamed into chapter files framed by `<think>...</think>` tags, while keeping reasoning text out of the HTTP response envelope, the `aiContent` accumulator, and the `response-stream` plugin hook chain.

## Requirements

### Requirement: Reasoning text streamed into chapter `<think>` block

`executeChat()` SHALL extract upstream reasoning text from each parsed SSE chunk and stream it into the chapter file framed by `<think>` and `</think>` tags, following the per-chunk priority order in the scenarios; the Responses transport's `llm-api-transport` reasoning events use the same framing. The block sits between the `user-message` `pre-write` block and the model content. Turns without reasoning add no `<think>` bytes and stay byte-identical to today's format.

#### Scenario: Reasoning text written before content text

- **GIVEN** the upstream LLM streams two SSE chunks `data: {"choices":[{"delta":{"reasoning":"Let me think. "}}]}` and `data: {"choices":[{"delta":{"reasoning":"Three r's."}}]}`, then two chunks `data: {"choices":[{"delta":{"content":"There are "}}]}` and `data: {"choices":[{"delta":{"content":"three r's."}}]}`, then `data: [DONE]`
- **WHEN** `executeChat()` processes the stream
- **THEN** the chapter file SHALL contain (in this exact byte order) `<user_message>\n{message}\n</user_message>\n\n<think>\nLet me think. Three r's.\n</think>\n\nThere are three r's.`
- **AND** `executeChat()` SHALL live in `writer/lib/chat-shared.ts`

#### Scenario: Reasoning text via reasoning_details fallback

- **GIVEN** the upstream LLM streams `data: {"choices":[{"delta":{"reasoning_details":[{"type":"reasoning.text","text":"Counting letters."},{"type":"reasoning.signature","signature":"abc"}]}}]}` followed by a content chunk and `[DONE]`
- **WHEN** `executeChat()` processes the stream and `delta.reasoning` is absent
- **THEN** the chapter file `<think>` block SHALL contain `Counting letters.` (the signature item is silently skipped, no error is logged)

#### Scenario: No reasoning emitted produces no `<think>` block

- **GIVEN** an upstream LLM that emits only `delta.content` chunks (no `delta.reasoning`, no `delta.reasoning_details`)
- **WHEN** `executeChat()` processes the stream
- **THEN** the chapter file SHALL contain no `<think>` opening tag, no `</think>` closing tag, and SHALL be byte-identical to the pre-change chapter file format for that prompt/response pair

#### Scenario: Reasoning text via reasoning_content
- **GIVEN** the upstream LLM streams `data: {"choices":[{"delta":{"reasoning_content":"Thinking."}}]}` followed by `data: {"choices":[{"delta":{"content":"Answer."}}]}` and `[DONE]` over Chat Completions
- **WHEN** `executeChat()` processes the stream and `delta.reasoning` is absent
- **THEN** the chapter file SHALL contain `<think>\nThinking.\n</think>\n\nAnswer.` after the user-message block

#### Scenario: Reasoning extraction priority order

- **GIVEN** a parsed delta where `parsed.choices[0].delta.reasoning` is a string of length > 0
- **WHEN** `executeChat()` derives the chunk's reasoning text
- **THEN** that string SHALL be used, taking precedence over `reasoning_content` and `reasoning_details`
- **AND** when `reasoning` is absent, a `reasoning_content` string of length > 0 SHALL be used instead
- **AND** otherwise an array `reasoning_details` SHALL contribute the in-order concatenation of every element's `text` where `typeof element.text === "string" && element.text.length > 0`, skipping elements with only `signature` or `format` fields without error
- **AND** otherwise the chunk SHALL be treated as having no reasoning text
- **AND** the lower-priority sources SHALL be named `parsed.choices[0].delta.reasoning_content` then `parsed.choices[0].delta.reasoning_details`

#### Scenario: Chapter file layout frames reasoning between user message and content

- **GIVEN** a turn that streamed reasoning text `R` and model content `C`
- **WHEN** the chapter file is written
- **THEN** it SHALL read `<user_message>\n{user message}\n</user_message>\n\n<think>\nR\n</think>\n\nC`, with the `user-message` `pre-write` block unchanged
- **AND** that leading block SHALL be produced by the existing `user-message` `plugin's` `pre-write` hook

### Requirement: `<think>` state machine handles open/close transitions

`executeChat()` SHALL maintain a single `inThinkBlock: boolean` flag, initially `false`, transitioning it per SSE chunk with the exact byte sequences in the scenarios. Chunks carrying both reasoning and content write reasoning first, then the closer, then content through `persistChunk`, which dispatches `response-stream` and writes transformed bytes.

#### Scenario: Interleaved reasoning and content emit multiple `<think>` blocks

- **GIVEN** the upstream LLM emits chunks in this order: `reasoning:"A"`, `content:"X"`, `reasoning:"B"`, `content:"Y"`, then `[DONE]`
- **WHEN** `executeChat()` processes the stream
- **THEN** the chapter file SHALL contain (after the `<user_message>` block) `<think>\nA\n</think>\n\nX<think>\nB\n</think>\n\nY` — i.e. each contiguous reasoning burst gets its own `<think>...</think>\n\n` block

#### Scenario: State transitions per chunk

- **GIVEN** `inThinkBlock === false`
- **WHEN** reasoning text is observed
- **THEN** the bytes `<think>\n` plus the reasoning text SHALL be written and `inThinkBlock` SHALL become `true`
- **AND** the flag assignment after the opener SHALL be `inThinkBlock = true`
- **AND** when reasoning text is observed while `inThinkBlock === true`, only the reasoning bytes SHALL be written
- **AND** when a content delta is observed while `inThinkBlock === true`, the bytes `\n</think>\n\n` SHALL be written (the leading `\n` placing `</think>` on its own line even without a trailing newline in the reasoning), `inThinkBlock` SHALL become `false`, and the content delta SHALL be processed through `persistChunk`
- **AND** the flag assignment after the closer SHALL be `inThinkBlock = false`
- **AND** when a content delta is observed while `inThinkBlock === false`, it SHALL be processed through `persistChunk` as today

#### Scenario: Single SSE chunk carrying both reasoning and content

- **GIVEN** the upstream LLM emits one chunk `data: {"choices":[{"delta":{"reasoning":"A","content":"X"}}]}` followed by `[DONE]`
- **WHEN** `executeChat()` processes the chunk
- **THEN** the chapter file SHALL contain (after the `<user_message>` block) `<think>\nA\n</think>\n\nX` — reasoning first, then close, then content. `onDelta` SHALL receive bytes in that exact order.

### Requirement: `<think>` block closed on every streaming exit path

The streaming `finally` that calls `file.close()` SHALL write a newline, `</think>`, and one trailing newline when `inThinkBlock` is still `true`, on every exit path: clean completion, client abort (`ChatAbortError`), mid-stream `ChatError("llm-stream", ...)`, or any other throw. The write SHALL be wrapped in a nested try/finally so cleanup failures cannot mask the primary error or skip `file.close()`, and a failed cleanup SHALL be WARN-logged and suppressed.

#### Scenario: Reasoning-only stream is treated as no-content error

- **GIVEN** the upstream LLM emits two reasoning chunks then `[DONE]` (zero content chunks)
- **WHEN** `executeChat()` processes the stream
- **THEN** the streaming `finally` SHALL detect `inThinkBlock === true` and write `\n</think>\n` before `file.close()`; the chapter file on disk SHALL be syntactically valid (`<user_message>...</user_message>\n\n<think>\n...\n</think>\n`); `executeChat()` SHALL throw `ChatError("no-content", ..., 502)` exactly as it does today; the LLM-interaction-log entry SHALL include `reasoningLength` matching the streamed reasoning text length

#### Scenario: Abort during reasoning closes the `<think>` block

- **GIVEN** the upstream LLM has streamed one reasoning chunk and the chapter file currently contains `<user_message>...</user_message>\n\n<think>\n<partial>` on disk
- **WHEN** `signal.aborted === true` triggers the narrowed abort catch around `reader.read()` (per the `streaming-cancellation` capability)
- **THEN** the streaming `finally` SHALL write `\n</think>\n` (wrapped in nested try/finally so a write failure cannot mask `ChatAbortError` nor prevent `file.close()`), then `file.close()` SHALL run, then the dedicated abort cleanup branch SHALL emit the LLM-interaction-log entry and `ChatAbortError` SHALL be thrown — leaving on disk a complete `<user_message>...</user_message>\n\n<think>\n<partial>\n</think>\n` chapter file. `onDelta` SHALL have received the `\n</think>\n` cleanup bytes before the abort propagates.

#### Scenario: Mid-stream error during reasoning closes the `<think>` block

- **GIVEN** the upstream LLM has streamed one reasoning chunk and then a chunk whose `error` field is populated (per the `streaming-cancellation` capability's mid-stream-error requirement)
- **WHEN** `handlePayload` throws `ChatError("llm-stream", <provider message>, 502)`
- **THEN** the streaming `finally` SHALL write `\n</think>\n` (with the same nested-try/finally protection), then `file.close()` SHALL run, then the `ChatError` SHALL propagate to the route handler — leaving on disk a complete `<user_message>...</user_message>\n\n<think>\n<partial>\n</think>\n` chapter file

### Requirement: Reasoning text bypasses content hooks and `aiContent`

Reasoning text SHALL NOT pass through the `response-stream` hook nor be appended to `aiContent`, so `post-response` handlers observe today's `content`. `ChatResult.content` and the HTTP `POST /chat` `content` SHALL remain `preContent + aiContent`: including the `pre-write` `<user_message>` block, excluding `<think>` markup and reasoning text. The chapter file therefore holds more bytes and remains the source of truth for cross-turn prompts.

#### Scenario: `ChatResult.content` envelope excludes `<think>` text but includes `<user_message>`

- **GIVEN** a chat turn that streamed both reasoning text `A` and content `X`, producing a chapter file containing `<user_message>\n{message}\n</user_message>\n\n<think>\nA\n</think>\n\nX`
- **WHEN** the HTTP route handler responds with the JSON completion envelope
- **THEN** the response body's `content` field SHALL be `<user_message>\n{message}\n</user_message>\n\nX` (or whatever the `response-stream` hook chain transformed `X` into) — it SHALL include the `<user_message>` block and the model content, but SHALL NOT contain `<think>`, the reasoning text `A`, or the closing tag
- **AND** `ChatResult.content` `CONTINUES` to include the `<user_message>` block produced by `pre-write` hooks

#### Scenario: `response-stream` hook is not dispatched for reasoning

- **GIVEN** a `response-stream` hook handler that mutates `context.chunk` to uppercase any chunk it receives (e.g. via the context-compaction or a test plugin)
- **WHEN** a reasoning delta with text `"thinking..."` is processed by `executeChat()`
- **THEN** the chapter file SHALL contain `thinking...` (lowercase) inside the `<think>` block — the hook SHALL NOT have been invoked for the reasoning delta. Subsequent content deltas SHALL still be passed through the hook as today.

### Requirement: `onDelta` mirrors reasoning bytes written to the chapter file

Reasoning deltas SHALL be forwarded to `onDelta` (when provided) byte-for-byte as written to the chapter file, including the `<think>` opener and `</think>` closer, so the WebSocket `chat:delta` envelope carries the full chapter-file-equivalent stream and the frontend `thinking` plugin can fold reasoning live.

#### Scenario: WebSocket / `onDelta` receives reasoning bytes verbatim

- **GIVEN** a chat turn whose first reasoning delta is the string `"think1"` and whose first content delta is `"answer1"`
- **WHEN** the WebSocket `onDelta` callback is provided to `executeChat()`
- **THEN** `onDelta` SHALL be invoked at least once with `"<think>\n"` + `"think1"` content (potentially split across calls), then with `"\n</think>\n\n"`, then with `"answer1"` (potentially as multiple `chat:delta` envelopes)
- **AND** the frontend `thinking` plugin's `frontend-render` hook SHALL be able to fold reasoning live as it streams

### Requirement: Reasoning length recorded in LLM interaction log

The LLM interaction log entry written on chat completion (success, abort, no-content, or mid-stream error) SHALL include an optional numeric `reasoningLength`: the total UTF-16 code-unit count (`string.length`) of reasoning text streamed that turn, excluding `<think>` framing and paralleling `aiContentLength`. With no reasoning it SHALL be `0` or omitted, never `null`/`undefined` when present.

#### Scenario: Successful turn with reasoning logs reasoningLength

- **GIVEN** a successful chat turn that streamed 42 characters of reasoning text and 100 characters of model content
- **WHEN** the success log entry is emitted
- **THEN** the entry SHALL include `reasoningLength: 42` (or omit the field if zero, but it SHALL NOT be set to `null`)

#### Scenario: Abort during reasoning logs partial reasoningLength

- **GIVEN** a chat turn that streamed 17 characters of reasoning text before the client aborted
- **WHEN** the abort log entry is emitted
- **THEN** the entry SHALL include `reasoningLength: 17` alongside the existing `aborted: true`, `latencyMs`, and `partialLength` fields
