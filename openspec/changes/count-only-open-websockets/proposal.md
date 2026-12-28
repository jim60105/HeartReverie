# Proposal

## Why

Every GET or HEAD request to `/api/ws` takes a slot of the WebSocket cap, also when it never becomes a WebSocket, and such a slot is never released. After 256 requests without a passphrase, the server closes every WebSocket until it is restarted.

Three more gaps on the same route need no passphrase either:

- Clients that connect and stay silent hold all slots for up to 30 seconds, and can connect again.
- Bun buffers a message of up to 16 MiB before the route can check who sends it. In a test, 40 unauthenticated connections raised the memory of the server from 53 MB to 687 MB.
- Bun keeps up to 16 MiB of answers for a client that never reads. 40 such connections raised the memory to 839 MB.

## What Changes

- A connection takes its slot when its WebSocket is open, and releases it once.
- At the cap, a new connection replaces the oldest connection that has not authenticated. Without such a connection, the server closes the new one with code 1013, as it does today.
- The server closes a connection that sends a message larger than 1 MiB with code 1009. The longest chat message needs less.
- The server keeps at most 1 MiB of outgoing data for a client that does not read, and then closes the connection.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `websocket-connection`: which connections count, which one makes room, and the limits for incoming and outgoing data.

## Impact

- `writer/routes/ws.ts`, `writer/routes/ws-connection.ts`, `writer/runtime/http-bun.ts` and `tests/writer/routes/ws_test.ts`.
- `repair-docs-and-skill-links` adds the changelog entry, under "Security".

## Batch:

- depends-on: none

No file overlaps with the other changes of the batch. `correct-outdated-specs` changes another requirement of `websocket-connection`.
