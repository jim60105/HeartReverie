# Spec delta: websocket-connection

## ADDED Requirements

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
