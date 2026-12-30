# Spec delta: websocket-chat-streaming

## MODIFIED Requirements

### Requirement: Frontend WS chat request lifecycle preserves client-observable behavior under the shared wrapper

When the `useChatApi` WebSocket wrappers for `chat:send`, `chat:resend`, and `chat:continue` are consolidated behind the shared `wsRequest` helper, every client-observable behavior SHALL be preserved exactly with byte-identical envelopes and correlation fields. Messages SHALL be correlated by `msg.id` (chat family) or `msg.correlationId` (plugin-action family), ignoring non-matching messages. The per-function zh-TW error strings SHALL be kept; the reason of the server may follow them.

#### Scenario: Correlation guard ignores non-matching ids

- **WHEN** a `chat:done` message arrives whose correlation id does NOT match the in-flight request id
- **THEN** the wrapper SHALL ignore it and SHALL NOT resolve or reject the request promise

#### Scenario: Terminal paths reset streaming state

- **WHEN** any WS chat request reaches a terminal state (done, error, aborted, disconnect, or timeout)
- **THEN** `streamingContent.value` SHALL be reset to empty and `isLoading.value` SHALL be set to `false`
- **AND** `isLoading.value = false` SHALL be assigned on that same terminal path

#### Scenario: Disconnect mid-generation surfaces the disconnect message

- **WHEN** the WebSocket disconnects (`isConnected` becomes false) while a WS chat request is in flight
- **THEN** the wrapper SHALL clean up subscriptions and the timer and resolve the request along its disconnect path, surfacing the preserved zh-TW disconnect string ("連線中斷")

#### Scenario: Timeout path preserved

- **WHEN** a WS chat request exceeds its timeout (default 900000 ms) without a terminal message
- **THEN** the wrapper SHALL clean up and resolve along its timeout path with the preserved zh-TW timeout string ("請求逾時")

#### Scenario: Usage and notification dispatched on done where previously present

- **WHEN** a `chat:done` arrives for an in-flight `chat:send` request that previously pushed usage and dispatched a notification
- **THEN** the wrapper SHALL call `useUsage().pushRecord(...)` and dispatch the same notification as before the refactor

#### Scenario: Wire envelopes unchanged by the refactor
- **WHEN** the refactored wrappers send a `chat:send`, `chat:resend`, or `chat:continue` request
- **THEN** the envelope SHALL be byte-identical to the prior implementation: `{ type: "chat:send" | "chat:resend" | "chat:continue", id, … }` with the same correlation fields

#### Scenario: Per-function zh-TW error strings preserved
- **WHEN** a `chat:send`, `chat:resend`, `chat:continue`, or plugin-action request fails
- **THEN** the wrapper SHALL surface its original zh-TW string (e.g. "發送失敗", "連線中斷", "請求逾時", and the resend/continue/plugin variants) without normalization
- **AND** after a `chat:error`, the `detail` of the message SHALL follow the string as the requirement "Reason of a failed chat request" of `chat-input` says
