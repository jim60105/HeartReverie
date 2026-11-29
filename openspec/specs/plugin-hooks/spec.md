# Plugin Hooks

## Purpose

Hook system architecture that allows plugins to subscribe to ordered lifecycle stages, enabling extensible prompt assembly, response processing, and frontend rendering.

## Requirements

### Requirement: Hook stages

The hook system SHALL define these backend hook stages: `prompt-assembly` (modify `previousContext` during prompt construction), `pre-llm-fetch` (observe the outgoing request once per generation), `response-stream` (transform each content delta), `pre-write` (prepend content before chapter writing), `post-response` (run side effects after the stream), and `strip-tags` (declare tag names to strip). Each stage SHALL pass handlers a well-defined context object.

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
- **WHEN** a plugin manifest declares `hooks: [{ stage: "pre-llm-fetch", parallel: true, readOnly: true }]` or a plugin calls `hooks.register("pre-llm-fetch", h, { parallel: true, readOnly: true })`
- **THEN** the dispatcher SHALL register the handler in the parallel bucket for the stage (it SHALL NOT coerce `parallel: true` to `false`), and the handler SHALL be invoked concurrently with other parallel handlers on the same stage during dispatch
- **AND** a registration of `{ readOnly: true }` with `parallel` unset SHALL be auto-promoted to `parallel: true` by the Track B default-on rule defined in the `hook-parallel-dispatch` capability

#### Scenario: Pre-llm-fetch correlationId is non-empty
- **WHEN** any `pre-llm-fetch` dispatch occurs
- **THEN** `context.correlationId` SHALL be a non-empty string (the UUID generated on entry to `streamLlmAndPersist()`)

#### Scenario: Pre-llm-fetch writeMode kinds
- **WHEN** `pre-llm-fetch` dispatches
- **THEN** `context.writeMode.kind` SHALL discriminate `"write-new-chapter"`, `"append-to-existing-chapter"`, `"continue-last-chapter"`, and `"replace-last-chapter"`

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
- **WHEN** `executeChat()` in `writer/lib/chat-shared.ts` parses a non-empty content delta from the LLM SSE stream
- **THEN** the hook system SHALL invoke all `response-stream` handlers in priority order, passing a context object containing `correlationId`, mutable `chunk`, `series`, `name`, `storyDir`, `chapterPath`, and `chapterNumber`, before the delta is written to the chapter file or emitted via `onDelta`

#### Scenario: Response-stream stage is dispatched (not dormant)
- **WHEN** a plugin registers a handler via `hooks.register("response-stream", handler)`
- **THEN** the handler SHALL be invoked for every content delta during every LLM chat execution, for both HTTP `/api/chat` requests and WebSocket `chat:send`/`chat:resend` messages (both go through `executeChat()`)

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
- **WHEN** chapter content is loaded for prompt assembly and tag stripping is performed
- **THEN** the hook system SHALL invoke `strip-tags` handlers to collect the union of tag names to strip before re-rendering chapter text into `previous_context`

### Requirement: Frontend hook stages

The hook system SHALL define these frontend hook stages: `frontend-render` (tag extractors and renderers), `chapter:render:after` (mutate the final `RenderToken[]`), `chapter:dom:ready` (inspect committed DOM), `chapter:dom:dispose` (release container-keyed state), `chat:send:before` (transform the outgoing message), `story:switch`, `chapter:change`, `notification`, and `action-button:click`. Each stage SHALL pass handlers a well-defined context object.

#### Scenario: Frontend-render stage invocation
- **WHEN** the frontend `md-renderer` processes chapter content for display
- **THEN** the hook system SHALL invoke all `frontend-render` handlers to register tag extractors and renderers before the rendering pipeline executes

