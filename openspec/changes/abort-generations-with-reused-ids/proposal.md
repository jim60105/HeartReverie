# Proposal

## Why

The server finds the controller of a running generation by the `id` that the client chose. When a client uses the same `id` for a second generation on the same connection, the second one replaces the entry of the first and removes it when it ends. `chat:abort` and closing the connection then no longer stop the first generation, which keeps using tokens. The reader creates a new `id` for every request, so this affects other clients only.

The type `WsClientMessage` of the server also lacks `chat:continue`, although the server handles it.

## What Changes

- The connection tracks each generation by its own signal. `chat:abort` stops every running generation with the given `id`.
- `writer/types/ws.ts` describes `chat:continue`, and `writer/types.ts` exports the type.
- The specs no longer say that an idle timeout can end a running generation, or that a generation continues after the connection is lost, and they name the real timeout of the reader.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `websocket-chat-streaming`: abort with an `id` that was used twice; corrections about idle timeout, lost connections and the timeout of the reader.
- `streaming-cancellation`: how the WebSocket route tracks its controllers; idle timeout.
- `continue-last-chapter`: how the connection tracks the controller of a continue request.
- `vue-component-architecture`: the timeout of the shared WebSocket helper of the reader.

## Impact

`writer/routes/ws-connection.ts`, `ws-chat.ts`, `ws-plugin-action.ts`, `writer/types/ws.ts`, `writer/types.ts` and two test files. The messages do not change. The effect is not visible in the reader, so the changelog does not mention it.

## Batch:

- depends-on: none
