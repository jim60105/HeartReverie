# Spec delta: websocket-connection

## ADDED Requirements

### Requirement: Reader-only mode over the WebSocket

While `HEARTREVERIE_READER_ONLY` is `1`, the server SHALL handle only the message types `subscribe`, `chat:abort` and `plugin-action:abort` after the authentication, and SHALL refuse every other type, also an unknown one. It SHALL answer a refused message with `plugin-action:error` when it has a `correlationId`, with `chat:error` when it has an `id`, and with `error` otherwise.

#### Scenario: Generation
- **WHEN** an authenticated client sends `chat:send`, `chat:resend` or `chat:continue` with the id `1` in reader-only mode
- **THEN** the server SHALL answer with one `chat:error` that has the id `1` and a `detail`, and SHALL NOT start a generation

#### Scenario: Plugin action
- **WHEN** an authenticated client sends `plugin-action:run` in reader-only mode
- **THEN** the server SHALL answer with `plugin-action:error`, whose `problem` has the type `reader-only`

#### Scenario: Reading
- **WHEN** an authenticated client subscribes to a story in reader-only mode
- **THEN** the server SHALL send the same messages as without the variable

## MODIFIED Requirements

### Requirement: JSON message protocol

All WebSocket messages SHALL be JSON text frames with a `type` string field as the discriminator. The server SHALL accept `auth`, `subscribe`, `chat:send`, `chat:continue`, `chat:resend`, `chat:abort`, `plugin-action:run` and `plugin-action:abort`, and SHALL ignore a message with any other `type` on an authenticated connection without an error response. Reader-only mode answers it with an error instead.

#### Scenario: Valid message parsed and dispatched
- **WHEN** the server receives `{ type: "subscribe", series: "s1", story: "n1" }`
- **THEN** the server SHALL parse the JSON, identify the message type as `subscribe`, and dispatch to the subscription handler

#### Scenario: Types of server messages
- **WHEN** the server sends a message
- **THEN** its `type` SHALL be one of `auth:ok`, `auth:error`, `chat:delta`, `chat:done`, `chat:error`, `chat:aborted`, `chapters:updated`, `chapters:content`, `plugin-action:delta`, `plugin-action:done`, `plugin-action:error`, `plugin-action:aborted` or `error`

#### Scenario: Unknown message type ignored
- **WHEN** the server receives `{ type: "unknown-type", data: "foo" }` on an authenticated connection and `HEARTREVERIE_READER_ONLY` is not `1`
- **THEN** the server SHALL silently ignore the message without sending an error response or closing the connection

#### Scenario: Malformed JSON rejected
- **WHEN** the server receives a non-JSON text frame (e.g., `not valid json`)
- **THEN** the server SHALL respond with `{ type: "error", detail: "Invalid JSON" }` and SHALL NOT close the connection

#### Scenario: Abort message dispatched to handler
- **WHEN** the server receives `{ type: "chat:abort", id: "msg-1" }` while a generation with `id: "msg-1"` is active
- **THEN** the server SHALL parse the JSON, identify the message type as `chat:abort`, and dispatch to the abort handler
