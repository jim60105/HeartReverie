# Spec Delta

## MODIFIED Requirements

### Requirement: Chat resend over WebSocket

An authenticated client SHALL send `{ type: "chat:resend", id: string, series: string, story: string, message: string }` to delete the last chapter and re-send a message. The server SHALL first consult `isGenerationActive(series, story)` and SHALL refuse to delete or chat while a generation is active. Otherwise it SHALL delete the last chapter through the shared `deleteLastChapter()` helper, then process the message identically to `chat:send`.


#### Scenario: Resend deletes last chapter then streams
- **WHEN** the client sends `{ type: "chat:resend", id: "msg-2", series: "s1", story: "n1", message: "改去便利商店" }` and no generation is active for `s1/n1`
- **THEN** the server SHALL delete the last chapter file of story `n1` via the shared helper (pruning its usage record), then stream the new LLM response as `chat:delta` messages with `id: "msg-2"` under the same delta streaming and correlation rules as `chat:send`, and finalize with `chat:done`

#### Scenario: Resend when no chapters exist
- **WHEN** the client sends `chat:resend` for a story with zero chapters
- **THEN** the server SHALL send `{ type: "chat:error", id, detail: "No chapters to delete" }` and SHALL NOT proceed with the chat

#### Scenario: Resend rejected during active generation
- **WHEN** the client sends `chat:resend` for a story that currently has an active generation (registry refcount greater than zero)
- **THEN** the server SHALL send `{ type: "chat:error", id, detail: "Generation in progress for this story" }`, SHALL NOT delete any chapter, and SHALL NOT proceed with the chat

#### Scenario: Resend deletion failure is logged, not swallowed
- **WHEN** the shared deletion helper throws a filesystem error other than `ENOENT` during a `chat:resend`
- **THEN** the server SHALL log the failure server-side with context (the request `id`, `series`, `story`, and the error message) before emitting `{ type: "chat:error", id, detail: "Failed to delete last chapter" }`

#### Scenario: Resend deletion reuses the shared helper
- **WHEN** a `chat:resend` proceeds with the deletion
- **THEN** the server SHALL delete the highest-numbered chapter file through the same `deleteLastChapter()` helper used by `DELETE /api/stories/:series/:name/chapters/last`, which best-effort removes the chapter's state/diff sidecar artifacts and prunes its usage record from `_usage.json`, and SHALL NOT re-implement chapter listing, deletion, sidecar cleanup, or usage pruning inline

#### Scenario: Resend on a missing story reports not found
- **WHEN** the deletion throws `ENOENT` during a `chat:resend`
- **THEN** the server SHALL emit `{ type: "chat:error", id, detail: "Story not found" }` and SHALL NOT proceed with the chat
