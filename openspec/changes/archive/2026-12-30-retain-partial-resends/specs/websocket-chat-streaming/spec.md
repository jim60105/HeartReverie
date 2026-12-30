# Spec Delta

## MODIFIED Requirements

### Requirement: Resend message over WebSocket

An authenticated client SHALL send `{ type: "chat:resend", id: string, series: string, story: string, message: string }` to replace the last chapter with the answer to `message`. The server SHALL validate and answer it like `chat:send` with an optional `incompleteReason` in `chat:done`, and the requirements of `chapter-editing` about resends SHALL apply.

#### Scenario: Resend replaces the last chapter
- **WHEN** the client sends `{ type: "chat:resend", id: "msg-2", series: "s1", story: "n1", message: "retry" }` and no generation is active for `s1/n1`
- **THEN** the server SHALL stream the new LLM response as `chat:delta` messages with `id: "msg-2"` under the same delta streaming and correlation rules as `chat:send`, and finalize with `chat:done` when the new version of the last chapter is final

#### Scenario: Resend when no chapters exist
- **WHEN** the client sends `chat:resend` for a story with zero chapters, or for one whose directory does not exist
- **THEN** the server SHALL process the message like `chat:send`

#### Scenario: Resend rejected during active generation
- **WHEN** the client sends `chat:resend` for a story that currently has an active generation (registry refcount greater than zero)
- **THEN** the server SHALL send the `chat:error` that it sends for a `chat:send` in this case, and SHALL NOT change any file

#### Scenario: Old chapter cannot be set aside
- **WHEN** a filesystem error occurs while the server sets the old chapter aside
- **THEN** the server SHALL restore what it had moved, log the failure with the `series`, the `story` and the error message, send a `chat:error` with a generic `detail`, and SHALL NOT call the LLM

#### Scenario: Resend is aborted
- **WHEN** the client sends `chat:abort` before a terminal event for a running replacement
- **THEN** the server SHALL restore the old chapter and then send `{ type: "chat:aborted", id }`

#### Scenario: Incomplete WebSocket result
- **WHEN** a replacement commits with incomplete status
- **THEN** the server SHALL send one `chat:done` with the original id, usage and the HTTP `incompleteReason` value, without `chat:error` or `chat:aborted`
