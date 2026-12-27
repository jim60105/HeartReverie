# Spec Delta

## MODIFIED Requirements

### Requirement: Debug SSE lifecycle and no-replay contract


The server SHALL track every `/api/_debug/hooks/stream` subscriber, detect client disconnects within at most one 30-second heartbeat interval, and release its emitter subscription and buffers. A heartbeat comment SHALL be written at least every 30 seconds.

SSE SHALL be replay-free: a reconnecting client receives only events emitted after connect, the `Last-Event-ID` header SHALL be ignored, no `id:` lines are emitted, and no server-side history exists beyond the ring buffer.

#### Scenario: SSE emits heartbeats when idle

- **GIVEN** an authenticated SSE connection with no dispatch activity for 30+ seconds
- **WHEN** the heartbeat interval elapses
- **THEN** the server SHALL write at least one SSE comment line (`: heartbeat\n\n` or equivalent) to keep the connection alive

#### Scenario: Client disconnect releases subscriber resources

- **GIVEN** an authenticated SSE subscriber connected to `/api/_debug/hooks/stream`
- **WHEN** the client closes the connection (TCP FIN, browser tab close, or network drop)
- **THEN** the server SHALL detect the disconnect within at most one heartbeat interval (≤ 30 seconds), including via `req.signal.aborted` or the equivalent close signal
- **AND** the server SHALL unsubscribe the connection from the dispatcher's event emitter, release any per-connection buffers, and SHALL NOT continue to append events for that subscriber
- **AND** a subsequent `dispatch()` SHALL NOT cause writes to the closed connection (no leaked file descriptor or memory)

#### Scenario: Reconnecting client receives no replay; Last-Event-ID is ignored

- **GIVEN** a client previously connected to `/api/_debug/hooks/stream`, received some events, disconnected, and is now reconnecting
- **AND** the reconnect request includes a `Last-Event-ID` header (or any `id:` cursor value)
- **WHEN** the server accepts the new connection
- **THEN** the server SHALL ignore the `Last-Event-ID` header (no buffered events from before reconnect SHALL be replayed)
- **AND** the new connection SHALL receive ONLY events corresponding to `dispatch()` calls that complete after the (re)connection is established
- **AND** the server SHALL NOT emit `id:` lines in the SSE payload (the protocol intentionally provides no replay mechanism; clients needing recent history SHALL query the aggregate endpoint instead)
