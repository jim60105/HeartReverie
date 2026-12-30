# WebSocket Connection

## Purpose

Provides a persistent WebSocket connection between the frontend and backend for real-time bidirectional communication, including first-message authentication, a JSON message protocol, connection lifecycle management, and story subscription for chapter updates.

## Requirements

### Requirement: WebSocket upgrade endpoint

The backend SHALL expose a WebSocket upgrade endpoint at `GET /api/ws` using Hono's `upgradeWebSocket()` helper. The endpoint SHALL upgrade the HTTP connection to a WebSocket connection. The endpoint SHALL NOT require authentication headers on the upgrade request itself — authentication is handled via the first WebSocket message.

#### Scenario: Successful WebSocket upgrade
- **WHEN** a client sends a GET request to `/api/ws` with appropriate WebSocket upgrade headers
- **THEN** the server SHALL upgrade the connection to a WebSocket and keep it open awaiting the authentication message

#### Scenario: Non-WebSocket request to upgrade endpoint
- **WHEN** a client sends a regular HTTP GET to `/api/ws` without WebSocket upgrade headers
- **THEN** the server SHALL return HTTP 404

### Requirement: First-message authentication

The first message on a new connection MUST be `{ type: "auth", passphrase: string }`; any other type is a protocol violation: the server SHALL respond `{ type: "error", detail: "Not authenticated" }` and close the connection with code 4001. Passphrases SHALL be compared in constant time (`timingSafeEqual`): success replies `{ type: "auth:ok" }` and marks the connection authenticated; failure replies `{ type: "auth:error", detail: string }` and closes with code 4001.

#### Scenario: Valid passphrase authenticates connection
- **WHEN** the client sends `{ type: "auth", passphrase: "correct-passphrase" }` as its first message
- **THEN** the server SHALL respond with `{ type: "auth:ok" }` and the connection SHALL be marked as authenticated

#### Scenario: Invalid passphrase closes connection
- **WHEN** the client sends `{ type: "auth", passphrase: "wrong-passphrase" }` as its first message
- **THEN** the server SHALL respond with `{ type: "auth:error", detail: "Invalid passphrase" }` and close the connection with code 4001

#### Scenario: Non-auth message before authentication closes the socket
- **WHEN** the client sends `{ type: "chat:send", ... }` (or any non-`auth` type) before sending an auth message
- **THEN** the server SHALL respond with `{ type: "error", detail: "Not authenticated" }`, SHALL NOT process the message, **and SHALL close the connection with code 4001**
- **AND** a first frame delivered as an `ArrayBuffer` (or any other non-string binary payload) SHALL be treated as a protocol violation and closed with code 1003 before any size measurement, so no binary auth attempt is parsed

### Requirement: Pre-authentication payload guard

Before parsing any inbound message on an unauthenticated connection, the server SHALL enforce a small fixed pre-auth payload byte cap, sized to the `auth` envelope with margin, and SHALL accept only JSON text frames. The cap SHALL be measured on the payload delivered to the message handler, not on individual wire frames, and an exceeding payload SHALL close the connection with code 1009 before `JSON.parse` is invoked.

#### Scenario: Oversized pre-auth payload rejected before parsing
- **WHEN** an unauthenticated client sends a message payload whose byte length exceeds the pre-auth cap
- **THEN** the server SHALL close the connection with code 1009 without invoking `JSON.parse` on the payload
- **AND** the cap SHALL apply only before authentication, with the existing post-auth `MAX_MESSAGE_LENGTH` chat-message limit unchanged, because Hono's `bodyLimit` middleware does not apply to WebSocket payloads

#### Scenario: Binary pre-auth frame rejected before size measurement
- **WHEN** an unauthenticated client sends a non-string (binary) frame of up to 1 MiB before authenticating
- **THEN** the server SHALL close the connection with code 1003 without measuring it against the string byte cap and without invoking `JSON.parse`, so a large binary payload cannot bypass the pre-auth cap
- **AND** the frame SHALL be rejected before the byte-cap measurement because measuring a binary frame's string length would under-count it (`String(blob)` yields `"[object Blob]"`)
- **AND** a larger frame SHALL be closed with code 1009 before it reaches the message handler, as for every connection

