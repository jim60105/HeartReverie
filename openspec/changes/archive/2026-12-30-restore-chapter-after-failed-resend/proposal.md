# Proposal

## Why

「重送」 deletes the last chapter and then generates a new one. When the generation fails, the connection breaks or the user stops it, the old chapter is gone for good. The WebSocket path and the HTTP fallback do this in two different ways, and they treat a story without chapters differently.

## What Changes

- One operation of the server handles a resend on both transports. It moves the last chapter and its companion files aside, builds the prompt without them, and deletes them only when the new chapter is complete.
- In every other case (template error, error of the provider, break-off, cut-off answer, stop, lost connection) the old files come back. **BREAKING**: a resend no longer keeps the partial text of a stopped or broken generation.
- When the server process ends during a resend, the next start restores the old chapter.
- `POST /api/stories/:series/:name/chat/resend` is new. The HTTP fallback of the reader calls it instead of `DELETE …/chapters/last` followed by `POST …/chat`.
- A resend for a story without chapters behaves like a normal message, on both transports.
- Sending and continuing still keep their partial text. They now take the generation lock before they build the prompt.

The new texts of `docs/` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-editing`: a resend replaces the last chapter only when it completes, restores it otherwise, and is recovered after a crash.
- `websocket-chat-streaming`, `websocket-connection`, `streaming-cancellation`: a resend restores the old chapter instead of keeping partial text.
- `writer-backend`: resend endpoint and its rate limit; cancellation.
- `chat-input`: the HTTP fallback sends one request.
- `token-usage-tracking`: usage records of a replaced chapter.
- `audit-logging-integration`: log entries for moved chapters.

## Impact

A new module `writer/lib/chapter-set-aside.ts`; `writer/lib/chat-shared.ts`, `chat-stream.ts`, `chat-stream-and-persist.ts`, `llm-stream-frames.ts`, `chat-types.ts`, `story-chapter-io.ts` (comment), `writer/routes/chat.ts`, `ws-chat.ts`, `writer/app.ts` (rate limit), `writer/server.ts`, `writer/types/ws.ts` (comment), `reader-src/src/composables/useChatApi.ts`, `types/index.ts` (comment), five test files, two pages of the documentation and `AGENTS.md`.

The names `_resend` and `_resend.discard` are reserved inside a story directory.

## Batch:

- depends-on: none

`limit-public-theme-routes` edits the block below the rate limiters in `writer/app.ts` and two other requirements of `writer-backend`; `protect-plugin-settings` edits other lines of `docs/reference/api.md` and `reader-src/src/types/index.ts`; `limit-template-filters` edits another line of `AGENTS.md`. The changelog entries are part of `correct-error-and-passphrase-docs`.
