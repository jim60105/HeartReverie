# WebSocket Connection

## Purpose

Provides a persistent WebSocket connection between the frontend and backend for real-time bidirectional communication, including first-message authentication, a JSON message protocol, connection lifecycle management, and story subscription for chapter updates.

## Requirements

### Requirement: WebSocket upgrade endpoint

The backend SHALL expose a WebSocket upgrade endpoint at `GET /api/ws` using Hono's `upgradeWebSocket()` helper from `hono/deno`. The endpoint SHALL upgrade the HTTP connection to a WebSocket connection. The endpoint SHALL NOT require authentication headers on the upgrade request itself — authentication is handled via the first WebSocket message.

#### Scenario: Successful WebSocket upgrade
- **WHEN** a client sends a GET request to `/api/ws` with appropriate WebSocket upgrade headers
- **THEN** the server SHALL upgrade the connection to a WebSocket and keep it open awaiting the authentication message

#### Scenario: Non-WebSocket request to upgrade endpoint
- **WHEN** a client sends a regular HTTP GET to `/api/ws` without WebSocket upgrade headers
- **THEN** the server SHALL return HTTP 426 Upgrade Required

### Requirement: First-message authentication

The first message on a new connection MUST be `{ type: "auth", passphrase: string }`; any other type is a protocol violation: the server SHALL respond `{ type: "error", detail: "Not authenticated" }` and close the connection with code 4001. Passphrases SHALL be compared in constant time (`@std/crypto/timing-safe-equal`): success replies `{ type: "auth:ok" }` and marks the connection authenticated; failure replies `{ type: "auth:error", detail: string }` and closes with code 4001.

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
- **WHEN** an unauthenticated client sends a non-string (binary) frame of any size before authenticating
- **THEN** the server SHALL close the connection with code 1003 without measuring it against the string byte cap and without invoking `JSON.parse`, so a large binary payload cannot bypass the pre-auth cap
- **AND** the frame SHALL be rejected before the byte-cap measurement because measuring a binary frame's string length would under-count it (`String(blob)` yields `"[object Blob]"`)

#### Scenario: A normal auth message is within the pre-auth cap
- **WHEN** an unauthenticated client sends a well-formed `{ type: "auth", passphrase: "…" }` message of realistic size
- **THEN** the payload SHALL be under the pre-auth cap (the legitimate `auth` message is well under 1 KiB) and SHALL be parsed and processed normally

### Requirement: JSON message protocol

All WebSocket messages SHALL be JSON text frames with a `type` string field as the discriminator. Client-to-server message types SHALL be: `auth`, `chat:send`, `chat:resend`, `chat:abort`, `subscribe`. Server-to-client message types SHALL be: `auth:ok`, `auth:error`, `chat:delta`, `chat:done`, `chat:error`, `chat:aborted`, `chapters:updated`, `chapters:content`, `error`. Messages with unknown `type` values SHALL be silently ignored (no error response).

#### Scenario: Valid message parsed and dispatched
- **WHEN** the server receives `{ type: "subscribe", series: "s1", story: "n1" }`
- **THEN** the server SHALL parse the JSON, identify the message type as `subscribe`, and dispatch to the subscription handler

#### Scenario: Unknown message type ignored
- **WHEN** the server receives `{ type: "unknown-type", data: "foo" }`
- **THEN** the server SHALL silently ignore the message without sending an error response or closing the connection

#### Scenario: Malformed JSON rejected
- **WHEN** the server receives a non-JSON text frame (e.g., `not valid json`)
- **THEN** the server SHALL respond with `{ type: "error", detail: "Invalid JSON" }` and SHALL NOT close the connection

#### Scenario: Abort message dispatched to handler
- **WHEN** the server receives `{ type: "chat:abort", id: "msg-1" }` while a generation with `id: "msg-1"` is active
- **THEN** the server SHALL parse the JSON, identify the message type as `chat:abort`, and dispatch to the abort handler

### Requirement: Connection lifecycle management

The server SHALL track active WebSocket connections and clean up its authentication flag, subscriptions, and monitoring intervals on close. Unexpected disconnections SHALL be handled gracefully: an in-progress LLM generation SHALL continue writing to disk. Every newly upgraded connection SHALL authenticate within an auth deadline or be closed with code 4002; the 60-second idle timer SHALL NOT run before authentication, and pre-auth inbound messages SHALL NOT reset the auth deadline.

#### Scenario: Client disconnects during idle
- **WHEN** an authenticated client closes the WebSocket connection
- **THEN** the server SHALL clean up all subscriptions and monitoring intervals for that connection
- **AND** that cleanup SHALL be wired through the socket's `onClose` and `onError` callbacks, so an orderly close and an error event both dispose the connection state

#### Scenario: Client disconnects during LLM generation
- **WHEN** the WebSocket connection is lost while the server is streaming LLM output
- **THEN** the server SHALL continue writing LLM chunks to the chapter file on disk and SHALL NOT abort the generation

#### Scenario: Server detects stale connection
- **WHEN** an authenticated WebSocket connection has not sent any message (including pong) for 60 seconds
- **THEN** the server SHALL close the connection with code 4002 and clean up associated state

#### Scenario: Unauthenticated connection closed at the auth deadline despite pre-auth frames
- **WHEN** a connection is upgraded and the client sends only non-`auth` frames (or nothing) and never authenticates within the auth deadline
- **THEN** the server SHALL close the connection with code 4002 regardless of how many pre-auth frames were sent, because pre-auth frames do not reset the auth deadline

#### Scenario: Authentication success replaces the auth deadline with the idle timer
- **WHEN** a connection completes authentication
- **THEN** the server SHALL clear the auth-deadline timer and start the existing 60-second idle timeout (reset by inbound activity), whose behaviour for authenticated connections is otherwise unchanged

### Requirement: Concurrent connection cap

The server SHALL enforce a global cap on the number of concurrent live WebSocket connections. At the cap it SHALL refuse a new connection, rejecting the HTTP upgrade when the cap is known beforehand, else accepting then immediately closing with code 1013 (Try Again Later). The live count SHALL use exactly-once per-connection accounting: counted once on admission and released once on the first close-or-error event, so ordering and callback-less upgrade paths cannot leak or double-release it.

#### Scenario: Concurrent-connection cap rejects excess upgrades
- **WHEN** the number of live WebSocket connections is already at the configured cap and a new client attempts `GET /api/ws`
- **THEN** the server SHALL reject or immediately close the new connection (close code 1013) and SHALL NOT increase the live count beyond the cap

#### Scenario: Live count decrements on close so the cap recovers
- **WHEN** a connection that counted toward the cap (incremented exactly once on admission) is closed
- **THEN** the server SHALL decrement the live-connection count exactly once, allowing a subsequent upgrade to succeed

#### Scenario: Error-then-close releases the count exactly once
- **WHEN** a counted connection emits an `error` event and then a `close` event (or vice versa)
- **THEN** the server SHALL release the count exactly once across both events (idempotent release), and the live count SHALL NOT go negative or be double-decremented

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