#### Scenario: A normal auth message is within the pre-auth cap
- **WHEN** an unauthenticated client sends a well-formed `{ type: "auth", passphrase: "…" }` message of realistic size
- **THEN** the payload SHALL be under the pre-auth cap (the legitimate `auth` message is well under 1 KiB) and SHALL be parsed and processed normally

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

### Requirement: Connection lifecycle management

The server SHALL track open WebSocket connections and release the subscription, timers and running generations of a connection when it closes. An authenticated connection that sends nothing for 60 seconds SHALL be closed with code 4002, but this idle timer SHALL NOT run before authentication or while a generation or a story subscription is active. A connection that does not authenticate within the auth deadline SHALL be closed with code 4002, and its messages SHALL NOT extend that deadline.

#### Scenario: Client disconnects during idle
- **WHEN** an authenticated client closes the WebSocket connection
- **THEN** the server SHALL clean up all subscriptions and monitoring intervals for that connection
- **AND** that cleanup SHALL be wired through the socket's `onClose` and `onError` callbacks, so an orderly close and an error event both dispose the connection state

#### Scenario: Client disconnects during LLM generation
- **WHEN** the WebSocket connection closes while a generation or plugin action that it started is running
- **THEN** the server SHALL abort it, including the request to the LLM provider
- **AND** a chapter file that a `chat:send` or `chat:continue` has opened SHALL keep the text written before the abort, and a `chat:resend` SHALL restore the old chapter
- **AND** a plugin action aborted while its response arrives SHALL leave the chapter files unchanged

#### Scenario: Server detects stale connection
- **WHEN** an authenticated connection without a running generation and without a story subscription sends no message for 60 seconds
- **THEN** the server SHALL close the connection with code 4002 and clean up associated state

#### Scenario: Idle timer pauses during a generation
- **WHEN** a generation or plugin action runs for more than 60 seconds on a connection without a subscription, and the client sends nothing meanwhile
- **THEN** the server SHALL keep the connection open until it has sent the final message of that generation
- **AND** the 60 seconds SHALL start anew when neither a generation nor a subscription is active any more

#### Scenario: Idle timer pauses during a subscription
- **WHEN** a client subscribes to a story and then sends nothing for more than 60 seconds
- **THEN** the server SHALL keep the connection open

#### Scenario: Unauthenticated connection closed at the auth deadline despite pre-auth frames
- **WHEN** a connection is upgraded and the client sends nothing, or only text frames within the pre-auth cap that are not JSON objects with a `type`, until the auth deadline
- **THEN** the server SHALL close the connection with code 4002 regardless of how many pre-auth frames were sent, because pre-auth frames do not reset the auth deadline

#### Scenario: Authentication success replaces the auth deadline with the idle timer
- **WHEN** a connection completes authentication
- **THEN** the server SHALL clear the auth-deadline timer and start the 60-second idle timer, which every inbound message restarts unless a generation or a story subscription is active

### Requirement: Concurrent connection cap

The server SHALL enforce a global cap on the number of open WebSocket connections. A connection SHALL count from the moment its WebSocket is open until its first close or error event, or until the server closes it to make room, exactly once. A request to `/api/ws` that is not upgraded SHALL NOT count, whatever its method and headers. At the cap, the server SHALL close a new connection with code 1013 (Try Again Later) unless an unauthenticated connection makes room for it.

#### Scenario: Concurrent-connection cap rejects excess upgrades
- **WHEN** authenticated connections hold all slots and a new client opens a WebSocket
- **THEN** the server SHALL close the new connection with code 1013 and SHALL NOT increase the live count beyond the cap

#### Scenario: Live count decrements on close so the cap recovers
- **WHEN** a connection that counted toward the cap is closed
- **THEN** the server SHALL decrement the live-connection count exactly once, allowing a subsequent connection to stay open