#### Scenario: Notification stage invocation
- **WHEN** the frontend receives a WebSocket event that warrants user notification (e.g., `'chat:done'`, `'chat:error'`)
- **THEN** the hook system SHALL invoke all `notification` handlers in priority order, passing a context object containing `event` (string event type), `data` (event payload), and `notify` (the notification composable's notify function)

#### Scenario: Action-button:click stage invocation
- **WHEN** the user clicks a plugin-contributed button in `PluginActionBar` whose owning plugin is `state` and whose `buttonId` is `recompute-state`
- **THEN** the dispatcher SHALL invoke only handlers registered by the `state` plugin for the `action-button:click` stage, in priority order, passing a context with `buttonId: "recompute-state"`, `pluginName: "state"`, `series`, `name`, `storyDir`, `lastChapterIndex`, and the curried helpers `runPluginPrompt`, `notify`, `reload`
- **AND** the curried helper functions SHALL be `runPluginPrompt(promptFile, opts?)`, `notify(input)`, and `reload()`

#### Scenario: Action-button:click handlers are filtered by owning plugin
- **WHEN** plugin A and plugin B both register `action-button:click` handlers and the user clicks a button owned by plugin A
- **THEN** the dispatcher SHALL invoke plugin A's handlers and SHALL NOT invoke plugin B's handlers, regardless of whether plugin B's handler internally checks `buttonId`

#### Scenario: Action-button:click awaits async handlers
- **WHEN** an `action-button:click` handler returns a promise
- **THEN** the dispatcher SHALL await every handler's promise (in priority order) and the bar's qualified `pendingKey` (`${pluginName}:${buttonId}`) SHALL stay set until the aggregate dispatch settles

#### Scenario: Action-button:click default error notification
- **WHEN** an `action-button:click` handler rejects without itself emitting a notification
- **THEN** the dispatcher SHALL emit a default error toast via the notification system referencing the failed button's label and the error message, and SHALL still resolve the dispatch (no unhandled rejection)

#### Scenario: chapter:render:after stage invocation
- **WHEN** `useMarkdownRenderer.renderChapter()` has finished markdown parsing, DOMPurify sanitization, and placeholder reinjection
- **THEN** it SHALL dispatch `chapter:render:after` once per chapter render with the final `RenderToken[]` passed by reference, so handlers may mutate it in place to add, remove, or decorate tokens, for every chapter (not just the last)

#### Scenario: chapter:dom:ready stage invocation
- **WHEN** Vue commits a chapter's `v-html` token render to the live DOM
- **THEN** the hook SHALL dispatch once on mount and on every subsequent render commit (e.g. when `tokens` change or `renderEpoch` bumps) for every chapter, passing `container` (the chapter's root `HTMLElement`, e.g. `div.chapter-content`), `tokens` (the same `RenderToken[]` passed through `chapter:render:after`), `rawMarkdown` (the original chapter string), and `chapterIndex` (zero-based)
- **AND** the stage SHALL be the canonical entry point for inspecting, measuring, or annotating live DOM nodes (`Range` construction, `IntersectionObserver` attachment, computed-style reads) and MUST NOT be used for content mutation that would re-trigger a render commit cycle

#### Scenario: chapter:dom:dispose stage invocation
- **WHEN** a `ChapterContent` instance is about to unmount (route navigation, story switch, or component teardown)
- **THEN** the hook SHALL dispatch with `container` (the same `HTMLElement` previously passed via `chapter:dom:ready`) and `chapterIndex`, so plugins release container-keyed references (e.g. `Range` objects registered against `Highlight` instances) and prevent detached-DOM leaks across long sessions

#### Scenario: chat:send:before dispatch timing
- **WHEN** `useChatApi.sendMessage()` or `useChatApi.resendMessage()` sends a chat message
- **THEN** the hook SHALL dispatch strictly before the WebSocket `chat:send`/`chat:resend` message is sent or, on the fallback path, before the HTTP POST body is serialised

#### Scenario: story:switch stage invocation
- **WHEN** the active story changes
- **THEN** the hook SHALL dispatch from `useChapterNav.loadFromBackend()` after the new story's metadata is committed to module state but before chapter content is displayed, so plugins can reset or initialise per-story state

#### Scenario: chapter:change stage invocation
- **WHEN** the currently displayed chapter index changes
- **THEN** the hook SHALL dispatch from `useChapterNav.navigateTo()`, `reloadToLast()`, and the route-watcher branches inside `initRouteSync()`, and SHALL also dispatch once during initial story load with `previousIndex: null`

### Requirement: Notification hook context

The `notification` frontend stage SHALL pass `{ event: string, data: Record<string, unknown>, notify: (options: NotifyOptions) => string }`, where `event` is the triggering WebSocket event type. Handlers SHALL emit notifications by calling `context.notify()`; the dispatcher itself SHALL NOT emit any notification. Core code SHALL dispatch the stage for WebSocket and HTTP-fallback completions; plugins SHALL only register handlers.

#### Scenario: Plugin receives notify function in context
- **WHEN** a `notification` hook handler is invoked
- **THEN** the context SHALL contain a callable `notify` function with the same signature as `useNotification().notify`

#### Scenario: Core code owns dispatch across transport paths
- **WHEN** a WebSocket `chat:done`/`chat:error` event arrives or an HTTP fallback chat completes
- **THEN** core application code (e.g. `useChatApi.ts`) SHALL dispatch `notification` via `frontendHooks.dispatch('notification', ctx)`, and plugins SHALL only call `register('notification', handler)` and `ctx.notify(...)`, never dispatching the hook themselves

#### Scenario: Multiple plugins can emit different notifications
- **WHEN** two plugins both have `notification` handlers for the same event
- **THEN** each plugin can independently call `context.notify()` with different options, resulting in multiple notifications

#### Scenario: Notification dispatched on HTTP fallback completion
- **WHEN** a chat request completes via the HTTP fallback path (not WebSocket)
- **THEN** the core code SHALL dispatch the `notification` hook with `event: 'chat:done'` and relevant data, identical to the WebSocket path

### Requirement: Pre-write hook stage

The hook system SHALL define a `pre-write` stage dispatched after the OpenRouter response is confirmed valid and before any content is written to the chapter file. Its context SHALL include `message` (raw user input), `chapterPath`, `storyDir`, `series`, `name`, and `preContent` (initially empty, which handlers MAY append to). After all handlers run, the server SHALL write `context.preContent` before streaming AI content; when no handler modifies it, nothing is written.

#### Scenario: Pre-write stage dispatched before file writing
- **WHEN** the OpenRouter API returns a valid streaming response and the chapter file is opened for writing
- **THEN** the server SHALL dispatch the `pre-write` hook stage with the context object before writing any content to the file

#### Scenario: Pre-write context fields
- **WHEN** `pre-write` dispatches
- **THEN** the context SHALL contain `message` (the raw user input), `chapterPath` (the target chapter file path), `storyDir`, `series`, `name`, and `preContent` (initially empty, which handlers MAY append to)

#### Scenario: Pre-write handler sets preContent
- **WHEN** a `pre-write` handler sets `context.preContent` to a non-empty string
- **THEN** the server SHALL write that string to the chapter file before streaming AI content

#### Scenario: No pre-write handlers registered
- **WHEN** no plugin has registered a `pre-write` handler
- **THEN** `context.preContent` SHALL remain empty and the server SHALL write only AI response content to the chapter file

#### Scenario: Multiple pre-write handlers append content
- **WHEN** two `pre-write` handlers both append to `context.preContent` (handler A at priority 50, handler B at priority 100)
- **THEN** handler A's content SHALL appear before handler B's content in the final `preContent` string

### Requirement: Priority ordering

Each hook handler SHALL have a numeric `priority` value. Handlers with lower priority numbers SHALL execute before handlers with higher priority numbers. The default priority SHALL be `100` when not explicitly specified. When two handlers have the same priority, they SHALL execute in the order they were registered.

#### Scenario: Handlers execute in priority order
- **WHEN** three handlers are registered for `prompt-assembly` with priorities 50, 100, and 200
- **THEN** the handler with priority 50 SHALL execute first, followed by 100, then 200

#### Scenario: Default priority assignment
- **WHEN** a handler is registered without specifying a priority
- **THEN** the handler SHALL be assigned a default priority of `100`

#### Scenario: Same priority maintains registration order
- **WHEN** two handlers are registered for `post-response` both with priority 100, where handler A is registered before handler B
- **THEN** handler A SHALL execute before handler B

### Requirement: Handler registration

Plugins SHALL register hook handlers via `hooks.on(stage, handler, priority?)` where `stage` is a valid hook stage name, `handler` is an async function, and `priority` is an optional numeric value defaulting to `100`. The `hooks.on()` method SHALL validate that the stage name is one of the defined hook stages and SHALL reject unknown stage names with a logged error.

#### Scenario: Register a handler with explicit priority
- **WHEN** a plugin calls `hooks.on('prompt-assembly', myHandler, 50)`
- **THEN** the hook system SHALL register `myHandler` for the `prompt-assembly` stage with priority 50

#### Scenario: Register a handler with default priority
- **WHEN** a plugin calls `hooks.on('post-response', myHandler)`
- **THEN** the hook system SHALL register `myHandler` for the `post-response` stage with the default priority of 100

#### Scenario: Register handler for invalid stage
- **WHEN** a plugin calls `hooks.on('invalid-stage', myHandler)`
- **THEN** the hook system SHALL log an error identifying the plugin and the invalid stage name, and SHALL NOT register the handler

#### Scenario: Handler is an async function
- **WHEN** a plugin registers a handler that returns a Promise
- **THEN** the hook system SHALL await the handler's completion before proceeding to the next handler in the stage

The frontend `FrontendHookDispatcher` SHALL use `hooks.register(stage, handler, priority?)` where `stage` is a valid frontend hook stage name, `handler` is a synchronous function, and `priority` is an optional numeric value defaulting to `100`. The `FrontendHookDispatcher` supports the `frontend-render` and `notification` stages; `register()` SHALL validate that the stage name is one of these and SHALL log a warning and skip registration for unknown stage names. The `FrontendHookDispatcher` class SHALL be preserved as a TypeScript class (NOT converted to a Vue composable) for backward compatibility with existing plugin `frontend.js` modules that call `register(frontendHooks)`. The class API (`register`, `dispatch`) SHALL remain identical in signature and behavior.

#### Scenario: Frontend register a handler with explicit priority
- **WHEN** a plugin calls `hooks.register('frontend-render', myHandler, 50)`
- **THEN** the hook system SHALL register `myHandler` for the `frontend-render` stage with priority 50

#### Scenario: Frontend register a handler with default priority
- **WHEN** a plugin calls `hooks.register('frontend-render', myHandler)`
- **THEN** the hook system SHALL register `myHandler` for the `frontend-render` stage with the default priority of 100

#### Scenario: Frontend register handler for invalid stage
- **WHEN** a plugin calls `hooks.register('invalid-stage', myHandler)`
- **THEN** the hook system SHALL log a warning identifying the invalid stage name and SHALL NOT register the handler

#### Scenario: Handler is called synchronously
- **WHEN** `dispatch('frontend-render', context)` invokes registered handlers
- **THEN** each handler SHALL be called synchronously in priority order; handlers are NOT awaited

#### Scenario: Existing plugin frontend.js modules remain compatible
- **WHEN** an existing plugin's `frontend.js` module calls `register(frontendHooks)` where `frontendHooks` is a `FrontendHookDispatcher` instance
- **THEN** the call SHALL succeed with the same API surface as the vanilla JS implementation, because the class is preserved as-is (not converted to a composable)

### Requirement: Plugin registration interface

The plugin backend module registration function SHALL accept a `PluginRegisterContext` object instead of a bare `HookDispatcher`. The context object SHALL contain `hooks` (a `PluginHooks` wrapper that auto-binds plugin name and baseLogger) and `logger` (a `Logger` instance scoped to the plugin name). The plugin manager SHALL construct this context object when loading each backend module.

#### Scenario: Backend module receives context object
- **WHEN** the plugin manager loads a backend module that exports a `register` function
- **THEN** it SHALL call `register(context)` where `context` is `{ hooks: PluginHooks, logger: Logger }` instead of calling `register(hookDispatcher)` directly

#### Scenario: Plugin accesses hook dispatcher from context
- **WHEN** a plugin's `register(context)` function needs to register hooks
- **THEN** it SHALL use `context.hooks.register(stage, handler, priority)` to register handlers (plugin name and baseLogger are auto-bound)

#### Scenario: Plugin accesses logger from context
- **WHEN** a plugin's `register(context)` function needs to log information
- **THEN** it SHALL use `context.logger.info(message, data)` (or debug/warn/error) to emit structured log entries

### Requirement: Handler execution

For each backend hook stage invocation the hook system SHALL execute all registered handlers in priority order. `response-stream` handlers SHALL transform the chunk by assigning `context.chunk` (return values are ignored, as for all backend stages); assigning `""` drops the chunk. `prompt-assembly` handlers SHALL receive a mutable context with `templateVariables` and `promptFragments`. `strip-tags` handlers SHALL receive a registration API to declare tag names for server-side stripping.

#### Scenario: Prompt-assembly handler contributes a prompt fragment
- **WHEN** a `prompt-assembly` handler pushes a string into `context.promptFragments`
- **THEN** the prompt assembly pipeline SHALL include that string in the final system prompt

#### Scenario: Prompt-assembly handler modifies template variables
- **WHEN** a `prompt-assembly` handler sets `context.templateVariables.customVar = 'value'`
- **THEN** the Vento template SHALL have access to `customVar` during rendering

#### Scenario: Response-stream handler transforms via context mutation
- **WHEN** a `response-stream` handler assigns a new string to `context.chunk`
- **THEN** that new value SHALL be what is written to the chapter file, accumulated into the full response, and emitted to the `onDelta` callback

#### Scenario: Post-response handler runs side effect
- **WHEN** a `post-response` handler executes the `state-patches` binary
- **THEN** the side effect SHALL complete before the server sends the HTTP response to the client

#### Scenario: Strip-tags handler adds custom tag for stripping
- **WHEN** a `strip-tags` handler registers the tag name `imgthink`
- **THEN** the server SHALL strip `<imgthink>...</imgthink>` from chapter content when building `previous_context`

### Requirement: Frontend-render handler execution

`FrontendHookDispatcher.dispatch(stage, context)` SHALL execute all `frontend-render` handlers synchronously in priority order. Handlers SHALL receive a mutable context with `text` (raw markdown), `placeholderMap` (`Map<string, string>` of placeholder to rendered HTML), and `options` (caller rendering options), and SHALL mutate these directly. The dispatcher SHALL NOT copy or merge return values, SHALL log a throwing handler and continue with the next, and SHALL return the context object.

#### Scenario: Frontend-render handler extracts and renders a tag
- **WHEN** a `frontend-render` handler (e.g., the `options` plugin at priority 50) is invoked with a context containing `<options>` blocks in `context.text`
- **THEN** the handler SHALL replace each `<options>` block in `context.text` with a placeholder comment and add a corresponding `placeholder → renderedHTML` entry to `context.placeholderMap`
- **AND** placeholder comments SHALL follow the `<!--STATUS_BLOCK_0-->` form, i.e. a `STATUS_BLOCK_0`-style marker mapped in `placeholderMap`

#### Scenario: Frontend handler error does not halt dispatch
- **WHEN** handler A (priority 50) throws an error and handler B (priority 100) is also registered for `frontend-render`
- **THEN** the dispatcher SHALL log the error from handler A and proceed to execute handler B

#### Scenario: Dispatcher returns the context without copying or merging
- **WHEN** `dispatch(stage, context)` runs `frontend-render` handlers and a handler returns a value
- **THEN** the returned value SHALL be ignored, the same context object SHALL be returned, and the context SHALL NOT be copied, with all handler signatures and context shapes having TypeScript type definitions

### Requirement: Error isolation

If a handler throws, the hook system SHALL catch it, log plugin name, stage, and dispatch phase (`"serial"` or `"parallel"`), increment that `HandlerEntry`'s `errorCount`, and continue remaining handlers. A single failure SHALL NOT prevent other handlers or fail the request; `errorCount` SHALL be in memory only, resetting on restart and never persisted to disk. Parallel isolation SHALL use `Promise.allSettled`, emitting one `log.error` per rejection without rethrowing.

#### Scenario: Handler throws and others continue

- **WHEN** handler A (priority 50, serial) throws an error and handler B (priority 100, serial) is also registered for the same stage
- **THEN** the hook system SHALL log the error from handler A with `dispatchPhase: "serial"` per the `hook-parallel-dispatch` bucket assignment, increment handler A's `errorCount` by one, and proceed to execute handler B normally

#### Scenario: Error log includes context

- **WHEN** a handler from plugin `my-plugin` throws an error during the `post-response` stage
- **THEN** the log entry SHALL include the plugin name `my-plugin`, the stage `post-response`, the `dispatchPhase` (`"serial"` or `"parallel"`), and the error message/stack trace

#### Scenario: Request completes despite handler error

- **WHEN** a `post-response` handler throws an error (in either bucket)
- **THEN** the server SHALL still return the HTTP response with the chapter content successfully

#### Scenario: errorCount increments on repeated throws

- **WHEN** the same handler throws on three separate dispatch calls
- **THEN** `introspect()` SHALL report that handler's `errorCount` as `3` (or higher if additional throws occurred since), and a process restart SHALL reset the count to `0`

#### Scenario: errorCount is not persisted across restarts

- **WHEN** the process is restarted after handler exceptions were recorded
- **THEN** the dispatcher SHALL initialize all `errorCount` values to `0` for newly-loaded handlers and SHALL NOT read any prior counter values from disk

#### Scenario: Parallel bucket — single rejection does not stop the others

- **GIVEN** five parallel handlers, two of which throw
- **WHEN** the parallel pass runs
- **THEN** all five SHALL settle
- **AND** the dispatcher SHALL emit exactly two `log.error` entries, each with `dispatchPhase: "parallel"` and the offending plugin name
- **AND** the corresponding `HandlerEntry.errorCount` values SHALL each increment by one
- **AND** the overall `dispatch()` promise SHALL resolve

### Requirement: Hook stage context documentation

Hook-stage context documentation SHALL match the implementation. `prompt-assembly` SHALL be documented as `{ previousContext, rawChapters, storyDir, series, name }`, with `previousContext` a mutable string array and `rawChapters` a string array. `frontend-render` SHALL be documented as `{ text, placeholderMap, options }`, with mutable `text`, a `Map<string, string>` `placeholderMap`, and `options` being `{ isLastChapter: boolean }`.

#### Scenario: Documentation matches code for prompt-assembly
- **WHEN** `buildPromptFromStory()` dispatches the `prompt-assembly` hook
- **THEN** the context object SHALL contain `previousContext` (string[]), `rawChapters` (string[]), `storyDir` (string), `series` (string), and `name` (string)
- **AND** the documentation SHALL NOT list `{ prompt, variables }`

#### Scenario: Documentation matches code for frontend-render
- **WHEN** the frontend hook dispatcher invokes `frontend-render` handlers
- **THEN** the context object SHALL contain `text` (string), `placeholderMap` (Map<string, string>), and `options` ({ isLastChapter: boolean })
- **AND** the documentation SHALL NOT list `{ text, element }`

### Requirement: Undispatched hook stages documentation

The `strip-tags` hook stage is defined in `VALID_STAGES` but is not currently dispatched anywhere in the codebase. Documentation SHALL note this stage exists for future use but is not yet active. The `response-stream` stage is now dispatched (see the Response-stream hook dispatch point requirement) and SHALL NOT appear in any list of dormant/undispatched stages.

#### Scenario: Documentation lists only strip-tags as dormant
- **WHEN** a reader consults the plugin-hooks specification or `docs/plugin-system/overview.md` for a list of hook stages that exist but are not dispatched
- **THEN** the list SHALL contain only `strip-tags` and SHALL NOT contain `response-stream`

### Requirement: TypeScript type definitions for hooks

The `FrontendHookDispatcher` class SHALL have TypeScript definitions for all handler signatures and context shapes. `FrontendHookHandler<T>` SHALL define `(context: T) => void`, and `FrontendRenderContext` SHALL declare mutable `text: string`, mutable `placeholderMap: Map<string, string>`, and `options: Record<string, unknown>`. The interface SHALL NOT add `registerExtractor`/`registerRenderer`; handlers SHALL mutate context directly. These types SHALL be exported for plugin authors.

#### Scenario: Handler type definitions are available
- **WHEN** a TypeScript plugin module imports hook types from the frontend hook system
- **THEN** it SHALL have access to `FrontendHookHandler<T>`, `FrontendRenderContext`, and related interfaces for compile-time type checking

#### Scenario: FrontendRenderContext matches runtime contract
- **WHEN** an existing plugin's `frontend-render` handler mutates `context.text` and `context.placeholderMap`
- **THEN** the `FrontendRenderContext` type SHALL accept these mutations without type errors, because both properties are typed as mutable (not `readonly`)

#### Scenario: FrontendHookDispatcher typed methods
- **WHEN** the `FrontendHookDispatcher` class is used in TypeScript code
- **THEN** `register(stage, handler, priority?)` SHALL be typed to accept only valid stage names and correctly-typed handler functions, and `dispatch(stage, context)` SHALL be typed to require the correct context shape for each stage

### Requirement: Response-stream hook dispatch point

`executeChat()` in `writer/lib/chat-shared.ts` SHALL dispatch `response-stream` for every non-empty content delta parsed from the LLM SSE stream, both in the main parse loop and for the trailing-buffer flush. The dispatch SHALL occur before the delta is appended to `aiContent`, written to the chapter file via `file.write`, and passed to `onDelta`. If dispatch rejects or a handler throws, the streaming loop SHALL continue with subsequent chunks.

#### Scenario: Dispatch occurs per content delta
- **WHEN** `executeChat()` parses a non-empty `choices[0].delta.content` string from an SSE `data:` line
- **THEN** it SHALL call `hookDispatcher.dispatch("response-stream", payload)` exactly once for that delta, and await the returned promise before proceeding to file write and `onDelta`

#### Scenario: Dispatch occurs for trailing-buffer delta
- **WHEN** the SSE reader signals `done` and a valid non-empty delta remains in the trailing buffer
- **THEN** that delta SHALL also be dispatched through `response-stream` with the same payload shape as loop-body deltas

#### Scenario: No handler registered — streaming unchanged
- **WHEN** `executeChat()` runs an LLM stream and no plugin has called `hooks.register("response-stream", ...)`
- **THEN** the bytes written to the chapter file, the bytes emitted to `onDelta`, and the final `aiContent` value SHALL be byte-for-byte identical to the pre-activation behavior

#### Scenario: Handler exception does not break the stream
- **WHEN** a registered `response-stream` handler throws an exception while processing a chunk
- **THEN** `executeChat()` SHALL continue reading and writing subsequent chunks, the error SHALL be logged by the dispatcher, and the current chunk SHALL be persisted using whatever value is present in `context.chunk` at the time the dispatcher returns

### Requirement: Response-stream payload shape

The `response-stream` context SHALL contain `correlationId`, mutable `chunk`, `series`, `name`, `storyDir`, `chapterPath` (absolute file path), `chapterNumber` (1-based target), and the dispatcher-injected `logger`. A `ResponseStreamPayload` interface SHALL be exported from `writer/types.ts`; the dispatcher SHALL continue accepting `Record<string, unknown>`.

#### Scenario: Payload fields are present and correct
- **WHEN** a `response-stream` handler runs
- **THEN** `context.correlationId`, `context.chunk`, `context.series`, `context.name`, `context.storyDir`, `context.chapterPath`, and `context.chapterNumber` SHALL all be defined and SHALL reflect the current chat request, with `logger` injected by `HookDispatcher` as for all other stages
- **AND** `series` SHALL be the series name under `playground/` and `name` the story name under `playground/<series>/`

#### Scenario: TypeScript type is exported
- **WHEN** a plugin module imports `ResponseStreamPayload` from `writer/types.ts`
- **THEN** the import SHALL succeed and the interface SHALL include the fields listed above

### Requirement: Response-stream chunk transformation semantics

`response-stream` handlers SHALL transform a chunk by assigning a new string to `context.chunk`; after all handlers run, `executeChat()` SHALL use that value for the chapter file, the `aiContent` accumulator, and `onDelta`, ignoring mutations to any other field. A non-string result (`undefined`, `null`, deleted, or any other type) SHALL be coerced to `""` rather than throwing. An empty string SHALL write zero bytes and SHALL NOT invoke `onDelta`.

#### Scenario: Handler transforms the chunk
- **WHEN** a `response-stream` handler assigns `context.chunk = "[redacted]"` for a chunk whose original value is `"sensitive"`
- **THEN** `"[redacted]"` (not `"sensitive"`) SHALL be appended to `aiContent`, written to the chapter file, and passed to `onDelta`

#### Scenario: Handler drops the chunk
- **WHEN** a `response-stream` handler assigns `context.chunk = ""`
- **THEN** nothing SHALL be written to the chapter file for that chunk, `aiContent` SHALL be unchanged, and `onDelta` SHALL NOT be invoked for that chunk

#### Scenario: Multiple handlers compose by priority
- **WHEN** two `response-stream` handlers are registered, one at priority 10 that sets `context.chunk = context.chunk.toUpperCase()` and one at priority 20 that sets `context.chunk = "<" + context.chunk + ">"`
- **THEN** for an original chunk of `"hello"` the final persisted value SHALL be `"<HELLO>"` (priority-10 runs first, priority-20 sees the uppercased value)

#### Scenario: Non-string mutation is coerced to empty
- **WHEN** a handler sets `context.chunk = 42` (number) or `delete context.chunk`
- **THEN** `executeChat()` SHALL treat the chunk as empty, write nothing, and not invoke `onDelta` — no `TypeError` SHALL propagate

#### Scenario: Other field mutations do not affect persistence
- **WHEN** a handler assigns `context.chapterPath = "/tmp/elsewhere.md"` or `context.chapterNumber = 999`
- **THEN** `executeChat()` SHALL continue to write to the original `chapterPath` resolved from the request, and SHALL return the original `chapterNumber` in its result

### Requirement: chat:send:before hook context and return-value contract

The `chat:send:before` stage SHALL pass `{ message: string, series: string, story: string, mode: "send" | "resend" }`. A handler MAY return a `string` to replace `context.message` for later handlers and the network send, and MAY mutate `context.message` directly; a returned string SHALL take precedence and non-string returns SHALL be ignored. `useChatApi` SHALL send the final message. Handler errors SHALL be logged via `console.error` and dispatch SHALL continue.

#### Scenario: Handler rewrites outgoing message via return value
- **WHEN** a `chat:send:before` handler returns the string `"/expanded command"` for an input `message` of `"/cmd"`
- **THEN** the subsequent handlers and the network send SHALL see `context.message === "/expanded command"`

#### Scenario: Handler returns non-string
- **WHEN** a `chat:send:before` handler returns `undefined`, `null`, a number, or an object
- **THEN** `context.message` SHALL NOT be changed by that handler's return value

#### Scenario: Direct mutation is honoured unless a string is returned
- **WHEN** a `chat:send:before` handler mutates `context.message` directly, with or without also returning a string
- **THEN** the mutation SHALL apply to subsequent handlers and the network send, but when the handler also returns a string that returned string SHALL take precedence

#### Scenario: Multiple handlers chain transformations
- **WHEN** two `chat:send:before` handlers are registered, the first returning `"A"` and the second returning `"A → B"`
- **THEN** the final `context.message` SHALL be `"A → B"` and handlers SHALL run in priority order (lower number first), matching the existing ordering semantics

#### Scenario: Handler throws mid-pipeline
- **WHEN** a `chat:send:before` handler throws after mutating `context.message`
- **THEN** the dispatcher SHALL log the error and proceed to the next handler with the mutated `context.message`

#### Scenario: Dispatch occurs before WebSocket send
- **WHEN** `useChatApi.sendMessage(series, story, msg)` is invoked and the WebSocket is connected and authenticated
- **THEN** the `chat:send:before` hook SHALL be dispatched and its final `context.message` SHALL be used as the `message` field of the emitted `chat:send` WebSocket message

#### Scenario: Dispatch occurs before HTTP fallback POST
- **WHEN** `useChatApi.sendMessage(series, story, msg)` is invoked and no WebSocket connection is available
- **THEN** the `chat:send:before` hook SHALL be dispatched and its final `context.message` SHALL be used as the `message` property of the JSON POST body to `/api/stories/<series>/<story>/chat`

#### Scenario: Mode field reflects resend
- **WHEN** `useChatApi.resendMessage()` dispatches the hook
- **THEN** `context.mode` SHALL equal `"resend"`; when called from `sendMessage()` it SHALL equal `"send"`

### Requirement: chapter:render:after hook context and mutation model

The `chapter:render:after` stage SHALL pass `{ tokens: RenderToken[], rawMarkdown: string, options: RenderOptions }`, with `tokens` by reference and mutable. It SHALL dispatch exactly once per `renderChapter()` invocation, after DOMPurify sanitization and `reinjectPlaceholders()`, before the tokens are returned. If handlers add, replace, or mutate HTML-bearing tokens, the final HTML MUST be re-sanitized through DOMPurify before return. Handler return values SHALL be ignored.

#### Scenario: Handler receives sanitized tokens
- **WHEN** `renderChapter("# hello")` completes sanitization
- **THEN** a `chapter:render:after` handler SHALL receive `context.tokens` containing the already-sanitized HTML token(s), `context.rawMarkdown` SHALL be the original unmodified chapter markdown, and `context.options` SHALL be the same options passed to `renderChapter()`

#### Scenario: Handler mutates tokens in place
- **WHEN** a handler calls `context.tokens.push({ type: "html", content: "<div>annotation</div>" })`
- **THEN** `renderChapter()` SHALL return the array including the pushed token
- **AND** handlers MAY also splice the array or reassign an element's `.content` to alter the rendered output
- **AND** the handler's return value SHALL be ignored (informational stage)

#### Scenario: Hook fires for every chapter, not only the last
- **WHEN** `renderChapter(md, { isLastChapter: false })` is called
- **THEN** the `chapter:render:after` hook SHALL be dispatched and `context.options.isLastChapter` SHALL be `false`

#### Scenario: Dispatcher re-sanitizes mutated token HTML
- **WHEN** a `chapter:render:after` handler sets a token's `.content` to `"<p>hi</p><script>alert(1)</script>"`
- **THEN** after the hook dispatch completes, `renderChapter()` SHALL re-run DOMPurify over the mutated token(s) before returning
- **AND** the returned token's `.content` SHALL NOT contain the `<script>` element or its inline JavaScript

#### Scenario: Plugin mutates token to include script tags
- **WHEN** a plugin mutates a token to include `<script>` tags (or inline event handlers such as `onclick=`, or `javascript:` URLs)
- **THEN** the script tags, event handlers, and dangerous URIs SHALL be stripped by the dispatcher's re-sanitization step before `renderChapter()` returns
- **AND** that re-sanitization SHALL use the same DOMPurify configuration as the primary pass and SHALL be the authoritative safety net, though plugins are still encouraged to sanitize their own HTML defensively

#### Scenario: Unmutated tokens bypass re-sanitization
- **WHEN** no `chapter:render:after` handler mutates the tokens array or any token's content
- **THEN** `renderChapter()` MAY return the tokens without re-running DOMPurify (no-op optimisation)

### Requirement: story:switch hook context and dispatch

The `story:switch` stage SHALL pass `{ previousSeries: string | null, previousStory: string | null, series: string, story: string, chapters: { number: number }[] }`, where `chapters` is the ascending chapter list whose length equals the chapter total. It SHALL dispatch from `useChapterNav.loadFromBackend()` after metadata and chapters are committed, before the first `chapter:change`, and SHALL NOT fire when the same series and story are already loaded. Handler return values SHALL be ignored.

#### Scenario: Switch from no story to a backend story
- **WHEN** `loadFromBackend("seriesA", "storyA")` is called as the first load, and the story has chapters numbered [5, 10, 15]
- **THEN** the hook SHALL dispatch with `previousSeries: null, previousStory: null, series: "seriesA", story: "storyA", chapters: [{ number: 5 }, { number: 10 }, { number: 15 }]`

#### Scenario: Switch between two backend stories
- **WHEN** `loadFromBackend("seriesB", "storyB")` is called while `seriesA/storyA` is active, and storyB has chapters numbered [29, 30, 31]
- **THEN** the hook SHALL dispatch with `previousSeries: "seriesA", previousStory: "storyA", series: "seriesB", story: "storyB", chapters: [{ number: 29 }, { number: 30 }, { number: 31 }]`

#### Scenario: Reloading the same story does not fire story:switch
- **WHEN** `reloadToLast()` is called for the currently active story
- **THEN** the `story:switch` hook SHALL NOT be dispatched

#### Scenario: Chapters array enables number-to-position mapping
- **WHEN** a plugin receives `story:switch` with `chapters: [{ number: 29 }, { number: 30 }, ..., { number: 64 }]`
- **THEN** the plugin can determine that chapter number 33 is at position 5 (index 4 + 1) by calling `chapters.findIndex(c => c.number === 33) + 1`

### Requirement: chapter:change hook context and dispatch

The `chapter:change` stage SHALL pass `{ previousIndex: number | null, index: number, chapter: number, series: string, story: string }`, where `previousIndex` is `null` on the initial dispatch after `story:switch`. It SHALL dispatch from exactly one canonical site per transition: `navigateTo()`, `reloadToLast()`, the chapter-param branch of `initRouteSync()`, and once during initial story load in `loadFromBackend()` after `story:switch`. Handler return values SHALL be ignored.

#### Scenario: Navigate next
- **WHEN** `next()` is called while `currentIndex === 2` for `series/story`
- **THEN** the hook SHALL dispatch with `previousIndex: 2, index: 3, chapter: 3 or matching ChapterData.number, series, story`, where `index` is zero-based and `chapter` is the one-based chapter number (typically `index + 1`, or the `ChapterData.number` field)

#### Scenario: Initial load after story:switch
- **WHEN** `loadFromBackend("s", "st")` has just dispatched `story:switch` and committed the initial chapter index
- **THEN** the hook SHALL dispatch exactly once with `previousIndex: null` and the initial `index`

#### Scenario: No-op navigation does not fire
- **WHEN** a route watcher triggers with a chapter param equal to the current `currentIndex + 1`
- **THEN** the `chapter:change` hook SHALL NOT be dispatched

### Requirement: TypeScript type extensions for new frontend hook stages

The frontend types in `reader-src/src/types/index.ts` and `reader-src/src/lib/plugin-hooks.ts` SHALL be extended: `HookStage` SHALL add `"chat:send:before" | "chapter:render:after" | "story:switch" | "chapter:change"`; `ContextMap` SHALL map each to `ChatSendBeforeContext`, `ChapterRenderAfterContext`, `StorySwitchContext`, and `ChapterChangeContext`; `VALID_STAGES` SHALL include the four names so `register()` does not warn.

#### Scenario: Plugin registers handler for new stage without warning
- **WHEN** a plugin calls `hooks.register("chapter:change", handler)` during `initPlugins()`
- **THEN** `FrontendHookDispatcher.register()` SHALL NOT emit the "Invalid frontend hook stage" warning, and the handler SHALL be added to the dispatcher

#### Scenario: Type checker accepts chat:send:before return value
- **WHEN** a TypeScript plugin declares `register(hooks) { hooks.register("chat:send:before", (ctx) => "new message"); }`
- **THEN** the project SHALL type-check successfully under the existing `strict` compiler settings, because the `chat:send:before` handler type permits returning `string | void` while other stages continue to use `HookHandler<T>` returning `void`

### Requirement: Plugin readiness signals

`usePlugins()` SHALL expose two reactive flags. `pluginsReady` SHALL flip to `true` only when `initPlugins()` fully succeeds. `pluginsSettled` SHALL flip to `true` whenever `initPlugins()` finishes, success or failure. Both SHALL start `false`, flip at most once per page lifetime, and never flip back; on failure `pluginsSettled` SHALL be `true` while `pluginsReady` stays `false`, and the failure SHALL surface as a visible diagnostic.

#### Scenario: Successful initialization flips both flags
- **WHEN** `initPlugins()` runs against an `/api/plugins` response listing three plugins, all of whose `frontend.js` modules import and `register()` successfully
- **THEN** every manifest was fetched, every `frontend.js` imported, and every `register()` resolved, and `pluginsReady.value` and `pluginsSettled.value` SHALL both flip from `false` to `true`
- **AND** the exposed flags SHALL be `pluginsReady: Ref<boolean>` and `pluginsSettled: Ref<boolean>`

#### Scenario: Fetch failure flips only pluginsSettled
- **WHEN** the `/api/plugins` request fails (network error, non-2xx status, or JSON parse error)
- **THEN** `pluginsReady.value` SHALL remain `false`, `pluginsSettled.value` SHALL flip to `true`, and a user-visible failure notification SHALL be emitted

#### Scenario: Per-plugin import failure flips only pluginsSettled
- **WHEN** any plugin's dynamic `import()` or `register()` throws
- **THEN** `pluginsReady.value` SHALL remain `false`, `pluginsSettled.value` SHALL flip to `true`, and a user-visible failure notification SHALL be emitted

### Requirement: Idempotent and concurrency-safe plugin initialization

`initPlugins()` SHALL be safe to call multiple times concurrently. The composable SHALL hold a module-level in-flight initialization promise; if `initPlugins()` is invoked while a previous call is still pending, the new call SHALL await the same promise rather than starting a second initialization. Once `pluginsSettled` is `true`, subsequent calls SHALL return immediately without performing any work.

#### Scenario: Concurrent initPlugins calls share one in-flight promise
- **WHEN** two callers invoke `initPlugins()` synchronously, before the first call has resolved
- **THEN** both calls SHALL await the same in-flight promise, the `/api/plugins` endpoint SHALL be fetched at most once, and each plugin's `register()` SHALL be invoked at most once

#### Scenario: initPlugins after settled is a no-op
- **WHEN** `initPlugins()` is called a second time after `pluginsSettled.value === true`
- **THEN** the call SHALL return immediately, SHALL NOT re-fetch plugins, SHALL NOT re-import modules, and SHALL NOT re-invoke any `register()` function

### Requirement: Async register() functions are awaited

`initPlugins()` SHALL treat the return value of each plugin's `register()` function as a possible thenable: it SHALL await `Promise.resolve(register(...))` before considering that plugin's initialization complete. A plugin whose `register()` returns a `Promise` SHALL therefore be guaranteed to have completed all asynchronous setup (e.g. dynamic imports of its own dependencies, hook registrations performed inside `await`-ed code) before `pluginsReady` or `pluginsSettled` flip.

#### Scenario: Async register completes before pluginsReady flips
- **WHEN** a plugin's `register()` returns a `Promise` that resolves after a 50ms async hook registration
- **THEN** `pluginsReady.value` SHALL remain `false` until that `Promise` has resolved, even if all other plugins registered synchronously

### Requirement: Hook registry exposes handler counts

The `FrontendHookDispatcher` SHALL expose a `getHandlerCount(stage: HookStage): number` method returning the current number of registered handlers for the given stage. This API supports diagnostic instrumentation, tests asserting registration order, and future render-time gating decisions. The method SHALL be a synchronous, side-effect-free read of internal state.

#### Scenario: getHandlerCount reflects registration state
- **WHEN** two plugins each register a `frontend-render` handler and one plugin registers a `chapter:render:after` handler
- **THEN** `frontendHooks.getHandlerCount("frontend-render")` SHALL return `2` and `frontendHooks.getHandlerCount("chapter:render:after")` SHALL return `1`

### Requirement: Chapter rendering is gated on pluginsSettled

Components that mount the markdown rendering pipeline (specifically `ContentArea.vue` mounting `ChapterContent.vue`) SHALL NOT mount the chapter rendering subtree until `pluginsSettled.value === true`. The gate SHALL use `pluginsSettled` (not `pluginsReady`) so that a plugin-load failure does not permanently hide chapter content; in the failure case, the chapter SHALL render against the empty plugin handler set, matching the existing "no plugins registered" rendering contract.

#### Scenario: Chapter does not mount before pluginsSettled
- **WHEN** `currentContent.value` is non-empty but `pluginsSettled.value === false`
- **THEN** `<ChapterContent>` SHALL NOT be mounted; `ContentArea` SHALL render a loading placeholder

#### Scenario: Chapter mounts after plugins settle, including on failure
- **WHEN** `pluginsSettled` flips to `true` (regardless of `pluginsReady`'s value) and `currentContent.value` is non-empty
- **THEN** `<ChapterContent>` SHALL mount and `useMarkdownRenderer` SHALL run with the currently-registered handler set

### Requirement: Hook handler origin tracking

`FrontendHookDispatcher.register()` SHALL accept an optional `originPluginName` recording the owning plugin. `usePlugins.ts` SHALL pass each plugin a per-plugin proxy `hooks` object that supplies the origin automatically. For all stages except `action-button:click` the recorded origin SHALL NOT affect dispatch; for `action-button:click` the dispatcher SHALL filter handlers by `originPluginName === context.pluginName`.

#### Scenario: Per-plugin proxy curries origin
- **WHEN** `usePlugins.ts` imports plugin X's `frontend.js` and calls its `register(hooks)`
- **THEN** the `hooks` argument SHALL be a proxy whose `register(stage, handler, priority)` calls `FrontendHookDispatcher.register(stage, handler, priority, "X")` so the origin is recorded automatically

#### Scenario: Origin is no-op for non-action-button stages
- **WHEN** a plugin registers a `frontend-render` handler
- **THEN** the dispatcher SHALL invoke that handler for every `frontend-render` dispatch regardless of the recorded origin (no filtering)

### Requirement: Backend HookDispatcher exposes per-handler introspection

The backend `HookDispatcher` SHALL expose `introspect(): Record<HookStage, Array<{ plugin: string | undefined, priority: number, errorCount: number }>>` returning registered entries for every stage sorted by ascending priority. The method SHALL be synchronous, perform no I/O, and return a fresh shallow copy so caller mutations do not affect future dispatches. `errorCount` SHALL reflect caught exceptions for that entry since process start.

#### Scenario: introspect reflects registration
- **WHEN** plugin A has registered a `prompt-assembly` handler at priority 50, plugin B has registered a `prompt-assembly` handler at priority 100, and no other handlers exist
- **THEN** `hookDispatcher.introspect()["prompt-assembly"]` SHALL equal an array of two entries `[{plugin: "A", priority: 50, errorCount: 0}, {plugin: "B", priority: 100, errorCount: 0}]` in that order

#### Scenario: introspect is side-effect free
- **WHEN** `hookDispatcher.introspect()` is called twice in succession with no intervening register/dispatch calls
- **THEN** both calls SHALL return arrays that compare deep-equal

#### Scenario: Caller mutation does not affect dispatcher state
- **WHEN** a caller takes the returned object and mutates one of the entry arrays
- **THEN** subsequent calls to `dispatch()` and `introspect()` SHALL behave as if no caller mutation occurred (the returned arrays are detached copies)

### Requirement: Frontend FrontendHookDispatcher exposes per-handler introspection

The frontend `FrontendHookDispatcher` SHALL expose `introspect(): Record<HookStage, Array<{ plugin: string | undefined, priority: number, errorCount: number }>>` with the backend contract: synchronous, fresh shallow copy, no I/O, with `errorCount` counting caught exceptions since SPA boot. The existing `getHandlerCount(stage)` SHALL be preserved and keep returning the per-stage handler count.

#### Scenario: Frontend introspect parallels backend
- **WHEN** a plugin registers a `frontend-render` handler at priority 100 and `chapter:render:after` at priority 200
- **THEN** `frontendHooks.introspect()["frontend-render"]` SHALL equal `[{plugin: <name>, priority: 100, errorCount: 0}]` and `frontendHooks.introspect()["chapter:render:after"]` SHALL equal `[{plugin: <name>, priority: 200, errorCount: 0}]`

### Requirement: Frontend dispatcher rejects async handlers on non-action stages

`FrontendHookDispatcher.register(stage, handler, priority?, originPluginName?)` SHALL synchronously throw an `Error` when `stage !== "action-button:click"` and `handler.constructor.name === "AsyncFunction"`. The message SHALL name the stage, name the plugin when `originPluginName` is supplied, and include a one-line migration hint pointing to `register(stage, (ctx) => { void doAsync(ctx).catch(log.error); })`. For `action-button:click` async handlers SHALL remain accepted.

#### Scenario: Async handler on frontend-render is rejected
- **WHEN** a plugin calls `frontendHooks.register("frontend-render", async (ctx) => { /* ... */ })`
- **THEN** the call SHALL throw an `Error` whose message names `frontend-render` and includes the wrapping migration hint, and the handler SHALL NOT appear in `frontendHooks.introspect()["frontend-render"]`

#### Scenario: Async handler on action-button:click is allowed
- **WHEN** a plugin calls `frontendHooks.register("action-button:click", async (ctx) => { /* ... */ })`
- **THEN** the call SHALL succeed and the handler SHALL appear in `frontendHooks.introspect()["action-button:click"]`
- **AND** the rejection guard SHALL be exactly `stage === "action-button:click"` for the accepted case, so every other stage rejects async handlers

#### Scenario: Sync handler on any stage is allowed
- **WHEN** a plugin calls `frontendHooks.register("frontend-render", (ctx) => { /* ... */ })`
- **THEN** the call SHALL succeed regardless of stage

### Requirement: Boot-time declare-vs-register cross-check for frontend dispatcher

`FrontendHookDispatcher` SHALL expose `finalizeBoot(): void`. It SHALL compare each plugin's manifest `hooks[]` declarations with the frontend stages the plugin registered through its per-plugin proxy, ignoring stages outside `KNOWN_FRONTEND_STAGES`. For plugins whose non-empty `hooks` manifest differs symmetrically from the registered stages, it SHALL report `declaredOnly` and `registeredOnly` stages. Plugins omitting `hooks` SHALL be exempt, and `finalizeBoot()` SHALL NOT throw.

#### Scenario: Manifest declared, register matches
- **WHEN** plugin X's manifest declares `hooks: [{stage: "frontend-render"}]` and plugin X's `register()` calls `hooks.register("frontend-render", h)` only
- **THEN** `finalizeBoot()` SHALL produce no mismatch report for plugin X

#### Scenario: Frontend declaration comparison rules
- **WHEN** the SPA bootstrap calls `finalizeBoot()` exactly once after all plugins register, and it computes mismatches
- **THEN** `declaredFrontend(plugin) = manifest.hooks.map(h => h.stage).filter(s => s ∈ KNOWN_FRONTEND_STAGES)`, sourced from the existing `GET /api/plugins` listing, and `registeredFrontend(plugin)` SHALL be the stages on which the plugin's `frontend.js` called `hooks.register(stage, …)` as captured by the per-plugin proxy described in `Hook handler origin tracking`
- **AND** a mismatch SHALL be reported exactly when `symmetricDifference(declaredFrontend, registeredFrontend)` is non-empty

#### Scenario: Mismatch report is observable
- **WHEN** `finalizeBoot()` detects a mismatch
- **THEN** an error banner SHALL be rendered in the SPA listing the mismatches, and the next subsequent `hook-inspector:report` dispatch from the inspector page SHALL include `bootMismatches: Array<{ plugin, declaredOnly: string[], registeredOnly: string[] }>`, while the SPA continues running and plugin authors treat any non-empty mismatch as a hard error to fix

#### Scenario: Manifest declared, register additionally subscribes
- **WHEN** plugin X's manifest declares `hooks: [{stage: "frontend-render"}]` and plugin X's `register()` also calls `hooks.register("chapter:dom:ready", h2)`
- **THEN** `finalizeBoot()` SHALL produce a mismatch report `{ plugin: "X", declaredOnly: [], registeredOnly: ["chapter:dom:ready"] }`

#### Scenario: Manifest omits hooks entirely
- **WHEN** plugin Y's manifest has no `hooks` field and plugin Y registers handlers on multiple stages
- **THEN** `finalizeBoot()` SHALL produce no mismatch report for plugin Y (undeclared plugins are exempt)

#### Scenario: Full-stack plugin's backend-stage declarations are ignored by frontend check
- **WHEN** plugin Z's manifest declares `hooks: [{stage: "prompt-assembly"}, {stage: "frontend-render"}]` and plugin Z's frontend.js only calls `hooks.register("frontend-render", h)`
- **THEN** `finalizeBoot()` SHALL produce no mismatch report for plugin Z because the backend-stage `prompt-assembly` is not in `KNOWN_FRONTEND_STAGES` and is excluded from `declaredFrontend`, with backend-stage enforcement performed by `PluginManager` at backend load time

### Requirement: Dispatchers reject duplicate registration per (plugin, stage) for action-button:click

`FrontendHookDispatcher.register()` SHALL reject a registration whose `(plugin, stage)` pair already has a handler when the stage is `action-button:click`, throwing an `Error` naming the plugin and stage, because that stage dispatches per-button to a single owning plugin and duplicates would make ordering ambiguous. For all other stages plugins MAY register multiple handlers per `(plugin, stage)` at distinct priorities, and the Hook Inspector SHALL render them as separate rows.

#### Scenario: action-button:click duplicate rejected
- **WHEN** a plugin's `frontend.js` calls `hooks.register("action-button:click", h1)` and then `hooks.register("action-button:click", h2)`
- **THEN** the second call SHALL throw an `Error` naming the plugin and `action-button:click`

#### Scenario: Multiple handlers per (plugin, stage) on non-action-button stages
- **WHEN** a plugin's `frontend.js` calls `hooks.register("frontend-render", h1, 30)` and then `hooks.register("frontend-render", h2, 60)`
- **THEN** both registrations SHALL succeed and both handlers SHALL appear in `frontendHooks.introspect()["frontend-render"]` sorted by priority

### Requirement: Plugin handler-event subscription methods on PluginHooks

`PluginHooks` (exposed as `ctx.hooks`) SHALL expose optional `onHandlerStart?(cb)` and `onHandlerEnd?(cb)` methods receiving `HandlerEvent & { kind: "handler-start" | "handler-end" }`. Each SHALL return a synchronous `unsubscribe` closure that removes the subscription. When no dispatcher is attached, the methods SHALL be omitted. Events SHALL be `HandlerEvent` objects whose `event.plugin` names the invoked handler's plugin.

#### Scenario: Plugin subscribes to handler-start
- **WHEN** a plugin's `register(ctx)` invokes `const off = ctx.hooks.onHandlerStart!((ev) => collected.push(ev))` and then a `prompt-assembly` handler from any plugin runs
- **THEN** `collected` SHALL contain at least one event with `kind: "handler-start"` and `stage: "prompt-assembly"`, delivered from the backend `HookDispatcher` per-handler event surface defined by `hook-observability`, so a plugin can observe every other handler's invocation lifecycle without intercepting dispatch
- **AND** the declared signatures SHALL be `onHandlerStart?(cb: (event: HandlerEvent & { kind: "handler-start" }) => void): () => void` and `onHandlerEnd?(cb: (event: HandlerEvent & { kind: "handler-end" }) => void): () => void`

#### Scenario: Unsubscribe closure is idempotent
- **WHEN** a plugin obtains an unsubscribe closure via `ctx.hooks.onHandlerStart!(cb)` and invokes it twice in succession
- **THEN** the first `unsubscribe()` call removes the subscription and the second invocation SHALL be a no-op (no thrown error, no double-removal side effects)

#### Scenario: Subscriber observes other plugins' handler invocations
- **WHEN** plugin A subscribes via `ctx.hooks.onHandlerStart` and plugin B has a registered `response-stream` handler
- **THEN** plugin A SHALL receive `handler-start` events whose `event.plugin === "B"` for every dispatch of plugin B's handler

#### Scenario: Feature-detect via typeof
- **WHEN** a plugin executes `typeof ctx.hooks.onHandlerStart === "function"` against an engine where this capability is active
- **THEN** the expression SHALL evaluate to `true`; conversely on engines without this capability the expression SHALL evaluate to `false` (so plugins can degrade gracefully)

### Requirement: Post-response appendedTag nullability

The `post-response` payload field `appendedTag` SHALL be typed `string | null` and remain OPTIONAL. It SHALL be the non-empty wrapper tag for a tagged plugin-action append and `null` for a tagless plugin-action append; for other runs it SHALL be omitted, so `null` unambiguously means tagless append. Widening from `?: string` SHALL not change other fields, existing dispatch sites SHALL still type-check, and consumers SHALL NOT perform unconditional string operations on it.

#### Scenario: Tagged append reports the tag string

- **WHEN** a plugin-action run with `append: true` and `appendTag: "UpdateVariable"` completes successfully
- **THEN** the dispatched `post-response` context SHALL include `appendedTag: "UpdateVariable"` (a non-null string) and `source: "plugin-action"`

#### Scenario: Tagless append reports null

- **WHEN** a plugin-action run with `append: true` and NO `appendTag` completes successfully
- **THEN** the dispatched `post-response` context SHALL include `appendedTag: null` and `source: "plugin-action"`, and `content` SHALL be the full chapter file content AFTER the verbatim (unwrapped) append

#### Scenario: Non-append dispatches omit appendedTag

- **WHEN** a normal chat completion, a `replace`-mode plugin-action run, or a `discard`-mode plugin-action run dispatches `post-response`
- **THEN** the dispatched context SHALL NOT set `appendedTag` (the field is omitted, not `null`)
- **AND** when `source === "chat"` the payload SHALL NOT set `appendedTag`, so `null` unambiguously means a tagless append

#### Scenario: Widened type keeps existing consumers compiling

- **WHEN** the `PostResponsePayload.appendedTag` field is widened to `?: string | null`
- **THEN** every in-repo `post-response` dispatch site that omits the field SHALL still satisfy the type, and no in-repo `post-response` consumer SHALL perform an unconditional non-null string operation on `appendedTag`

### Requirement: Post-response typed payload and usage field

The `post-response` payload dispatched from `executeChat()` in `writer/lib/chat-shared.ts` SHALL conform to a single exported `PostResponsePayload` interface in `writer/types.ts`, replacing the ad-hoc `Record<string, unknown>` at all four dispatch sites (`write-new-chapter`, `append-to-existing-chapter`, `continue-last-chapter`, `replace-last-chapter`). All members SHALL be `readonly`, mirroring the `PreLlmFetchPayload` pattern.

#### Scenario: Post-response payload core fields and source literals

- **WHEN** any of the four `writeMode` branches dispatches `post-response`
- **THEN** the payload SHALL include `correlationId` (the UUID generated on entry to `executeChat()`, identical to the value seen by `prompt-assembly` and `pre-llm-fetch` for the same request), `content` (full chapter file content for plugin-action append mode, bare LLM response otherwise), `storyDir`, `series`, `name`, `rootDir`, `chapterNumber`, `chapterPath` (absolute path of the chapter file written or appended to), and `source`
- **AND** `source` SHALL be `"chat"` for `write-new-chapter`, `"continue"` for `continue-last-chapter`, and `"plugin-action"` for `append-to-existing-chapter` and `replace-last-chapter`, with `pluginName` set when `source === "plugin-action"`
- **AND** the payload SHALL declare the exact members `correlationId: string`, `content: string`, `storyDir: string`, `series: string`, `name: string`, `rootDir: string`, `chapterNumber: number`, `chapterPath: string`, `source: "chat" | "continue" | "plugin-action"`, `pluginName?: string`, `appendedTag?: string | null`, `usage: TokenUsageRecord | null`, and `endpoint: string`
- **AND** `source` SHALL equal `"chat"` for the write-new-chapter branch, `usage` SHALL be the record that was (or would have been) appended to `_usage.json` or `null` when `tokenUsage.prompt`, `tokenUsage.completion`, or `tokenUsage.total` was null, and `endpoint` SHALL let plugins key per-endpoint pricing such as `models[endpoint][model]`

#### Scenario: TokenUsageRecord shape

- **WHEN** the payload's `usage` is non-null
- **THEN** it SHALL be a `TokenUsageRecord` as defined by the `token-usage-tracking` capability, with required base fields `chapter`, `promptTokens`, `completionTokens`, `totalTokens`, `model`, and `timestamp`, plus any optional fields that capability defines

#### Scenario: Only the four dispatch sites construct the payload

- **WHEN** the four branches dispatch `post-response`
- **THEN** all four sites in `chat-shared.ts` SHALL build a `PostResponsePayload` containing `usage`, they SHALL be the only sites that construct this payload, and no plugin-side code SHALL be expected to synthesise it

#### Scenario: Post-response payload includes usage for write-new-chapter

- **GIVEN** a normal chat completion with `writeMode = "write-new-chapter"` and upstream `usage: { prompt_tokens: 80, completion_tokens: 40, total_tokens: 120 }`
- **WHEN** `executeChat()` dispatches `post-response`
- **THEN** the dispatched context SHALL be a `PostResponsePayload` whose `usage` field is a `TokenUsageRecord` with `promptTokens=80`, `completionTokens=40`, `totalTokens=120`, the effective merged `model`, the target chapter number, and an ISO 8601 UTC `timestamp`

#### Scenario: Post-response payload includes usage for append-to-existing-chapter

- **GIVEN** a plugin-action run with `writeMode = "append-to-existing-chapter"`, `append: true`, `appendTag: "UpdateVariable"`, and upstream `usage` fully populated
- **WHEN** `executeChat()` dispatches `post-response`
- **THEN** the dispatched context SHALL be a `PostResponsePayload` with `source: "plugin-action"`, `pluginName` set, `appendedTag: "UpdateVariable"`, `content` equal to the full chapter file content AFTER the append, and `usage` set to the corresponding `TokenUsageRecord` (the same record appended to `_usage.json` for this completion)

#### Scenario: Post-response payload reports appendedTag null for a tagless append

- **GIVEN** a plugin-action run with `writeMode = "append-to-existing-chapter"`, `append: true`, and NO `appendTag` (tagless append)
- **WHEN** `executeChat()` dispatches `post-response`
- **THEN** the dispatched context SHALL be a `PostResponsePayload` with `source: "plugin-action"`, `pluginName` set, `appendedTag: null`, and `content` equal to the full chapter file content AFTER the verbatim (unwrapped) append

#### Scenario: Post-response payload includes usage for continue-last-chapter

- **GIVEN** a continue-completion with `writeMode = "continue-last-chapter"` and upstream `usage` fully populated
- **WHEN** `executeChat()` dispatches `post-response`
- **THEN** the dispatched context SHALL be a `PostResponsePayload` with `source: "continue"` and its `usage` field SHALL be the corresponding `TokenUsageRecord`, identical to the record appended to `_usage.json`

#### Scenario: Post-response payload includes usage for replace-last-chapter

- **GIVEN** a replace-completion with `writeMode = "replace-last-chapter"` and upstream `usage` fully populated
- **WHEN** `executeChat()` dispatches `post-response`
- **THEN** the dispatched context's `usage` field SHALL be the corresponding `TokenUsageRecord`, identical to the record appended to `_usage.json`

#### Scenario: Usage is null when upstream omits token counts

- **GIVEN** any successful generation in any of the four `writeMode` branches where the upstream LLM never emits a `usage` object (or emits a partial triple)
- **WHEN** `executeChat()` dispatches `post-response`
- **THEN** the dispatched context's `usage` field SHALL be explicitly `null` (not `undefined` and not missing), so subscribers can distinguish "available" from "unavailable"

#### Scenario: Post-response payload carries the upstream endpoint URL

- **GIVEN** any successful generation in any of the four `writeMode` branches
- **WHEN** `executeChat()` dispatches `post-response`
- **THEN** the dispatched context's `endpoint` field SHALL be a non-empty string equal to the upstream LLM API URL that the engine used to perform the `fetch()` for this request (the `<LLM_API_BASE_URL>/responses` or `<LLM_API_BASE_URL>/chat/completions` URL that served the consumed stream, per the `llm-api-transport` capability), so a subscriber can look up per-endpoint pricing via `models[context.endpoint][record.model]` without re-deriving the URL from environment state

### Requirement: Post-response payload is fully frozen at dispatch

The assembled `PostResponsePayload` SHALL be deep-frozen via `deepFreeze(payload)` before `hookDispatcher.dispatch("post-response", payload)`, generalising the `pre-llm-fetch` freeze from `hook-observability`. Top-level reassignment and nested mutation SHALL throw `TypeError` under strict mode. The dispatcher SHALL NOT mutate the payload, injecting the per-handler logger through a `Proxy` view, and a `null` `usage` SHALL pass through untouched while the payload stays frozen.

#### Scenario: Reassigning the usage slot throws

- **GIVEN** a dispatched `post-response` payload whose `usage` is a non-null `TokenUsageRecord` (or `null`)
- **WHEN** a handler executes `context.usage = null` (or `context.usage = { ...someOtherRecord }`)
- **THEN** `Object.isFrozen(payload) === true` and the assignment SHALL throw `TypeError` under strict mode, because the payload is frozen and Deno ESM modules are strict by default

#### Scenario: Reassigning any other top-level slot throws

- **GIVEN** a dispatched `post-response` payload
- **WHEN** a handler executes `context.content = "..."`, `context.endpoint = "..."`, `context.chapterPath = "..."`, or reassigns any other declared field
- **THEN** the assignment SHALL throw `TypeError` under strict mode, because the payload is frozen

#### Scenario: Mutating usage record fields throws

- **WHEN** a `post-response` handler executes `context.usage.totalTokens = 0` (or any other field reassignment) on a payload whose `usage` is a non-null `TokenUsageRecord`
- **THEN** the assignment SHALL throw `TypeError` under strict mode, because the payload (and its `usage` value) is deep-frozen

#### Scenario: Adding keys to the usage record throws

- **WHEN** a `post-response` handler executes `(context.usage as Record<string, unknown>).cost = 0.0042`
- **THEN** the assignment SHALL throw `TypeError` because `usage` is deep-frozen

#### Scenario: Payload is observable but not mutable across parallel handlers

- **GIVEN** two `post-response` handlers registered in the parallel bucket
- **WHEN** the dispatcher invokes them concurrently and one of them attempts any mutation on the payload (`context.usage`, `context.content`, nested fields, etc.)
- **THEN** `Object.isFrozen(payload)` SHALL be `true`, the mutating handler SHALL throw `TypeError`, and the peer handler SHALL observe the original payload byte-for-byte
- **AND** the dispatcher SHALL NOT mutate the payload itself, injecting the per-handler logger through a `Proxy` rather than writing `context.logger = ...`

#### Scenario: Null usage still produces a frozen payload

- **WHEN** `usage` is `null` (upstream omitted token counts) at dispatch time
- **THEN** the dispatched `context.usage` SHALL be exactly `null` with no `structuredClone`/`deepFreeze` applied to the value itself (both are no-ops on `null`), AND the surrounding payload SHALL satisfy `Object.isFrozen(context) === true`, so a handler assigning `context.usage = someRecord` SHALL throw `TypeError` under strict mode

#### Scenario: Dispatcher does not mutate the frozen payload to inject logger

- **GIVEN** a frozen `PostResponsePayload` passed to `HookDispatcher.dispatch("post-response", payload)`
- **WHEN** a serial handler is invoked
- **THEN** the dispatcher SHALL invoke the handler with a `Proxy` view that returns the per-handler logger from `ctx.logger`, without writing `logger` (or any other property) onto the underlying frozen payload, and the dispatch SHALL NOT throw `TypeError` despite the payload being frozen

### Requirement: `post-response` payload exposes upstream-billed cost when available

When the `post-response` hook fires with a non-null `usage` and the upstream reported a usable cost on the final SSE chunk, `usage.upstreamCostUsd` SHALL equal that USD amount (a finite number `>= 0`); otherwise it SHALL be absent or `null`. The engine SHALL NEVER fabricate it from a client-side price table; plugins needing an estimate when absent MUST compute it from token counts.

#### Scenario: OpenRouter-style upstream populates the field

- **GIVEN** the upstream emits `usage.cost = 0.0123` on the final SSE chunk
- **WHEN** the `post-response` hook is dispatched
- **THEN** the deep-frozen payload SHALL satisfy `ctx.usage.upstreamCostUsd === 0.0123`

#### Scenario: Upstream omits the cost

- **GIVEN** the upstream emits a `usage` object without a `cost` key (e.g. OpenAI's native API)
- **WHEN** the `post-response` hook is dispatched with a non-null `usage`
- **THEN** the payload's `usage` SHALL NOT have an `upstreamCostUsd` property (or it SHALL be `null`), and the field SHALL NOT be synthesised by the engine
