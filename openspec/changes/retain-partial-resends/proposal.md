# Proposal

## Why

A filtered or interrupted answer can contain story text the author wants to keep. Current rollback discards it and unknown incomplete reasons can look like success.

## What Changes

- **BREAKING**: Commit a replacement with actual body text on provider filtering or interrupted delivery. Mark it incomplete on disk and in the reader.
- Preserve cancellation, hard failure and empty-output rollback. Keep token-limit acceptance and first-send semantics.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-editing`: Define accepted replacements, rollback and durable incomplete state.
- `writer-backend`: Expose incomplete success over HTTP.
- `websocket-chat-streaming`: Expose the same outcome on correlated completion.

## Impact

Provider frame handling, resend transaction, chapter reads, reader updates and author/API documentation.

## Batch: Core integrity

depends-on: guard-story-mutations

Code conflicts: Extends the recovery protocol of protect-resend-recovery and routing of guard-story-mutations. Serialize chat edits before explain-template-compatibility.
