# continue-last-chapter Specification

## Purpose
This capability lets a reader keep generating the latest chapter in place when a
previous round stopped early. Continuing reuses the chapter file's own
`<user_message>` block and prose as the upstream conversation state, so the model
resumes from exactly what is on disk instead of starting a new chapter file.

## Requirements

### Requirement: Continue endpoint resumes generation in place

The server SHALL resume LLM generation on the latest existing chapter without creating a new chapter file, through `POST /api/stories/:series/:name/chat/continue` and the WebSocket `chat:continue` message, both executing `executeContinue()` in `writer/lib/chat-shared.ts`. It SHALL validate the story path, require an existing chapter, re-read and parse the latest chapter every invocation, and reject invalid requests with `ChatError` codes `bad-path`, `no-chapter`, `no-content` and `concurrent`.

#### Scenario: Continue request validation and persistence wiring

- **GIVEN** a continue invocation
- **WHEN** `executeContinue()` validates and prepares the request
- **THEN** it SHALL resolve the story directory via `safePath(series, name)` and reject traversal with `ChatError("bad-path", …, 400)`; SHALL refuse with `ChatError("no-chapter", "Cannot continue: no existing chapter file", 400)` when no `NNN.md` files exist; SHALL throw `ChatError("concurrent", "Another generation is already in progress for this story", 409)` when `tryMarkGenerationActive(series, name)` fails and release the lock in `finally`
- **AND** `parseChapterForContinue()` SHALL return `userMessageText` as the content of the first `<user_message>…</user_message>` block with tags removed (`""` when absent) and `assistantPrefill` as the chapter bytes with that block removed and run through `stripPromptTags()`
- **AND** it SHALL throw `ChatError("no-content", "Latest chapter is empty; nothing to continue", 400)` only when both `userMessageText.trim()` and `assistantPrefill.trim()` are empty, then call `streamLlmAndPersist()` with `{ kind: "continue-last-chapter"; targetChapterNumber: <n>; existingContent: <unstripped chapter-n bytes> }`
- **AND** `parseChapterForContinue()` SHALL return `{ userMessageText, assistantPrefill }`, and a request whose parsed parts are both blank SHALL be refused before any generation starts
- **AND** `buildContinuePromptFromStory()` SHALL assemble the upstream prompt from the parsed chapter and the story metadata, and a second concurrent request SHALL still be refused as `ChatError("concurrent", …, 409)` until the first releases the lock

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

### Requirement: Prompt construction parses chapter n into user turn + assistant prefill

The upstream request produced by `executeContinue()` SHALL contain a `messages` array whose leading entries come from `renderSystemPrompt()` invoked with `userInput: userMessageText`, using the same `system.md` template, prior-context stripping and plugin hooks as `executeChat()`. Only when `assistantPrefill.trim() !== ""` SHALL one extra `{ role: "assistant", content: assistantPrefill }` entry be appended as the last element.

#### Scenario: Leading messages and prefill parser details

- **WHEN** `executeContinue()` builds the request body
- **THEN** entries 0..k−1 SHALL be the messages from `renderSystemPrompt()` with `userInput: userMessageText`, the same template, prior context and plugin hooks as `executeChat()`; when `userMessageText === ""`, a user message of the template that renders to blank text SHALL be dropped like every empty message
- **AND** when non-empty, `assistantPrefill` SHALL be chapter n's bytes with the first `<user_message>…</user_message>` block removed and run through `stripPromptTags()`, appended after `renderSystemPrompt()` returns without modifying `system.md`
- **AND** if the rendered prompt already ends with an assistant message, the prefill SHALL still be appended separately, producing two consecutive assistant messages
- **AND** the prompt SHALL otherwise follow the shared `prompt-assembly` pipeline, so plugin fragments and prior-context stripping are identical to `executeChat()`

#### Scenario: Trailing prefill is provider-dependent and needs no request flag

- **GIVEN** the terminal `assistant` role signals OpenAI-compatible providers to continue rather than restart, per OpenRouter's prefix-completion documentation
- **WHEN** the operator's `LLM_API_BASE_URL` is OpenRouter (the default) or Anthropic-via-OpenRouter
- **THEN** prefill SHALL be treated reliably; on strict OpenAI (`api.openai.com/v1/chat/completions`), which does not document prefill, a leading newline or inconsistent behavior with some models is an accepted limitation
- **AND** the capability SHALL NOT add a `prefill: true` / `continue_final_message: true` request flag

