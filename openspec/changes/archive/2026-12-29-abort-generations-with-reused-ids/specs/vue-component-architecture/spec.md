# vue-component-architecture

## MODIFIED Requirements

### Requirement: Shared WebSocket helper responsibilities

The helper SHALL encapsulate per-message-type subscriptions for delta / done / error / aborted via `onMessage`, guarded by a configurable correlation-id field (`"id"` or `"correlationId"`), a `watch(isConnected)` disconnect guard, one configurable timeout (default 900000 ms), and a unified `cleanup()` that clears the timer, stops the watcher, unsubscribes all four handlers, and clears the module-level current-id.

#### Scenario: cleanup runs before per-call callbacks and envelope ordering holds

- **WHEN** a done, error, or aborted message arrives
- **THEN** the handler SHALL call `cleanup()` before invoking its per-call callback
- **AND** the helper SHALL set the module-level current-id before subscribing and SHALL send the envelope last

#### Scenario: Duplicated timeouts and disconnect watchers are gone

- **WHEN** `useChatApi.ts` is searched after the change
- **THEN** `grep -c "setTimeout(" reader-src/src/composables/useChatApi.ts` SHALL be at most 2 and `grep -c "stopWatchClose" reader-src/src/composables/useChatApi.ts` SHALL be at most 1
