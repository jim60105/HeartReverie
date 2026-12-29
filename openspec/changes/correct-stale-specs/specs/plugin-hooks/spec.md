## MODIFIED Requirements

### Requirement: Hook stages

The hook system SHALL define these backend hook stages: `prompt-assembly` (modify `previousContext` for a prompt), `pre-llm-fetch` (observe the outgoing request once per generation), `response-stream` (transform each content delta), `pre-write` (prepend content before chapter writing), `post-response` (run side effects after the stream), and `insert-transform` (change the answer of an inserting plugin action). `strip-tags` SHALL only name the manifest fields for tags to strip and SHALL NOT be dispatched.

#### Scenario: Prompt-assembly stage invocation
- **WHEN** the server constructs the system prompt for an LLM request
- **THEN** the hook system SHALL invoke all `prompt-assembly` handlers in priority order, passing a context object containing `previousContext` (mutable array of stripped chapter strings), `rawChapters` (array of original unstripped chapter contents for tag extraction), `storyDir` (string path to the story directory), `series` (string series name), `name` (string story name), and `correlationId` (non-empty string UUID for this chat request)

#### Scenario: Prompt-assembly stage dispatch point
- **WHEN** `buildPromptFromStory()` has constructed the initial `previousContext` array from chapter files (after tag stripping)
- **THEN** it SHALL dispatch the `prompt-assembly` hook with both the stripped `previousContext` array and the raw chapter contents (and the inbound `correlationId` argument), before passing the potentially-modified `previousContext` to `renderSystemPrompt()`

#### Scenario: Prompt-assembly correlationId is supplied by caller
- **WHEN** `executeChat()` or `executeContinue()` is invoked for a chat request
- **THEN** the entry function SHALL generate a single `correlationId = crypto.randomUUID()` and pass it as an argument into `buildPromptFromStory()` / `buildContinuePromptFromStory()`, which in turn SHALL include it in the `prompt-assembly` hook context as `context.correlationId`

#### Scenario: Prompt-assembly correlationId matches pre-llm-fetch correlationId
- **WHEN** a single chat request triggers both a `prompt-assembly` dispatch and the subsequent `pre-llm-fetch` dispatch in `streamLlmAndPersist()`
- **THEN** the `context.correlationId` value observed by `prompt-assembly` handlers SHALL strictly equal (`===`) the `context.correlationId` value observed by `pre-llm-fetch` handlers for that request; the engine SHALL NOT mint a separate UUID inside `streamLlmAndPersist()` when one was supplied by the caller

#### Scenario: Pre-llm-fetch stage invocation
- **WHEN** `streamLlmAndPersist()` has built the first attempt's `requestBody` (containing `messages` for Chat Completions or `input` for Responses, `model`, sampler knobs, and `stream: true`) and is about to call `fetch(<attempt URL>, { method: "POST", body: JSON.stringify(requestBody), ... })`
- **THEN** the hook system SHALL invoke all `pre-llm-fetch` handlers via the standard two-bucket serial-first dispatch (serial-bucket entries in priority order, followed by the parallel bucket per the `hook-parallel-dispatch` contract), passing a context object containing `correlationId`, `messages`, `model`, `requestMetadata`, `transport`, `storyDir`, `series`, `name`, and `writeMode`, and SHALL await both buckets before issuing the upstream `fetch(...)` call
- **AND** `transport` SHALL be the first planned attempt's `"responses"` or `"chat-completions"`, and the dispatch SHALL occur immediately before the first upstream attempt, after the request body is fully constructed, with the attempt URL built from `config.LLM_API_BASE_URL` per the `llm-api-transport` capability

#### Scenario: Pre-llm-fetch is observation-only
- **WHEN** a `pre-llm-fetch` handler mutates `context.messages` (e.g., `context.messages.push(...)` or `context.messages = []`) or `context.requestMetadata`
- **THEN** the bytes posted upstream SHALL be byte-for-byte identical to the no-handler case for that request, because (a) the engine uses the locally-built `requestBody` (not the dispatched context) for the actual fetch, and (b) the dispatched `messages` and `requestMetadata` are deep-cloned and deep-frozen via `deepFreeze(structuredClone(...))` at the dispatch site, so the mutation itself throws a `TypeError` under strict mode

#### Scenario: Pre-llm-fetch is parallel-eligible under readOnly contract
- **WHEN** a plugin manifest declares `hooks: [{ stage: "pre-llm-fetch", parallel: true, readOnly: true }]` or `HookDispatcher.register("pre-llm-fetch", h, { parallel: true, readOnly: true })` is called directly
- **THEN** the dispatcher SHALL register the handler in the parallel bucket for the stage (it SHALL NOT coerce `parallel: true` to `false`), and the handler SHALL be invoked concurrently with other parallel handlers on the same stage during dispatch
- **AND** a registration of `{ readOnly: true }` with `parallel` unset SHALL be auto-promoted to `parallel: true` by the Track B default-on rule defined in the `hook-parallel-dispatch` capability

#### Scenario: Pre-llm-fetch correlationId is non-empty
- **WHEN** any `pre-llm-fetch` dispatch occurs
- **THEN** `context.correlationId` SHALL be a non-empty string: the UUID that the caller of `streamLlmAndPersist()` passes, or one that this function generates when the caller passes none

#### Scenario: Pre-llm-fetch writeMode kinds
- **WHEN** `pre-llm-fetch` dispatches
- **THEN** `context.writeMode.kind` SHALL discriminate `"write-new-chapter"`, `"append-to-existing-chapter"`, `"continue-last-chapter"`, `"replace-last-chapter"`, `"insert-into-chapter"`, and `"discard"`