#### Scenario: Trailing assistant prefill present only when non-empty

- **WHEN** `executeContinue()` builds the request body and `assistantPrefill.trim() !== ""`
- **THEN** the JSON `messages` array's last element SHALL satisfy `messages[messages.length - 1].role === "assistant"` AND `messages[messages.length - 1].content === assistantPrefill`
- **WHEN** `assistantPrefill.trim() === ""` (e.g. chapter n contains only a `<user_message>` block with no prose)
- **THEN** the request body SHALL NOT contain a trailing assistant message — the rendered `system.md` output is sent as-is — AND the last user-role message SHALL carry `userMessageText`

#### Scenario: Edited `<user_message>` is the last user-role message

- **GIVEN** chapter `005.md` was originally written by a `chat:send` carrying the user message `"探索藥妝店"`, and the user has since manually edited the file to change the `<user_message>` block to `"探索便利商店"` (the prose tail is unchanged)
- **WHEN** the client clicks Continue
- **THEN** `executeContinue()` SHALL re-read `005.md` from disk, parse the edited `<user_message>` content `"探索便利商店"`, render the upstream prompt with `userInput: "探索便利商店"`, AND the **last `role === "user"` message** in the upstream `messages` SHALL contain `"探索便利商店"` (not the original `"探索藥妝店"`). NOTE: this scenario asserts on the last user-role message rather than `messages[messages.length - 2]`, because `system.md` is free to emit additional assistant messages after the user turn (e.g. a `threshold_lord_end` cue) before the prefill is appended.

#### Scenario: User-edited prose tail is honoured in the prefill

- **GIVEN** chapter `005.md` originally contained `<user_message>探索藥妝店</user_message>\n\n他走進店裡，看見店員。` and the user has since manually edited the prose tail to `<user_message>探索藥妝店</user_message>\n\n他走進店裡，看見一個小女孩。`
- **WHEN** the client clicks Continue
- **THEN** `executeContinue()` SHALL re-read `005.md` from disk, parse the edited prose, AND the trailing assistant message in the upstream `messages` SHALL satisfy `content === stripPromptTags("他走進店裡，看見一個小女孩。")` (post-edit; not the pre-edit value)

#### Scenario: Latest chapter is re-read from disk on every Continue invocation

- **GIVEN** two consecutive Continue invocations on the same chapter, with the chapter file mutated on disk between them
- **WHEN** the second invocation runs
- **THEN** the second invocation's prompt SHALL reflect the post-mutation bytes, AND the implementation SHALL have called `readFile(chapterPath)` (or an equivalent live-read API) at the start of the second invocation rather than reusing bytes loaded for the first

#### Scenario: System template is unchanged

- **GIVEN** the project's `system.md` Vento template at the time of this change
- **WHEN** `executeContinue()` runs
- **THEN** the function SHALL invoke the same `renderSystemPrompt()` entry point as `executeChat()` with `userInput: userMessageText` and `isFirstRound = (filteredContext.length === 0)` (so single-chapter continues match the first-round semantics of `executeChat()`), AND SHALL NOT pass any `templateOverride` that mentions a continue-specific branch
- **AND** the flag SHALL be computed as `isFirstRound = filteredContext.length === 0`

#### Scenario: Stripping rules for prior chapters match `executeChat`

- **GIVEN** chapters 1..n−1 each contain a leading `<user_message>…</user_message>` block, plugin tags (e.g. `<state>…</state>`), and prose
- **WHEN** `executeContinue()` builds `previous_context`
- **THEN** entries for chapters 1..n−1 SHALL be the result of running `stripPromptTags()` on each chapter's raw bytes — i.e. the same stripping policy `executeChat()` uses today (only chapter n is handled differently, by the parse-and-route path described above)

#### Scenario: Chapter without a user message

- **GIVEN** the latest chapter contains prose but no `<user_message>` block
- **WHEN** the client invokes continue and `{{ message "user" }}{{ user_input }}{{ /message }}` is the only user message of the template
- **THEN** the server SHALL refuse the request with the error `multi-message:no-user-message` and SHALL NOT call the upstream LLM API
- **AND** with a template whose user message contains other text, such as the built-in `system.md`, the server SHALL continue the chapter