#### Scenario: Error-then-close releases the count exactly once
- **WHEN** a counted connection emits an `error` event and then a `close` event (or vice versa)
- **THEN** the server SHALL release the count exactly once across both events, and the live count SHALL NOT go negative

#### Scenario: Requests that are not upgraded hold no slot
- **WHEN** clients send more GET, HEAD or incomplete upgrade requests to `/api/ws` than the cap allows connections
- **THEN** the live count SHALL stay at zero
- **AND** a client that then opens a WebSocket and authenticates SHALL stay connected

#### Scenario: Many connections open at the same time
- **WHEN** more clients than the cap allows open a WebSocket at the same time
- **THEN** the live count SHALL NOT exceed the cap
- **AND** the server SHALL close every connection without a slot with code 1013

### Requirement: Story subscription

An authenticated client SHALL send `{ type: "subscribe", series: string, story: string }` for a story's chapter directory. The server SHALL poll that directory once per second and push `{ type: "chapters:updated", series, story, count }` when the chapter count changes, and `{ type: "chapters:content", series, story, chapter, content }` when the last chapter's content changes. Only one subscription SHALL be active per connection; a new `subscribe` SHALL replace the previous one.

#### Scenario: Subscribe to chapter updates
- **WHEN** an authenticated client sends `{ type: "subscribe", series: "s1", story: "n1" }`
- **THEN** the server SHALL start monitoring the chapter directory for `s1/n1` and push update messages when changes are detected

#### Scenario: New chapter detected via server polling
- **WHEN** a new chapter file appears in the monitored story directory
- **THEN** the server SHALL push `{ type: "chapters:updated", series: "s1", story: "n1", count: 6 }` within 1 second

#### Scenario: Subscription replacement
- **WHEN** a client sends `subscribe` for story A, then sends `subscribe` for story B
- **THEN** the server SHALL stop monitoring story A and start monitoring story B; only story B updates SHALL be pushed

### Requirement: Unauthenticated connections make room at the cap

When the cap is reached and a WebSocket opens, the server SHALL close the oldest connection that has not authenticated, with code 1013, and SHALL give its slot to the new connection. An authenticated connection SHALL NOT lose its slot to a new one.

#### Scenario: Silent connections do not lock out a client with the passphrase
- **GIVEN** connections that have not authenticated hold all slots
- **WHEN** another client connects and sends the right passphrase
- **THEN** the server SHALL close the oldest connection that has not authenticated with code 1013
- **AND** the new client SHALL receive `{ type: "auth:ok" }`

#### Scenario: Authenticated connections keep their slots
- **GIVEN** authenticated connections hold all slots
- **WHEN** another client connects
- **THEN** the server SHALL close the new connection with code 1013
- **AND** the authenticated connections SHALL stay open

### Requirement: Largest WebSocket message

The server SHALL accept WebSocket messages of up to 1 MiB (1,048,576 bytes) on an authenticated connection. Before authentication, the smaller cap of the pre-authentication payload guard SHALL apply. On every connection, the server SHALL close the connection with code 1009 when a message is larger than 1 MiB, and that message SHALL NOT reach the message handler.

#### Scenario: Message above the limit
- **WHEN** a client sends a message of 1,048,577 bytes
- **THEN** the server SHALL close the connection with code 1009

#### Scenario: Message at the limit
- **WHEN** an authenticated client sends a message of 1,048,576 bytes
- **THEN** the message SHALL reach the message handler

#### Scenario: Longest chat message
- **WHEN** an authenticated client sends a JSON message whose `message` field has 100,000 characters that JSON writes as `\u0001`
- **THEN** the message SHALL reach the message handler

### Requirement: Limit for unread outgoing data

The server SHALL limit the outgoing WebSocket data that it keeps for a client that does not read to 1 MiB per connection, plus the one message that passes the limit. When the server has another message for a connection above this limit, it SHALL NOT queue that message and SHALL start to close the connection.

#### Scenario: Client never reads
- **WHEN** a client that has not authenticated sends pings without a pause and reads none of the answers
- **THEN** the server SHALL close the connection and release its slot before the authentication deadline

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
