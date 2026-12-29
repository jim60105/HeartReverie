# Proposal

## Why

The server closes a WebSocket 60 seconds after the last message of the client, even while a story is open or the LLM is still answering. The timer is armed when a message arrives, and nothing stops it when that message starts a generation or a subscription. A chat on a connection without a subscription lost its last part this way: 60 of 75 parts arrived.

The spec also says that a generation continues after the client has disconnected. The server aborts it on purpose, to save tokens.

## What Changes

- The idle timer does not run while a generation, a plugin action or a story subscription is active. It starts anew when none is active any more.
- The spec states that a disconnect aborts running generations, and names every message type that the server accepts.
- A test covers the count of open connections when an `error` event comes before the `close` event.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `websocket-connection`: idle timer, disconnect during a generation, accepted message types.

## Impact

`writer/routes/ws-connection.ts`, its tests, and one line of `AGENTS.md`. The protocol does not change.

## Batch:

- depends-on: none

No file and no requirement overlaps with another change of the batch. `ship-only-runtime-files` adds the changelog entry.