### Requirement: Persistence appends in place without truncation

In `WriteMode { kind: "continue-last-chapter" }`, `streamLlmAndPersist()` SHALL append to the existing chapter file without truncating or recreating it, passing each content delta through the `response-stream` hook. It SHALL NOT dispatch `pre-write`, SHALL dispatch `post-response` with `source: "continue"` and the full updated chapter as `content`, and SHALL expose that same full chapter as `StreamLlmResult.chapterContentAfter` while `content` remains the newly generated bytes.

#### Scenario: Append mode, think framing and missing file

- **WHEN** `streamLlmAndPersist()` runs in `continue-last-chapter` mode
- **THEN** it SHALL open the chapter with append access only, neither truncating nor creating the file, and surface `ENOENT` as `ChatError("no-chapter", …, 400)`
- **AND** reasoning bytes SHALL be wrapped in `<think>\n…\n</think>\n\n` and written before the corresponding content delta
- **AND** the `<user_message>…</user_message>` head written by the original `chat:send` SHALL remain on disk verbatim, with new bytes concatenated to the tail
- **AND** this append-in-place behavior SHALL share the `<think_legacy>…</think_legacy>` framing convention used by the `"chat"` and `"plugin-action"` append flows and by the in-place `context-compaction` and `write-new-chapter` write modes

#### Scenario: Post-response payload carries the full chapter

- **WHEN** a continue stream completes and all deltas are flushed
- **THEN** `post-response` SHALL be dispatched with the same fields as the chat path (`correlationId`, `content`, `storyDir`, `series`, `name`, `rootDir`, `chapterNumber`, `chapterPath`) plus `source: "continue"`, mirroring the `append-to-existing-chapter` flow in `writer/routes/plugin-actions.ts`
- **AND** `streamLlmAndPersist()` SHALL re-read the file with `readFile(chapterPath)` and assign the result to `chapterContentAfter`, which callers SHALL use for the HTTP response body instead of `content`

#### Scenario: Append preserves existing bytes

- **GIVEN** chapter `005.md` on disk containing exactly `<user_message>探索藥妝店</user_message>\n\n他走進店裡，` (length L bytes)
- **WHEN** `executeContinue()` runs and the upstream LLM streams two content deltas: `"看見店員微笑。"` then `"店員說了什麼。"`
- **THEN** after the function returns, `005.md` SHALL contain exactly the original L bytes followed by the bytes that the `response-stream` hook emitted for the two deltas (in order), with no truncation, no rewrite of the leading `<user_message>` block, and no `\n` injected between the original tail and the first new byte

#### Scenario: pre-write hook not dispatched

- **WHEN** `streamLlmAndPersist()` runs in `continue-last-chapter` mode with a `HookDispatcher` that records every dispatched hook
- **THEN** the recorded hook list SHALL NOT include any `pre-write` entry for this invocation

#### Scenario: post-response hook dispatched with source "continue"

- **GIVEN** a successful continue invocation on chapter `n` whose pre-continue bytes are `B0` and whose stream produces transformed appended bytes `B1`
- **WHEN** the function reaches its post-stream success path
- **THEN** exactly one `post-response` hook SHALL be dispatched with `source === "continue"` AND `chapterNumber === <n>` AND `chapterPath === <storyDir>/<padded-n>.md` AND `content === B0 + B1` (byte-for-byte equal to the chapter file contents read from disk after the stream completes), AND the returned `StreamLlmResult.chapterContentAfter` SHALL equal that same value

### Requirement: Streaming, abort, mid-stream-error, and token-usage pipelines reused

The continue path SHALL share the streaming and lifecycle infrastructure of `executeChat()`: the same SSE parser for content deltas, `data: [DONE]` sentinels, mid-stream `error` chunks and `usage` blocks; the same `signal?.aborted === true` abort discriminator throwing `ChatAbortError("Generation aborted by client")`; and the same `TokenUsageRecord` handling. Both transports SHALL map outcomes exactly as `POST /chat` and `chat:send` do.

#### Scenario: Transport outcome mapping and abort controller lifecycle

