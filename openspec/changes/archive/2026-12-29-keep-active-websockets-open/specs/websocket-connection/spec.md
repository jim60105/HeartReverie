## MODIFIED Requirements

### Requirement: Connection lifecycle management

The server SHALL track open WebSocket connections and release the subscription, timers and running generations of a connection when it closes. An authenticated connection that sends nothing for 60 seconds SHALL be closed with code 4002, but this idle timer SHALL NOT run before authentication or while a generation or a story subscription is active. A connection that does not authenticate within the auth deadline SHALL be closed with code 4002, and its messages SHALL NOT extend that deadline.

#### Scenario: Client disconnects during idle
- **WHEN** an authenticated client closes the WebSocket connection
- **THEN** the server SHALL clean up all subscriptions and monitoring intervals for that connection
- **AND** that cleanup SHALL be wired through the socket's `onClose` and `onError` callbacks, so an orderly close and an error event both dispose the connection state

#### Scenario: Client disconnects during LLM generation
- **WHEN** the WebSocket connection closes while a generation or plugin action that it started is running
- **THEN** the server SHALL abort it, including the request to the LLM provider
- **AND** a chapter file that a `chat:send`, `chat:resend` or `chat:continue` has opened SHALL keep the text written before the abort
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

### Requirement: JSON message protocol

All WebSocket messages SHALL be JSON text frames with a `type` string field as the discriminator. The server SHALL accept `auth`, `subscribe`, `chat:send`, `chat:continue`, `chat:resend`, `chat:abort`, `plugin-action:run` and `plugin-action:abort`, and SHALL ignore a message with any other `type` on an authenticated connection without an error response.

#### Scenario: Valid message parsed and dispatched
- **WHEN** the server receives `{ type: "subscribe", series: "s1", story: "n1" }`
- **THEN** the server SHALL parse the JSON, identify the message type as `subscribe`, and dispatch to the subscription handler

#### Scenario: Types of server messages
- **WHEN** the server sends a message
- **THEN** its `type` SHALL be one of `auth:ok`, `auth:error`, `chat:delta`, `chat:done`, `chat:error`, `chat:aborted`, `chapters:updated`, `chapters:content`, `plugin-action:delta`, `plugin-action:done`, `plugin-action:error`, `plugin-action:aborted` or `error`

#### Scenario: Unknown message type ignored
- **WHEN** the server receives `{ type: "unknown-type", data: "foo" }` on an authenticated connection
- **THEN** the server SHALL silently ignore the message without sending an error response or closing the connection

#### Scenario: Malformed JSON rejected
- **WHEN** the server receives a non-JSON text frame (e.g., `not valid json`)
- **THEN** the server SHALL respond with `{ type: "error", detail: "Invalid JSON" }` and SHALL NOT close the connection

#### Scenario: Abort message dispatched to handler
- **WHEN** the server receives `{ type: "chat:abort", id: "msg-1" }` while a generation with `id: "msg-1"` is active
- **THEN** the server SHALL parse the JSON, identify the message type as `chat:abort`, and dispatch to the abort handler
