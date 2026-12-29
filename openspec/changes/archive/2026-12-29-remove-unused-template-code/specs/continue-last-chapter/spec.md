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