#### Scenario: Hook stage context types are exactly specified
- **WHEN** a backend handler receives a `pre-llm-fetch` context
- **THEN** `messages` SHALL be the final `ChatMessage[]`, `requestMetadata` SHALL be `Readonly<Record<string, unknown>>` carrying the `sampler/control` knobs, `transport` SHALL be `"responses" | "chat-completions"`, and `writeMode` SHALL be `{ kind: string }`
- **AND** the stage SHALL accept parallel registrations only where `PARALLEL_ALLOWED` permits, with `readOnly:true` registrations subject to the `hook-parallel-dispatch` rules
- **AND** mutating a nested `element/property` of a frozen field SHALL throw just as mutating the top-level field does

#### Scenario: Pre-llm-fetch has a single dispatch site
- **WHEN** a generation is retried or falls back to another transport
- **THEN** `pre-llm-fetch` SHALL NOT be re-dispatched; there SHALL be exactly one dispatch site per generation

#### Scenario: Pre-llm-fetch top-level fields are observational and not peer-isolated
- **WHEN** a `pre-llm-fetch` handler reassigns `context.model`, `context.writeMode`, `context.correlationId`, `context.storyDir`, `context.series`, or `context.name`
- **THEN** the reassignment SHALL succeed locally without changing the bytes posted upstream, and the dispatcher SHALL provide NO peer-isolation guarantee for these fields between parallel handlers

#### Scenario: Pre-write stage invocation
- **WHEN** the OpenRouter API returns a valid streaming response and the server is about to write to the chapter file
- **THEN** the hook system SHALL invoke all `pre-write` handlers in priority order, passing a context object containing `message`, `chapterPath`, `storyDir`, `series`, `name`, and `preContent`

#### Scenario: Response-stream stage invocation
- **WHEN** a non-empty content delta from the LLM SSE stream is parsed in `writer/lib/chat-stream.ts` while a new chapter is written or the last one is continued
- **THEN** the hook system SHALL invoke all `response-stream` handlers in priority order, passing a context object containing `correlationId`, mutable `chunk`, `series`, `name`, `storyDir`, `chapterPath`, and `chapterNumber`, before the delta is written to the chapter file or emitted via `onDelta`

#### Scenario: Response-stream stage is dispatched (not dormant)
- **WHEN** a plugin registers a handler via `hooks.register("response-stream", handler)`
- **THEN** the handler SHALL be invoked for every content delta during every LLM chat execution, for both HTTP `POST /api/stories/:series/:name/chat` requests and WebSocket `chat:send`/`chat:resend` messages (both go through `executeChat()`)

#### Scenario: Post-response stage invocation
- **WHEN** the OpenRouter SSE stream completes and the full chapter content is available
- **THEN** the hook system SHALL invoke all `post-response` handlers in priority order, passing `{ content, storyDir, series, name, rootDir, source, pluginName? }` for side effects such as status patching
- **AND** `source` SHALL be `"chat"` for normal chat completions, `chapterPath` SHALL be set whenever a chapter file was written or appended to with `chapterNumber` set alongside it, and `appendedTag` SHALL be set when `source === "plugin-action"` and the run appended a wrapped block; for plugin-action runs, `content` SHALL be the FULL chapter file content after the append rather than the bare LLM response

#### Scenario: Post-response source distinguishes plugin-action runs
- **WHEN** the plugin-action route completes a streaming response and dispatches `post-response`
- **THEN** the context SHALL set `source: "plugin-action"` and `pluginName` SHALL be set to the plugin name from the route URL so handlers can branch on the trigger

#### Scenario: Post-response context for plugin-action append
- **WHEN** a plugin-action run with `append: true` and `appendTag: "UpdateVariable"` completes successfully
- **THEN** the `post-response` context SHALL include `source: "plugin-action"`, `pluginName`, `chapterPath`, `chapterNumber`, `appendedTag: "UpdateVariable"`, and `content` set to the full chapter file content AFTER the append

#### Scenario: Strip-tags stage invocation
- **WHEN** chapter content is loaded for prompt assembly
- **THEN** the server SHALL strip the tags that the `promptStripTags` of all manifests declare, without dispatching a hook

### Requirement: TypeScript type definitions for hooks

The `FrontendHookDispatcher` class SHALL have TypeScript definitions for all handler signatures and context shapes. `HookHandler<T>` SHALL describe a handler that takes a context of type `T`, and `FrontendRenderContext` SHALL declare mutable `text: string`, mutable `placeholderMap: Map<string, string>`, and `options: RenderOptions`. The interface SHALL NOT add `registerExtractor`/`registerRenderer`; handlers SHALL mutate context directly. These types SHALL be exported for plugin authors.

#### Scenario: Handler type definitions are available
- **WHEN** a TypeScript plugin module imports hook types from the frontend hook system
- **THEN** it SHALL have access to `HookHandler<T>`, `FrontendRenderContext`, and related interfaces for compile-time type checking

#### Scenario: FrontendRenderContext matches runtime contract
- **WHEN** an existing plugin's `frontend-render` handler mutates `context.text` and `context.placeholderMap`
- **THEN** the `FrontendRenderContext` type SHALL accept these mutations without type errors, because both properties are typed as mutable (not `readonly`)

#### Scenario: FrontendHookDispatcher typed methods
- **WHEN** the `FrontendHookDispatcher` class is used in TypeScript code
- **THEN** `register(stage, handler, priority?)` SHALL be typed to accept only valid stage names and correctly-typed handler functions, and `dispatch(stage, context)` SHALL be typed to require the correct context shape for each stage