- **WHEN** a continue request ends in abort, error or success
- **THEN** the HTTP route SHALL answer 499 (Client Closed Request, RFC 9457) for `ChatAbortError` and the declared `httpStatus` with a Problem Details body for `ChatError`, while the WS route emits `chat:delta` per delta transformed by `response-stream`, `chat:done` on success, `chat:aborted` on abort and `chat:error` on `ChatError`
- **AND** the connection SHALL track the `AbortController` of the request in the same way as for `chat:send`, and the same on-close cleanup SHALL abort it
- **AND** a mid-stream provider error SHALL surface as `ChatError("llm-stream", <provider message>, 502)` with bytes appended before the error chunk preserved on disk
- **AND** a `usage` block SHALL append a `TokenUsageRecord` to the story's `_usage.json` with `chapter: <n>` and `model: <resolved model>`, included in the response or `null` when the upstream omitted `usage`

#### Scenario: Abort during continue preserves appended bytes

- **GIVEN** a continue request that has streamed three content deltas to the existing chapter tail
- **WHEN** the client sends `chat:abort` (or disconnects HTTP) before the stream completes
- **THEN** `executeContinue()` SHALL throw `ChatAbortError`, the chapter file SHALL contain the original pre-continue bytes followed by exactly the three deltas already written, the WS route SHALL send `{ type: "chat:aborted", id }`, and the HTTP route SHALL respond 499

#### Scenario: Mid-stream error during continue preserves appended bytes

- **GIVEN** a continue request that has streamed two content deltas and then receives an SSE error chunk (`error.message: "Provider connection lost"`)
- **WHEN** `executeContinue()` parses the error chunk
- **THEN** the function SHALL throw `ChatError("llm-stream", "Provider connection lost", 502)`, the chapter file SHALL contain the original pre-continue bytes followed by exactly the two deltas written before the error, the LLM interaction log SHALL include exactly one entry with `errorCode: "stream-error"`, the HTTP route SHALL respond 502 with the provider message in `detail`, and the WS route SHALL emit `{ type: "chat:error", id, detail: "Provider connection lost" }`

#### Scenario: Token usage record appended

- **GIVEN** a successful continue invocation whose upstream emits `usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }`
- **WHEN** the function returns
- **THEN** `_usage.json` for the story SHALL gain one new record with `chapter: <n>` (the same chapter number that received the appended bytes), `model: <resolved llmConfig.model>`, and the three token counts; AND the HTTP response (or `chat:done` envelope) SHALL include that record

### Requirement: LLM interaction log discriminates continue from send

`streamLlmAndPersist()` already logs each request through the LLM interaction logger (`createLlmLogger()`) with a `mode` field carrying the `WriteMode.kind`. For the continue path the value SHALL be `"continue-last-chapter"`. The existing `request` / `response` / `error` log shapes are unchanged — only the `mode` discriminator gains a new value.

#### Scenario: LLM log carries continue discriminator

- **WHEN** `executeContinue()` runs successfully
- **THEN** the LLM interaction log entries for that correlation id SHALL include `mode: "continue-last-chapter"` on both the request and response entries

### Requirement: continueLastChapter WS path uses the shared request wrapper

The `continueLastChapter` WebSocket path in `reader-src/src/composables/useChatApi.ts` SHALL be a call site of the shared `wsRequest` helper instead of a bespoke inline Promise wrapper. It SHALL preserve observable behavior: sending the `chat:continue` envelope, correlating messages by request id, resetting `streamingContent` and `isLoading` on every terminal path, pushing usage on `chat:done`, and surfacing its zh-TW error strings. The public signature and HTTP fallback SHALL be unchanged.

#### Scenario: Continue streams over the shared wrapper

- **WHEN** `continueLastChapter` runs over the WebSocket path and the server streams `chat:delta` messages followed by `chat:done`
- **THEN** the request SHALL resolve through the shared wrapper with `streamingContent` reset to empty and `isLoading` set to `false`, identical to the pre-refactor behavior

#### Scenario: Continue HTTP fallback unchanged

- **WHEN** the WebSocket is unavailable and `continueLastChapter` takes its HTTP fallback path
- **THEN** that fallback SHALL be unchanged by this refactor (only the WS Promise wrapper is extracted)

#### Scenario: Continue public signature preserved

- **WHEN** the `continueLastChapter` export is inspected after the change
- **THEN** its signature SHALL be identical to before the refactor
