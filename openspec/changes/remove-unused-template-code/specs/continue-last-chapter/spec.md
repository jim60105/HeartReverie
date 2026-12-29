# continue-last-chapter

## MODIFIED Requirements

### Requirement: Continue endpoint resumes generation in place

The server SHALL resume LLM generation on the latest existing chapter without creating a new chapter file, through `POST /api/stories/:series/:name/chat/continue` and the WebSocket `chat:continue` message, both executing `executeContinue()` in `writer/lib/chat-shared.ts`. It SHALL validate the story path, require an existing chapter, re-read and parse the latest chapter every invocation, and reject invalid requests with `ChatError` codes `bad-path`, `no-chapter`, `no-content` and `concurrent`.

#### Scenario: Continue request validation and persistence wiring

- **GIVEN** a continue invocation
- **WHEN** `executeContinue()` validates and prepares the request
- **THEN** it SHALL resolve the story directory via `safePath(series, name)` and reject traversal with `ChatError("bad-path", …, 400)`; SHALL refuse with `ChatError("no-chapter", "Cannot continue: no existing chapter file", 400)` when no `NNN.md` files exist; SHALL throw `ChatError("concurrent", "Another generation is already in progress for this story", 409)` when `tryMarkGenerationActive(series, name)` fails and release the lock in `finally`
- **AND** `parseChapterForContinue()` SHALL return `userMessageText` as the content of the first `<user_message>…</user_message>` block with tags removed (`""` when absent) and `assistantPrefill` as the chapter bytes with that block removed and run through `stripPromptTags()`
- **AND** it SHALL throw `ChatError("no-content", "Latest chapter is empty; nothing to continue", 400)` only when both `userMessageText.trim()` and `assistantPrefill.trim()` are empty, then call `streamLlmAndPersist()` with `{ kind: "continue-last-chapter"; targetChapterNumber: <n>; existingContent: <unstripped chapter-n bytes> }`
- **AND** `parseChapterForContinue()` SHALL return `{ userMessageText, assistantPrefill }`, and a request whose parsed parts are both blank SHALL be refused before any generation starts
- **AND** `buildPromptFromStory()` SHALL assemble the upstream prompt from the parsed chapter and the story metadata, and a second concurrent request SHALL still be refused as `ChatError("concurrent", …, 409)` until the first releases the lock

#### Scenario: Transport guards and snapshot conflict check

- **GIVEN** the HTTP route and the WebSocket `chat:continue` message
- **WHEN** a continue request arrives
- **THEN** the HTTP route SHALL pass the same per-passphrase rate limiter that guards `POST /api/stories/:series/:name/chat`, and the WebSocket handler SHALL run only after the connection has authenticated
- **WHEN** the on-disk chapter bytes no longer match `existingContent` before `streamLlmAndPersist()` opens the file for append
- **THEN** it SHALL throw `ChatError("conflict", "Latest chapter changed during continue; please retry", 409)` without opening the file
- **AND** the WebSocket request envelope SHALL be `{ type: "chat:continue", id: string, series: string, story: string }`, correlated to its pending request by `id`

#### Scenario: Continue refused when story has zero chapter files

- **GIVEN** a freshly created story directory with no `NNN.md` files
- **WHEN** the client sends `POST /api/stories/:series/:name/chat/continue` (or `chat:continue` over WebSocket)
- **THEN** the server SHALL respond with HTTP 400 (RFC 9457 Problem Details `detail: "Cannot continue: no existing chapter file"`) or `chat:error` (with the same detail), AND SHALL NOT open or modify any chapter file

#### Scenario: Continue refused when latest chapter has no semantic content

- **GIVEN** a story whose latest `NNN.md` file exists but contains no `<user_message>` block AND no non-whitespace prose (e.g. zero bytes, only whitespace, or only a stripped-away plugin tag)
- **WHEN** the client invokes continue via either transport
- **THEN** the server SHALL respond with HTTP 400 / `chat:error` carrying detail `"Latest chapter is empty; nothing to continue"`, AND SHALL NOT open the file for writing

#### Scenario: Continue allowed when chapter has user_message but no prose

- **GIVEN** a story whose latest chapter contains `<user_message>探索藥妝店</user_message>\n\n` followed by no prose (the LLM stopped before producing any content)
- **WHEN** the client invokes continue
- **THEN** the server SHALL accept the request, render the upstream prompt with `userInput: "探索藥妝店"`, NOT append any trailing assistant message (because `assistantPrefill.trim() === ""`), and stream a fresh continuation that is appended to the chapter file's tail

#### Scenario: Continue refused while another generation is active

- **GIVEN** a story whose generation lock is held by an in-flight `executeChat()` (or another `executeContinue()`) call
- **WHEN** the client invokes continue
- **THEN** `tryMarkGenerationActive()` SHALL return `false`, `executeContinue()` SHALL throw `ChatError("concurrent", "Another generation is already in progress for this story", 409)`, and the existing chapter bytes SHALL NOT be modified
