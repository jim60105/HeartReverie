# Spec Delta

## ADDED Requirements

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

The server SHALL accept WebSocket messages of up to 1 MiB (1,048,576 bytes). It SHALL close a connection that sends a larger message with code 1009, and the message SHALL NOT reach the message handler.

#### Scenario: Message above the limit
- **WHEN** a client sends a message of 1,048,577 bytes
- **THEN** the server SHALL close the connection with code 1009

#### Scenario: Longest chat message
- **WHEN** an authenticated client sends a JSON message whose `message` field has 100,000 characters that JSON writes as `\u0001`
- **THEN** the message SHALL reach the message handler

### Requirement: Limit for unread outgoing data

The server SHALL keep at most 1 MiB of outgoing WebSocket data per connection that the client has not read, except for a single message that is larger. When a client reaches this limit, the server SHALL send it nothing further and SHALL start to close the connection.

#### Scenario: Client never reads
- **WHEN** a client that has not authenticated sends pings without a pause and reads none of the answers
- **THEN** the server SHALL close the connection and release its slot before the authentication deadline

## MODIFIED Requirements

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
