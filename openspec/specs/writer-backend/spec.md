# Writer Backend

## Purpose

Bun application using Hono framework with TypeScript that serves the reader frontend, exposes REST API endpoints for story management, and proxies chat requests to an LLM API with a faithful prompt construction pipeline.

## Requirements

### Requirement: Server initialization

The writer backend SHALL be a Bun application using the Hono framework with TypeScript ESM modules. Route handlers SHALL live in separate module files under `writer/routes/`, middleware in `writer/lib/middleware.ts`, configuration in `writer/lib/config.ts`, and error responses SHALL be built with the shared `problemJson()` helper from `writer/lib/errors.ts`. 

#### Scenario: Server starts and serves static frontend
- **WHEN** the server process is started via `bun run start`
- **THEN** the server SHALL listen on plain HTTP and serve the built frontend from the `reader-dist/` directory at the root path `/`

#### Scenario: API routes are mounted
- **WHEN** the server starts
- **THEN** all `/api/` routes SHALL be available as Hono route handlers, each imported from its respective route module, including the lore CRUD routes

#### Scenario: Modular route structure
- **WHEN** a developer inspects the `writer/routes/` directory
- **THEN** each file SHALL contain the route handlers of a single API domain or helpers of such a file

#### Scenario: TypeScript type checking passes
- **WHEN** a developer runs `bun run typecheck`
- **THEN** all TypeScript files under `writer/` SHALL pass type checking without errors

#### Scenario: No TLS code paths remain

- **WHEN** a developer greps the `writer/` source tree for `cert`, `key`, `tls`, `https`, `HTTP_ONLY`, `CERT_FILE`, or `KEY_FILE`
- **THEN** there SHALL be no occurrences other than (a) comments or documentation strings, (b) the `Cache-Control: no-store` header, (c) unrelated identifiers like `apiKey`, `tlsCertKey`-style ConfigMap keys, or (d) the `LLM_*` configuration knobs — i.e. the server SHALL contain no code path that enables TLS on the server, reads cert/key files, generates self-signed certificates, or branches on `HTTP_ONLY`

### Requirement: Type-safe dependency injection

The dependency bag passed to `createApp()` and route registrars SHALL conform to the `AppDeps` interface defined in `writer/types.ts`. Route registrar functions SHALL receive typed dependency parameters rather than untyped objects.

#### Scenario: createApp receives typed dependencies
- **WHEN** `createApp()` is called with a dependency object
- **THEN** the parameter SHALL be typed as `AppDeps` and the TypeScript compiler SHALL reject any call that does not satisfy the interface

#### Scenario: Route registrar receives typed deps
- **WHEN** a route registrar function (e.g., `registerChatRoutes`) receives the deps parameter
- **THEN** the parameter SHALL be typed as the appropriate subset interface of `AppDeps`, and accessing properties not defined in the interface SHALL produce a compile-time error

### Requirement: Story directory listing

The server SHALL expose `GET /api/stories` to list series directories under `playground/` and `GET /api/stories/:series` to list story directories under `playground/:series/`. Listings SHALL exclude hidden entries (those starting with `.`), non-directory entries, and system-reserved directories: underscore-prefixed names plus the exact literals `lost+found`, `$RECYCLE.BIN`, `System Volume Information`, `.Spotlight-V100`, `.Trashes`, and `.fseventsd`.

#### Scenario: List all story series
- **WHEN** a client sends `GET /api/stories`
- **THEN** the server SHALL return a JSON array of directory names found directly under `playground/`, excluding hidden directories, underscore-prefixed directories (e.g., `_lore/`, `_prompts/`), and reserved platform directories (e.g., `lost+found/`, `$RECYCLE.BIN/`, `System Volume Information/`)
- **AND** directory listings SHALL exclude hidden `files/directories` (those starting with `.`), non-directory entries, and system-reserved directories

#### Scenario: List stories within a series
- **WHEN** a client sends `GET /api/stories/:series` with a valid series name
- **THEN** the server SHALL return a JSON array of directory names found under `playground/:series/`, excluding hidden directories, underscore-prefixed directories (e.g., `_lore/`), and reserved platform directories (e.g., `lost+found/`, `$RECYCLE.BIN/`, `System Volume Information/`)

#### Scenario: Series not found
- **WHEN** a client sends `GET /api/stories/:series` with a non-existent series name
- **THEN** the server SHALL return HTTP 404

### Requirement: Reserved directory name validation
The server SHALL reject series and story identifiers that are system-reserved in all endpoints that accept series or story parameters. System-reserved identifiers SHALL include names starting with `_` (underscore) and the exact, case-sensitive literals `lost+found`, `$RECYCLE.BIN`, `System Volume Information`, `.Spotlight-V100`, `.Trashes`, and `.fseventsd` after standard URL decoding of the path segment.

#### Scenario: Reject underscore-prefixed series name
- **WHEN** a client sends a request with series parameter set to `_lore` or any other underscore-prefixed name
- **THEN** the server SHALL return HTTP 400 with RFC 9457 Problem Details indicating the name is reserved

#### Scenario: Reject underscore-prefixed story name
- **WHEN** a client sends a request with story parameter set to `_lore` or any other underscore-prefixed name in any endpoint
- **THEN** the server SHALL return HTTP 400 with RFC 9457 Problem Details indicating the name is reserved

#### Scenario: Reject literal lost+found series name
- **WHEN** a client sends a request with series parameter set to `lost+found` in any endpoint
- **THEN** the server SHALL return HTTP 400 with RFC 9457 Problem Details indicating the name is reserved

#### Scenario: Reject literal lost+found story name
- **WHEN** a client sends a request with story parameter set to `lost+found` in any endpoint
- **THEN** the server SHALL return HTTP 400 with RFC 9457 Problem Details indicating the name is reserved

#### Scenario: Reject URL-encoded lost+found series name
- **WHEN** a client sends a request where the series path segment is `lost%2Bfound`
- **THEN** the server SHALL treat the decoded value as `lost+found` and return HTTP 400 with RFC 9457 Problem Details indicating the name is reserved

#### Scenario: Reject literal Windows system series name
- **WHEN** a client sends a request with series parameter set to `$RECYCLE.BIN` or `System Volume Information` in any endpoint
- **THEN** the server SHALL return HTTP 400 with RFC 9457 Problem Details indicating the name is reserved

#### Scenario: Reject literal macOS system story name
- **WHEN** a client sends a request with story parameter set to `.Spotlight-V100`, `.Trashes`, or `.fseventsd` in any endpoint
- **THEN** the server SHALL return HTTP 400 with RFC 9457 Problem Details indicating the name is reserved

### Requirement: Chapter file management

The server SHALL expose endpoints to list, read, and create numbered `.md` chapter files within a story directory. Chapter files follow the naming pattern `NNN.md` (e.g., `001.md`, `002.md`). The server SHALL expose `POST /api/stories/:series/:name/init` to create an empty `001.md` file if it does not already exist.

#### Scenario: List chapters
- **WHEN** a client sends `GET /api/stories/:series/:name/chapters`
- **THEN** the server SHALL return a JSON array of chapter numbers found as `NNN.md` files in the story directory, sorted numerically

#### Scenario: Read a specific chapter
- **WHEN** a client sends `GET /api/stories/:series/:name/chapters/:number` with a valid chapter number
- **THEN** the server SHALL return the content of the corresponding `.md` file as plain text or JSON

#### Scenario: Chapter not found
- **WHEN** a client sends `GET /api/stories/:series/:name/chapters/:number` with a non-existent chapter number
- **THEN** the server SHALL return HTTP 404

#### Scenario: Initialize a new story
- **WHEN** a client sends `POST /api/stories/:series/:name/init` and `001.md` does not exist
- **THEN** the server SHALL create an empty `001.md` file in the story directory and return HTTP 201

#### Scenario: Initialize an already-initialized story
- **WHEN** a client sends `POST /api/stories/:series/:name/init` and `001.md` already exists
- **THEN** the server SHALL return HTTP 200 without modifying the existing file

### Requirement: Prompt construction pipeline

The server SHALL construct the LLM messages array with a template-driven `renderSystemPrompt()` pipeline receiving `previous_context` (stripped chapter contents), `user_input` (the raw user message), `isFirstRound`, and `plugin_fragments` (see "Prompt fragments and chapter tag stripping"). It SHALL spread the result of `pluginManager.getDynamicVariables()` and the lore variables produced by `writer/lib/lore.ts` into the Vento template context.

#### Scenario: First round prompt construction
- **WHEN** a chat request is made and no chapters with content exist yet
- **THEN** the server SHALL dispatch the `prompt-assembly` hook, pass `previous_context` as an empty array, `user_input` as the raw user message, `isFirstRound` as `true`, and `plugin_fragments` as the collected array to the template
- **AND** the upstream `messages` array sent to the LLM API SHALL be exactly the `ChatMessage[]` returned by the template (no automatically-appended user message)
- **AND** the prior behaviour of auto-appending `{role: "user", content: <request.message>}` is REMOVED, so the template remains the single source of truth for the message sequence

#### Scenario: Subsequent round prompt construction
- **WHEN** a chat request is made and chapters with content already exist
- **THEN** the server SHALL dispatch the `prompt-assembly` hook, whose handlers may change the array `previousContext`, pass `previous_context` as an array of stripped chapter contents in numerical order, `user_input` as the raw user message, `isFirstRound` as `false`, and `plugin_fragments` as the collected array to the template
- **AND** the upstream `messages` array SHALL be exactly the `ChatMessage[]` returned by the template

#### Scenario: Prompt pipeline returns messages instead of a prompt string
- **WHEN** `renderSystemPrompt()` resolves
- **THEN** it SHALL return the `messages: ChatMessage[]` with `error: null`, or empty `messages` with a `VentoError`, `BuildPromptResult` SHALL carry `messages: ChatMessage[]` instead of `prompt: string`, and `ChatMessage` SHALL be `{ role: "system" | "user" | "assistant"; content: string }` exported from `writer/types.ts`
- **AND** the return type SHALL be declared as the discriminated union `RenderResult`; see the `vento-prompt-template` spec for template variable definitions

### Requirement: Vento message-tag rendering and buffer isolation

`createTemplateEngine()` SHALL install the message-tag Vento plugin registering the `{{ message }}` / `{{ /message }}` pair on the shared `Environment` once. Each `renderSystemPrompt()` call SHALL generate a fresh UUID nonce plus an empty message buffer, inject both as `__messageState: { nonce, messages }` into the render context of `runString`, and assemble the final `ChatMessage[]` with `splitRenderedMessages()`.

#### Scenario: Vento template rendering
- **WHEN** the system prompt is constructed
- **THEN** the server SHALL use the ventojs engine to render `system.md` with the core variables, the prompt fragments and dynamic variables of the plugins, and the variables of the lore retrieval engine as the template data, with the message-tag Vento plugin installed on the environment
- **AND** the installed tag pair is the one defined by the `vento-message-tag` capability

#### Scenario: after_user_message.md elimination
- **WHEN** the messages array is constructed
- **THEN** the server SHALL NOT load `after_user_message.md` as a separate file and SHALL NOT append it as a separate system message

#### Scenario: Lore variables available in template
- **WHEN** the lore system is active and lore passages exist for the current story context
- **THEN** the template rendering SHALL include lore variables (`lore_all`, `lore_<tag>`, `lore_tags`) in the Vento template context alongside other variables

#### Scenario: Per-render isolation of message buffer
- **WHEN** two `renderSystemPrompt()` calls run concurrently
- **THEN** each call SHALL receive its own `__messageState` with its own nonce and buffer, and the assembled message arrays SHALL be independent

### Requirement: Prompt construction error contract

`renderSystemPrompt()` SHALL return a discriminated union `{ messages: ChatMessage[], error: VentoError | null }`: with a non-null `error` the messages array SHALL be empty, and with a null `error` it SHALL be non-empty. A rendered template that emits no `user`-role message SHALL produce an error of type `multi-message:no-user-message`, and the chat handler SHALL answer with a 422 RFC 9457 Problem Details error without calling the upstream LLM API.

#### Scenario: Template missing user-role message
- **WHEN** the rendered template emits no `user`-role message
- **THEN** `renderSystemPrompt()` SHALL return `{ messages: [], error: <vento-error with type 'multi-message:no-user-message'> }` and the chat handler SHALL respond with a 422 RFC 9457 Problem Details error without calling the upstream LLM API

### Requirement: Lore API route registration

The server SHALL register lore CRUD routes as a core route module at `writer/routes/lore.ts`, mounted under the `/api/lore/` path prefix. These routes SHALL be subject to the same authentication middleware as other API routes and SHALL be registered during server initialization alongside other core routes.

#### Scenario: Lore API routes are registered
- **WHEN** the server starts
- **THEN** the lore route handlers SHALL be mounted under `/api/lore/` path prefix and be accessible via HTTP requests

#### Scenario: Lore API routes require authentication
- **WHEN** a client sends a request to any `/api/lore/` endpoint without valid authentication
- **THEN** the server SHALL return HTTP 401 Unauthorized

### Requirement: LLM API proxy

The server SHALL expose `POST /api/stories/:series/:name/chat` and SHALL build the prompt with the pipeline above and stream it from the endpoint selected by the `llm-api-transport` capability using native `fetch` with `stream: true`. The user message SHALL be written first to the next numbered chapter file wrapped in `<user_message>` tags, content deltas SHALL be appended there in real time, and the completed chapter SHALL be returned in the HTTP response.

#### Scenario: Successful streaming chat completion

- **WHEN** a client sends `POST /api/stories/:series/:name/chat` with a valid message
- **THEN** the server SHALL call the LLM API with `stream: true`, create the next sequential chapter file (e.g., `002.md` if `001.md` exists), write the user message wrapped in `<user_message>` tags at the top of the file, then write each content delta to the file as it arrives from the SSE stream, and return the chapter number and complete content in the response after the stream finishes

#### Scenario: User message persisted before AI content

- **WHEN** the server begins writing a new chapter file during a chat request
- **THEN** the chapter file SHALL contain `<user_message>\n{message}\n</user_message>\n\n` at the beginning, followed by the AI response content

#### Scenario: Reasoning text streamed into `<think>` block

- **GIVEN** a chat request to a model that emits OpenRouter `delta.reasoning` deltas before its content deltas
- **WHEN** the SSE stream completes
- **THEN** the chapter file on disk SHALL contain `<user_message>\n{message}\n</user_message>\n\n<think>\n{reasoning text}\n</think>\n\n{model content}` in that exact byte order, AND the HTTP response body's `content` field SHALL contain `<user_message>\n{message}\n</user_message>\n\n{model content}` (i.e. the response envelope SHALL include the `<user_message>` block and model content but EXCLUDE the `<think>` block, while the chapter file on disk preserves all three)

#### Scenario: Chapter file updated incrementally during streaming

- **WHEN** the LLM SSE stream is in progress
- **THEN** the chapter file on disk SHALL contain the user message block followed by all content deltas received so far, allowing the frontend's 1-second polling to display partial content in real time

#### Scenario: Stream error mid-generation

- **WHEN** the SSE stream errors after some content has been written to the chapter file
- **THEN** the server SHALL keep the partial chapter file on disk (including the user message block) and return an HTTP error response with error details

#### Scenario: LLM API error

- **WHEN** the LLM API returns an error status
- **THEN** the server SHALL return an appropriate HTTP error status with the error details and SHALL NOT create a new chapter file

#### Scenario: Upstream endpoint selection and base URL default
- **WHEN** a chat request is dispatched upstream
- **THEN** it SHALL be sent to `<LLM_API_BASE_URL>/responses` by default, with fallback to `<LLM_API_BASE_URL>/chat/completions`, where the `LLM_API_BASE_URL` environment variable defaults to `https://openrouter.ai/api/v1`
- **AND** the upstream base therefore defaults to `openrouter.ai/api/v1`, and the request body SHALL carry `stream: true`

#### Scenario: Effective configuration merge and env default table
- **WHEN** the per-request configuration is resolved
- **THEN** it SHALL merge `llmDefaults` with the target story's `storyOverrides` using `Object.assign({}, llmDefaults, storyOverrides)`, i.e. the default `Object.assign(...)` semantics
- **AND** `LLM_MAX_COMPLETION_TOKENS` SHALL be documented with `(**default` `null`** — meaning "no application-level limit; let the provider decide"), making the resulting `llmDefaults.maxCompletionTokens` field of type `number | null`

#### Scenario: Completion-token and reasoning env parsing rules
- **WHEN** `LLM_MAX_COMPLETION_TOKENS` is set to a non-empty value
- **THEN** the trimmed string SHALL be required to fully match `^[1-9]\d*$` and `Number(...)` of the matched string SHALL satisfy `Number.isSafeInteger(parsed) && parsed > 0`
- **AND** `LLM_REASONING_ENABLED` and `LLM_REASONING_OMIT` SHALL treat `"false" | "0" | "no" | "off"` (case-insensitive, trimmed) as `false`
- **AND** `LLM_REASONING_EFFORT` SHALL be validated against the exact set `{"none", "minimal", "low", "medium", "high", "xhigh", "max"}` (case-sensitive)

#### Scenario: SSE content and reasoning extraction
- **WHEN** the SSE response is parsed
- **THEN** each JSON payload's `choices[0].delta.content` (that is, `delta.content`) SHALL be appended to the chapter file immediately, and the `data: [DONE]` sentinel (`DONE`) SHALL signal end of stream
- **AND** reasoning text SHALL be read from `choices[0].delta.reasoning` (preferred), `choices[0].delta.reasoning_content` (second), and `choices[0].delta.reasoning_details[].text` (fallback), per the `reasoning-think-block` capability
- **AND** reasoning SHALL NOT be appended to the `aiContent` accumulator returned in the response body's `content` field and SHALL NOT be passed through the `response-stream` hook
- **AND** the request body SHALL populate `reasoning: { enabled: true, effort: <reasoningEffort> }` when reasoning is enabled and `reasoning: { enabled: false }` (no `effort`) when disabled, with headers documented by the `openrouter-app-attribution` capability

#### Scenario: Abort and mid-stream error surfacing
- **WHEN** the request signal is aborted or the provider signals a mid-stream error
- **THEN** the abort branch SHALL run regardless of whether the abort reason is a `DOMException`, a custom `Error`, a `ChatAbortError`, or undefined, closing the chapter file via the existing `finally` block
- **AND** the WebSocket route SHALL convert a mid-stream error into `{ type: "chat:error", id, detail }`
- **AND** see the `streaming-cancellation` capability for the complete cancellation contract

### Requirement: LLM request authentication

An `Authorization: Bearer <key>` header SHALL be attached to the upstream request only when the `LLM_API_KEY` environment variable is set to a non-empty value. When it is unset or empty the header SHALL be omitted entirely so keyless local or private providers (e.g. Ollama, vLLM, LM Studio) work without a key, and the chat flow SHALL NOT fail with HTTP 500 for the missing key.

#### Scenario: Missing API key

- **WHEN** the `LLM_API_KEY` environment variable is not set
- **THEN** the server SHALL proceed with the chat request without an `Authorization` header, and SHALL NOT return HTTP 500 for the missing key

#### Scenario: Custom LLM API URL

- **WHEN** `LLM_API_BASE_URL` is set to a non-default value (e.g., `http://vllm.internal:8000/v1`)
- **THEN** the server SHALL send every upstream request to that base URL plus the transport path (`/responses` or `/chat/completions`) instead of the OpenRouter default

#### Scenario: llmDefaults values and per-request merge
- **WHEN** the server builds `llmDefaults` from an environment with the `LLM_*` variables unset or unparsable
- **THEN** it SHALL use `LLM_MODEL` default `deepseek/deepseek-v4-pro`, `LLM_TEMPERATURE` default `0.7`, `LLM_FREQUENCY_PENALTY` default `0`, `LLM_PRESENCE_PENALTY` default `1.5`, `LLM_TOP_K` default `20`, `LLM_TOP_P` default `0.8`, `LLM_REPETITION_PENALTY` default `1`, `LLM_MIN_P` default `0`, `LLM_TOP_A` default `1`, `LLM_REASONING_ENABLED` default `true`, `LLM_REASONING_EFFORT` default `"medium"`, and `LLM_MAX_COMPLETION_TOKENS` default `null`
- **AND** merging SHALL happen per request, so an edited `_config.json` takes effect on the next chat without a server restart

### Requirement: LLM configuration resolution

The server SHALL resolve the effective LLM configuration for each chat request by merging an env-derived `llmDefaults` object with the target story's validated `_config.json` overrides, per request. Only the whitelisted keys SHALL be honoured, a value whose type does not match the whitelist SHALL fail the request with an RFC 9457 Problem Details error, and a per-story `maxCompletionTokens: null` SHALL explicitly override a non-null env default.

#### Scenario: Custom env sampling parameters apply as defaults

- **WHEN** `LLM_TEMPERATURE` is set to `0.7` in the environment and the target story has no `_config.json`
- **THEN** the chat completion request body SHALL contain `temperature: 0.7` instead of the default `0.1`

#### Scenario: Invalid env sampling parameter value

- **WHEN** an LLM parameter env var contains a non-numeric value (e.g., `LLM_TEMPERATURE=abc`)
- **THEN** the server SHALL fall back to the documented default value for that parameter when building `llmDefaults`

#### Scenario: Per-story override replaces env default

- **GIVEN** env default `temperature=0.1` and the target story's `_config.json` contains `{ "temperature": 0.9 }`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `temperature: 0.9`

#### Scenario: Per-story partial override preserves other env defaults

- **GIVEN** the target story's `_config.json` contains only `{ "temperature": 0.9 }`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `temperature: 0.9` and SHALL contain every other LLM parameter at its env-derived default value

#### Scenario: Malformed per-story config aborts the request

- **GIVEN** the target story's `_config.json` cannot be parsed as JSON or contains a wrong-type value
- **WHEN** a chat request targets that story
- **THEN** the server SHALL respond with an RFC 9457 Problem Details error and SHALL NOT send a request upstream and SHALL NOT create a new chapter file

#### Scenario: Path traversal prevention

- **WHEN** a client sends a request with path parameters containing `..` or other traversal sequences
- **THEN** the server SHALL reject the request with HTTP 400

### Requirement: Reasoning request configuration

The upstream chat/completions request body SHALL include a `reasoning` object unless `LLM_REASONING_OMIT` is `true`, in which case the key SHALL be absent entirely and the deployment-level switch SHALL NOT be exposed in `_config.json`. With `reasoningEnabled` true the body SHALL carry `{ enabled: true, effort: <reasoningEffort> }`, and with it false `{ enabled: false }` with no `effort` property.

#### Scenario: Reasoning block defaults applied when no overrides are present

- **GIVEN** `LLM_REASONING_ENABLED` and `LLM_REASONING_EFFORT` are unset and the target story has no `_config.json`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `reasoning: { "enabled": true, "effort": "medium" }`

#### Scenario: Reasoning disabled emits explicit enabled:false

- **GIVEN** `LLM_REASONING_ENABLED=false` is set in the environment and the target story has no `_config.json`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `reasoning: { "enabled": false }` with no `effort` property

#### Scenario: Per-story reasoning override replaces env default

- **GIVEN** env default `reasoningEffort = "medium"` and the target story's `_config.json` contains `{ "reasoningEffort": "low" }`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `reasoning: { "enabled": true, "effort": "low" }`

#### Scenario: Boolean env parsing for LLM_REASONING_ENABLED

- **WHEN** `LLM_REASONING_ENABLED` is set to one of `"false"`, `"0"`, `"no"`, `"off"` (any case, with surrounding whitespace)
- **THEN** the env-derived `reasoningEnabled` default SHALL be `false`; for `"true"`, `"1"`, `"yes"`, `"on"` (any case) the default SHALL be `true`; for the empty string or when the variable is unset, the default SHALL be `true`

#### Scenario: Unrecognized boolean env value falls back with warning

- **WHEN** `LLM_REASONING_ENABLED` is set to an unrecognized non-empty value such as `"falsey"` or `"truth"`
- **THEN** the env-derived `reasoningEnabled` default SHALL fall back to `true`, AND the server SHALL emit a warning log on startup naming the variable and the unrecognized value

#### Scenario: Invalid LLM_REASONING_EFFORT falls back to default

- **WHEN** `LLM_REASONING_EFFORT` is set to a value outside `{ "none", "minimal", "low", "medium", "high", "xhigh", "max" }`
- **THEN** the env-derived `reasoningEffort` default SHALL fall back to `"medium"` and a warning SHALL be emitted to the operational log

#### Scenario: LLM_REASONING_OMIT suppresses the reasoning block

- **GIVEN** `LLM_REASONING_OMIT=true` is set in the environment
- **WHEN** any chat request is sent upstream
- **THEN** the upstream chat completion request body SHALL NOT contain a `reasoning` key at all, regardless of the merged `reasoningEnabled` / `reasoningEffort` values

#### Scenario: Per-story reasoningEnabled override flips env default off

- **GIVEN** env default `reasoningEnabled = true` (from `LLM_REASONING_ENABLED` unset or `true`) and the target story's `_config.json` contains `{ "reasoningEnabled": false }`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `reasoning: { "enabled": false }` (no `effort`)

#### Scenario: Per-story reasoningEnabled override flips env default on

- **GIVEN** env default `reasoningEnabled = false` (from `LLM_REASONING_ENABLED=false`) and the target story's `_config.json` contains `{ "reasoningEnabled": true }`
- **WHEN** a chat request targets that story (with `reasoningEffort` falling through to env default `"medium"`)
- **THEN** the upstream chat completion request body SHALL contain `reasoning: { "enabled": true, "effort": "medium" }`

#### Scenario: Null reasoning fields fall through to env defaults

- **GIVEN** env defaults `reasoningEnabled = true` and `reasoningEffort = "medium"`, and the target story's `_config.json` contains `{ "reasoningEnabled": null, "reasoningEffort": null }`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `reasoning: { "enabled": true, "effort": "medium" }` (both nulls are dropped during validation, falling through to the defaults)

#### Scenario: camelCase fields map to OpenAI snake_case
- **WHEN** the merged configuration is serialized into the upstream request body
- **THEN** `frequencyPenalty` SHALL become `frequency_penalty`, `presencePenalty` → `presence_penalty`, `topK` → `top_k`, `topP` → `top_p`, `repetitionPenalty` → `repetition_penalty`, `minP` → `min_p`, `topA` → `top_a`, and `maxCompletionTokens` → `max_completion_tokens`

### Requirement: Request body mapping and request logging

The merged configuration SHALL populate the upstream request body, and `max_completion_tokens` SHALL appear only when the merged `maxCompletionTokens` is a positive safe integer, being omitted entirely when it is `null` so the provider applies its own default. The operational debug log and LLM interaction log SHALL record the resolved `reasoningEnabled`, `reasoningEffort`, and `maxCompletionTokens` together with an optional `reasoningLength` character count of streamed reasoning.

#### Scenario: Default model is deepseek-v4-pro when LLM_MODEL is unset

- **GIVEN** `LLM_MODEL` is unset in the environment and the target story has no `_config.json` (or its `_config.json` does not override `model`)
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `model: "deepseek/deepseek-v4-pro"`

#### Scenario: Default max_completion_tokens is omitted when LLM_MAX_COMPLETION_TOKENS is unset

- **GIVEN** `LLM_MAX_COMPLETION_TOKENS` is unset in the environment and the target story has no `_config.json` (or its `_config.json` does not override `maxCompletionTokens`)
- **WHEN** a chat request targets that story
- **THEN** the merged `maxCompletionTokens` SHALL be `null` AND the upstream chat completion request body SHALL NOT contain a `max_completion_tokens` key at all

#### Scenario: Custom env LLM_MAX_COMPLETION_TOKENS applies as default

- **GIVEN** `LLM_MAX_COMPLETION_TOKENS=8192` is set in the environment and the target story has no `_config.json`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `max_completion_tokens: 8192`

#### Scenario: Per-story maxCompletionTokens override replaces env default

- **GIVEN** env default `maxCompletionTokens=null` (or any value) and the target story's `_config.json` contains `{ "maxCompletionTokens": 16384 }`
- **WHEN** a chat request targets that story
- **THEN** the upstream chat completion request body SHALL contain `max_completion_tokens: 16384`

#### Scenario: Per-story maxCompletionTokens=null overrides a non-null env default

- **GIVEN** env default `LLM_MAX_COMPLETION_TOKENS=8192` (so `llmDefaults.maxCompletionTokens` is `8192`) and the target story's `_config.json` contains `{ "maxCompletionTokens": null }`
- **WHEN** a chat request targets that story
- **THEN** the merged `maxCompletionTokens` SHALL be `null` (the explicit per-story `null` overrides the env default rather than falling through) AND the upstream chat completion request body SHALL NOT contain a `max_completion_tokens` key

#### Scenario: Invalid LLM_MAX_COMPLETION_TOKENS falls back to null with warning

- **WHEN** `LLM_MAX_COMPLETION_TOKENS` is set to a value that fails the positive-safe-integer regex/predicate, including `"abc"`, `"4096abc"`, `"1e3"`, `"0"`, `"-100"`, `"3.14"`, `"01024"` (leading zero), or any decimal string whose numeric value is `≥ 2^53`
- **THEN** the env-derived `maxCompletionTokens` default SHALL fall back to `null`, AND the server SHALL emit a warning log on startup naming the variable and the unrecognized value

#### Scenario: Empty or whitespace-only LLM_MAX_COMPLETION_TOKENS resolves to null silently

- **WHEN** `LLM_MAX_COMPLETION_TOKENS` is unset, empty, or contains only whitespace
- **THEN** the env-derived `maxCompletionTokens` default SHALL be `null` AND no warning log SHALL be emitted

#### Scenario: max_completion_tokens omitted when merged value is null

- **GIVEN** any combination of env vars and `_config.json` overrides that result in a merged `maxCompletionTokens` of `null`
- **WHEN** any chat request is dispatched upstream
- **THEN** the upstream request body SHALL NOT contain a `max_completion_tokens` key at all

#### Scenario: max_completion_tokens present when merged value is a positive integer

- **GIVEN** any combination of env vars and `_config.json` overrides that result in a merged `maxCompletionTokens` of a positive safe integer N
- **WHEN** any chat request is dispatched upstream
- **THEN** the upstream request body SHALL contain `max_completion_tokens: N` exactly once

#### Scenario: Operational and interaction logs include maxCompletionTokens

- **WHEN** the server dispatches a chat request
- **THEN** both the operational debug log entry (`LLM request payload`) and the LLM interaction log entry (`LLM request`, with the value nested under `parameters`) SHALL include the resolved `maxCompletionTokens` value alongside the existing sampler parameters
- **AND** that value SHALL be either a positive safe integer or the JSON literal `null`, matching the merged `LlmConfig` field type

### Requirement: Upstream error diagnostics and app attribution

A non-2xx upstream status SHALL be reported with the upstream response body (truncated when very large) in both the operational log entry and the `detail` field of the RFC 9457 Problem Details response, so a strict provider rejecting the `reasoning` field is diagnosable end to end. Every chat request SHALL also carry the hard-coded OpenRouter app-attribution headers from a single module-level frozen constant in `writer/lib/chat-llm-fetch.ts`, which SHALL NOT be configurable at runtime.

#### Scenario: Upstream provider rejection surfaces the response body

- **GIVEN** a custom `LLM_API_BASE_URL` whose backend rejects the `reasoning` field with HTTP 400 and a JSON body `{"error":"unknown field: reasoning"}`
- **WHEN** a chat request is dispatched
- **THEN** the server SHALL respond to the client with an RFC 9457 Problem Details body whose `detail` field includes (a truncated form of) the upstream response body, AND SHALL log the same upstream body at error level

#### Scenario: Attribution headers attached on every chat request

- **WHEN** the server dispatches any chat completion request to the upstream LLM
- **THEN** the upstream `fetch` call SHALL carry exactly `HTTP-Referer: https://github.com/jim60105/HeartReverie`, `X-OpenRouter-Title: HeartReverie`, and `X-OpenRouter-Categories: roleplay,creative-writing` in addition to `Content-Type` and (when `LLM_API_KEY` is set) the `Authorization` header

#### Scenario: Attribution headers identical regardless of LLM_API_URL

- **GIVEN** `LLM_API_BASE_URL` is set to a non-OpenRouter endpoint
- **WHEN** a chat request is dispatched
- **THEN** the upstream `fetch` call SHALL still carry the three hard-coded attribution headers with the documented values

### Requirement: Request cancellation via AbortSignal

The upstream `fetch` call SHALL accept an optional `signal: AbortSignal` forwarded directly to `fetch()`. Aborts SHALL be discriminated by inspecting `signal?.aborted === true` rather than the thrown error's class or `name`, so the abort branch (close chapter file, log, throw `ChatAbortError`) runs for any reason value. The HTTP route SHALL pass `c.req.raw.signal` and the WebSocket route a per-request `AbortController.signal`.

#### Scenario: Abort during initial fetch resolution returns 499 (HTTP)

- **GIVEN** an HTTP `POST /api/stories/:series/:name/chat` request whose underlying TCP connection is closed by the client before the upstream `fetch()` resolves
- **WHEN** the request signal (`c.req.raw.signal`) is aborted by the runtime
- **THEN** `executeChat()` SHALL throw `ChatAbortError`, the route handler SHALL respond with HTTP 499 (Client Closed Request) and an RFC 9457 Problem Details body, SHALL NOT respond with HTTP 502, and SHALL NOT have created any chapter file on disk (chapter file is opened only after upstream fetch validates)

#### Scenario: Abort during streaming preserves partial chapter

- **GIVEN** a request to `POST /api/stories/:series/:name/chat` that has streamed N content deltas to the chapter file
- **WHEN** the request signal is aborted while `await reader.read()` is pending in the SSE loop
- **THEN** `executeChat()` SHALL throw `ChatAbortError`, the chapter file SHALL retain the leading user-message block plus exactly the N deltas already written, and the LLM interaction log SHALL include one entry with `aborted: true`

### Requirement: Mid-stream provider error detection

The SSE parser SHALL detect mid-stream provider errors by inspecting `parsed.error` (any non-null object) and `parsed.choices?.[0]?.finish_reason === "error"` on each `data:` payload. On either signal it SHALL log one LLM-interaction-log entry with `errorCode: "stream-error"`, close the chapter file preserving partial content, and throw `ChatError("llm-stream", <provider message>, 502)`. Such errors SHALL NOT be silently swallowed.

#### Scenario: Mid-stream error chunk surfaces as RFC 9457 502

- **GIVEN** the upstream provider streams two normal `data:` chunks followed by an error chunk `{"id":"…","error":{"message":"Provider connection lost","code":502},"choices":[{"finish_reason":"error","delta":{}}]}`
- **WHEN** `executeChat()` parses the error chunk
- **THEN** the route handler SHALL respond with HTTP 502 and an RFC 9457 Problem Details body whose `detail` field is `"Provider connection lost"`, the chapter file SHALL retain the user-message block plus the two streamed deltas, and the LLM interaction log SHALL include one entry with `errorCode: "stream-error"`

### Requirement: Delete last chapter

The server SHALL expose `DELETE /api/stories/:series/:name/chapters/last` that deletes the highest-numbered `.md` chapter file in the story directory. The endpoint SHALL use the same path validation as other story endpoints. After deletion, the server SHALL return HTTP 200 with a JSON body containing the deleted chapter number. If no chapter files exist, the server SHALL return HTTP 404.

#### Scenario: Delete the last chapter file
- **WHEN** a client sends `DELETE /api/stories/:series/:name/chapters/last` and the story directory contains `001.md`, `002.md`, and `003.md`
- **THEN** the server SHALL delete `003.md` and return HTTP 200 with `{ "deleted": 3 }`

#### Scenario: Delete when only one chapter exists
- **WHEN** a client sends `DELETE /api/stories/:series/:name/chapters/last` and the story directory contains only `001.md`
- **THEN** the server SHALL delete `001.md` and return HTTP 200 with `{ "deleted": 1 }`

#### Scenario: Delete when no chapters exist
- **WHEN** a client sends `DELETE /api/stories/:series/:name/chapters/last` and the story directory contains no `.md` chapter files
- **THEN** the server SHALL return HTTP 404

#### Scenario: Path traversal prevention on delete
- **WHEN** a client sends a DELETE request with path parameters containing `..` or other traversal sequences
- **THEN** the server SHALL reject the request with HTTP 400

### Requirement: Passphrase verification middleware

The writer backend SHALL mount a `verifyPassphrase` middleware on `/api/*`. Only `GET` and `HEAD` requests for `/api/themes` and `/api/themes/:id`, and `/api/ws`, SHALL answer without it; every other request below `/api/` SHALL pass it. It checks the `X-Passphrase` header against `process.env.PASSPHRASE` using `crypto.timingSafeEqual`. If `PASSPHRASE` is not set or empty, it SHALL return HTTP 503, and for a missing or incorrect header HTTP 401, both with an RFC 9457 Problem Details body.

#### Scenario: Middleware mounted before all API routes
- **WHEN** the server starts
- **THEN** the `verifyPassphrase` middleware SHALL be mounted for `/api/*` before every API route handler except those of the two theme routes and of the WebSocket
- **AND** these routes SHALL answer without it, the two theme routes also to a `HEAD` request
- **AND** the WebSocket SHALL check the passphrase in its first message, and refuse every passphrase while `PASSPHRASE` is not set

#### Scenario: PASSPHRASE not set returns 503
- **WHEN** a client sends a request to a protected route and the `PASSPHRASE` environment variable is not set
- **THEN** the server SHALL return HTTP 503 with a Problem Details body whose `detail` is `"Authentication not configured"`

#### Scenario: Valid passphrase proceeds
- **WHEN** a client sends a request with a valid `X-Passphrase` header matching `process.env.PASSPHRASE`
- **THEN** the middleware SHALL call `next()` and allow the request to proceed

#### Scenario: Invalid passphrase returns 401
- **WHEN** a client sends a request with an incorrect or missing `X-Passphrase` header and `PASSPHRASE` is set
- **THEN** the middleware SHALL return HTTP 401

#### Scenario: Other requests below the path of the themes
- **WHEN** `PASSPHRASE` is set and a client sends, without the `X-Passphrase` header, a request below `/api/themes` that differs from the two theme routes in a method other than `GET` and `HEAD`, in a trailing slash or in the number of path segments, such as `POST /api/themes` or `GET /api/themes/<story>/config`
- **THEN** the server SHALL return HTTP 401, also when the path contains percent-encoded characters
- **AND** with a valid passphrase, `GET /api/themes/<story>/config` SHALL reach the route for the settings of a story in the series `themes`

### Requirement: Auth verify endpoint

The writer backend SHALL expose `GET /api/auth/verify` that returns `{ "ok": true }` with HTTP 200 when the passphrase is valid. The endpoint is protected by the same `verifyPassphrase` middleware as the other protected API routes.

#### Scenario: Verify endpoint success
- **WHEN** a client sends `GET /api/auth/verify` with a valid passphrase
- **THEN** the server SHALL return HTTP 200 with `{ "ok": true }`

### Requirement: Rate limiting

The server SHALL limit the requests per minute and client address with fixed-window counters: 300 on all `/api` routes except `/api/ws`; 30 on `/api/auth/verify`, on `/chat`, `/chat/resend` and `/chat/continue` below `/api/stories/:series/:name`, and on `/api/plugins/:pluginName/run-prompt`; 60 on `/api/stories/:series/:name/preview-prompt`. A request SHALL count for every limit that matches its path, and an exceeded limit SHALL return HTTP 429 with a Problem Details body.

#### Scenario: Global rate limit enforced
- **WHEN** a client exceeds 300 requests per minute to `/api` routes
- **THEN** the server SHALL return HTTP 429 with a Problem Details error

#### Scenario: Auth verify rate limit enforced
- **WHEN** a client exceeds 30 requests per minute to `/api/auth/verify`
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Chat endpoint rate limit enforced
- **WHEN** a client exceeds 30 requests per minute to the chat endpoint or to the resend endpoint
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Preview prompt rate limit enforced
- **WHEN** a client exceeds 60 requests per minute to the preview-prompt endpoint
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Normal usage within limits
- **WHEN** a client sends requests within the configured rate limits (including rapid page loads, polling fallback at 3-second intervals, and batch chapter loading)
- **THEN** all requests SHALL be processed normally without throttling

### Requirement: Chapter count cap
The server SHALL limit the number of chapter files loaded into the chat prompt context to prevent memory exhaustion. When constructing the messages array for the LLM API, the server SHALL load at most the 200 most recent chapters. The number SHALL be a constant and not configurable. Older chapters beyond the cap SHALL be excluded from the prompt.

#### Scenario: Chapters within cap
- **WHEN** a story has 150 chapters
- **THEN** all 150 chapters SHALL be included in the prompt context

#### Scenario: Chapters exceed cap
- **WHEN** a story has 230 chapters
- **THEN** only the 200 most recent chapters SHALL be included in the prompt context, and the earliest 30 SHALL be excluded

### Requirement: Plugin loader initialization

The writer backend SHALL initialize the plugin loader at server startup. The loader SHALL scan the built-in `plugins/` directory and an optional external directory named by the `PLUGIN_DIR` environment variable, and for each discovered plugin SHALL read its `plugin.json`, validate it, add the plugin to the registry, and call the `register()` function of its backend module. A plugin that fails to load SHALL NOT crash the server.

#### Scenario: Built-in plugins loaded at startup
- **WHEN** the server starts and the `plugins/` directory contains valid plugin manifests
- **THEN** all valid plugins SHALL be loaded, registered, and initialized before HTTP routes become available

#### Scenario: External plugin directory loaded
- **WHEN** the `PLUGIN_DIR` environment variable is set to a valid directory path
- **THEN** plugins from that directory SHALL be loaded in addition to built-in plugins

#### Scenario: No external plugin directory configured
- **WHEN** the `PLUGIN_DIR` environment variable is not set
- **THEN** only built-in plugins from `plugins/` SHALL be loaded

#### Scenario: Plugin with invalid manifest
- **WHEN** a plugin directory contains a manifest with missing required fields or invalid syntax
- **THEN** the server SHALL log a warning identifying the plugin and the validation error, skip that plugin, and continue loading others

#### Scenario: Plugin init failure
- **WHEN** the `register()` function of a plugin throws an error
- **THEN** the server SHALL log the error, remove the plugin from the registry, and continue loading remaining plugins
- **AND** a built-in plugin that it replaced SHALL take its place, as the requirement "Registry and precedence of plugins" of `plugin-core` describes

### Requirement: Dynamic template variable collection from plugins

The `PluginManager` SHALL collect dynamic template variables from plugin backend modules that export `getDynamicVariables(context)`, calling each during template rendering with a `DynamicVariableContext` and merging the returned `Record<string, unknown>` into the Vento template context. The context SHALL be derived from data already materialized by `buildPromptFromStory()` in `writer/lib/story.ts` and SHALL be a plain serializable object.

#### Scenario: Plugin provides dynamic variables with rich context
- **WHEN** a plugin backend module exports `getDynamicVariables`
- **AND** `renderSystemPrompt()` is called for series "fantasy" and story "quest" with user input "enter the cave" during a turn where three chapters already exist (the third being empty)
- **THEN** `PluginManager.getDynamicVariables()` SHALL invoke the module with `{ series: "fantasy", name: "quest", storyDir, userInput: "enter the cave", chapterNumber: 3, previousContent: <content of chapter 2>, isFirstRound: false, chapterCount: 3 }`
- **AND** the returned variables SHALL be merged into the Vento template context

#### Scenario: First-round request with no chapters on disk
- **WHEN** a plugin's `getDynamicVariables` is invoked for a brand-new story whose directory contains no `NNN.md` files
- **THEN** the context SHALL be `{ ..., chapterNumber: 1, previousContent: "", isFirstRound: true, chapterCount: 0 }`

#### Scenario: Request targeting a new chapter after completed ones
- **WHEN** a plugin's `getDynamicVariables` is invoked and the story directory contains `001.md` and `002.md`, both non-empty
- **THEN** the context SHALL include `chapterNumber: 3`, `previousContent` equal to the full content of `002.md`, and `chapterCount: 2`

#### Scenario: Request reusing a trailing empty chapter file
- **WHEN** a plugin's `getDynamicVariables` is invoked and the story directory contains `001.md` (non-empty) and `002.md` (empty)
- **THEN** the context SHALL include `chapterNumber: 2`, `previousContent` equal to the content of `001.md`, and `chapterCount: 2`

#### Scenario: Plugin getDynamicVariables throws
- **WHEN** a plugin's `getDynamicVariables` throws an error
- **THEN** `PluginManager` SHALL log a warning and skip that plugin's variables without aborting the render

#### Scenario: No plugins export getDynamicVariables
- **WHEN** no loaded plugins export `getDynamicVariables`
- **THEN** `PluginManager.getDynamicVariables()` SHALL return an empty object and template rendering SHALL proceed normally

#### Scenario: Multiple plugins provide dynamic variables
- **WHEN** two or more plugins export `getDynamicVariables` returning overlapping variable names
- **THEN** the first-loaded plugin's value SHALL be kept for the conflicting key
- **AND** a warning SHALL be logged for the conflict
- **AND** conflicts with `#CORE_TEMPLATE_VARS` (`CORE_TEMPLATE_VARS`) SHALL be rejected with a warning instead of being merged

#### Scenario: Context excludes infrastructure objects
- **WHEN** a plugin's `getDynamicVariables` is invoked
- **THEN** the context object SHALL contain only the eight documented string/number/boolean fields
- **AND** it SHALL NOT expose `AppConfig`, environment variables, `AbortSignal`, the Hono `Context`, file handles, or any function reference

#### Scenario: DynamicVariableContext field contract
- **WHEN** the `PluginManager` calls a plugin's `getDynamicVariables(context)`
- **THEN** the context object SHALL expose `series: string`, `name: string`, `storyDir: string`, `userInput: string`, `chapterNumber: number`, `previousContent: string`, `isFirstRound: boolean`, and `chapterCount: number` as read-only fields
- **AND** `chapterNumber` SHALL be computed by the shared `resolveTargetChapterNumber()` helper using the "reuse the last empty chapter file, otherwise use max(existing) + 1" rule, and `userInput` SHALL be the empty string when the preview route supplies no message
- **AND** a plugin module `MAY` export `getDynamicVariables(context)`; during template rendering the `PluginManager` SHALL call each such module with the `DynamicVariableContext` and merge the returned `Record<string, unknown>` into the Vento template context
- **AND** variable names colliding with `#CORE_TEMPLATE_VARS` (`previous_context`, `user_input`, `isFirstRound`, `series_name`, `story_name`, `plugin_fragments`) SHALL be rejected with a warning, the collision list being the `CORE_TEMPLATE_VARS` constant

### Requirement: StoryEngine interface update

The `StoryEngine` interface in `writer/types.ts` SHALL no longer include the `loadStatus` method. The `BuildPromptResult` interface SHALL no longer include the `statusContent` field NOR the legacy `prompt: string` field; it SHALL instead include a `messages: ChatMessage[]` field. The `RenderOptions` interface SHALL no longer include the `status` field.

#### Scenario: StoryEngine without loadStatus
- **WHEN** `writer/types.ts` is examined
- **THEN** `StoryEngine` SHALL NOT have a `loadStatus` method

#### Scenario: BuildPromptResult uses messages
- **WHEN** `writer/types.ts` is examined
- **THEN** `BuildPromptResult` SHALL include a `messages: ChatMessage[]` field
- **AND** SHALL NOT include `statusContent` or `prompt: string`

#### Scenario: RenderOptions without status
- **WHEN** `writer/types.ts` is examined
- **THEN** `RenderOptions` SHALL NOT have a `status` field

### Requirement: PluginModule interface update

The `PluginModule` interface in `writer/types.ts` SHALL declare `getDynamicVariables` using the widened `DynamicVariableContext`.

#### Scenario: PluginModule with getDynamicVariables uses rich context
- **WHEN** `writer/types.ts` is examined
- **THEN** `PluginModule` SHALL include `getDynamicVariables?: (context: DynamicVariableContext) => Promise<Record<string, unknown>> | Record<string, unknown>`
- **AND** `DynamicVariableContext` SHALL include the fields `series`, `name`, `storyDir`, `userInput`, `chapterNumber`, `previousContent`, `isFirstRound`, and `chapterCount`

### Requirement: Plugin API endpoints

The writer backend SHALL expose `GET /api/plugins`, protected by the same `verifyPassphrase` middleware as all other API routes, returning a JSON array of loaded plugins. Each entry SHALL include the plugin `name`, `displayName`, the `type` when the manifest declares one, and the manifest `hooks` declaration array of `PluginHookDeclaration` objects as defined in the `plugin-core` capability, defaulting to `hooks: []` when the manifest omits that field.

#### Scenario: List all loaded plugins
- **WHEN** a client sends `GET /api/plugins` with a valid passphrase
- **THEN** the server SHALL return a JSON array containing an entry for each loaded plugin with its `name`, `displayName`, declared `type`, and `hooks` declaration array

#### Scenario: hooks reflects manifest declarations verbatim
- **WHEN** a plugin's manifest contains `"hooks": [{"stage": "prompt-assembly", "priority": 50, "writes": ["previousContext"]}]`
- **THEN** that plugin's entry in the response SHALL include `"hooks": [{"stage": "prompt-assembly", "priority": 50, "writes": ["previousContext"]}]` (the same array, apart from the corrections of `parallel` and `concurrency` and the dropped `dependsOn` that `plugin-core` describes)

#### Scenario: Plugin without manifest hooks field reports empty array
- **WHEN** a plugin's manifest omits the `hooks` field
- **THEN** that plugin's entry in the response SHALL include `"hooks": []`

#### Scenario: hooks field is NOT runtime registration data
- **WHEN** a plugin's manifest declares `hooks: [{stage: "prompt-assembly"}]` and the plugin's `register(ctx)` registers a `prompt-assembly` handler at runtime priority 75
- **THEN** the `/api/plugins` entry for this plugin SHALL show only the manifest declaration; runtime priority and `errorCount` SHALL only be discoverable via `GET /api/plugin-introspection/hooks`
- **AND** runtime facts such as per-handler priority, `errorCount`, and the actual stages on which the plugin called `register(...)` SHALL be exposed only via `GET /api/plugin-introspection/hooks` in the `hook-inspector` capability

#### Scenario: No plugins loaded
- **WHEN** no plugins are loaded (empty `plugins/` directory and no `PLUGIN_DIR`)
- **THEN** the server SHALL return an empty JSON array `[]`

### Requirement: Per-story LLM config REST endpoints

The server SHALL expose two authenticated routes for managing per-story LLM overrides: `GET /api/:series/:name/config`, returning the story's validated overrides or `{}` when `_config.json` is absent, and `PUT /api/:series/:name/config`, which validates a JSON body against the LLM parameter whitelist and persists it to `playground/<series>/<story>/_config.json`. Both routes SHALL be authenticated, rate limited, and resolved through `safePath()`.

#### Scenario: GET returns empty object when file is absent

- **GIVEN** a valid story with no `_config.json`
- **WHEN** an authenticated client issues `GET /api/:series/:name/config`
- **THEN** the response SHALL be HTTP 200 with body `{}`

#### Scenario: PUT persists validated overrides

- **WHEN** an authenticated client issues `PUT /api/:series/:name/config` with body `{ "temperature": 0.9, "topK": 5, "unknown": "x" }`
- **THEN** the server SHALL write `{ "temperature": 0.9, "topK": 5 }` to `_config.json` and respond HTTP 200 with the persisted object
- **AND** unknown keys as well as `null` / `undefined` values SHALL be stripped before persisting

#### Scenario: PUT rejects wrong-type value

- **WHEN** an authenticated client issues `PUT /api/:series/:name/config` with body `{ "temperature": "hot" }`
- **THEN** the server SHALL respond HTTP 400 with an RFC 9457 Problem Details body and SHALL NOT modify the persisted file

#### Scenario: Unauthenticated request is rejected

- **WHEN** a client issues `GET /api/:series/:name/config` without a valid `X-Passphrase` header
- **THEN** the server SHALL respond HTTP 401 with an RFC 9457 Problem Details body

#### Scenario: Path traversal is rejected

- **WHEN** a client supplies a `:series` or `:name` that would resolve outside the playground directory
- **THEN** the server SHALL respond HTTP 400 and SHALL NOT read or write any file

#### Scenario: PUT for a non-existent story returns 404

- **GIVEN** a `:series`/`:name` pair that passes `safePath()` but whose story directory does not exist under `playground/`
- **WHEN** an authenticated client issues `PUT /api/:series/:name/config`
- **THEN** the server SHALL respond with HTTP 404 and an RFC 9457 Problem Details body and SHALL NOT create the story directory or `_config.json`

#### Scenario: PUT persists reasoning overrides

- **WHEN** an authenticated client issues `PUT /api/:series/:name/config` with body `{ "reasoningEnabled": false, "reasoningEffort": "low" }`
- **THEN** the server SHALL write `{ "reasoningEnabled": false, "reasoningEffort": "low" }` to `_config.json` and respond HTTP 200 with the persisted object

#### Scenario: PUT rejects invalid reasoningEffort

- **WHEN** an authenticated client issues `PUT /api/:series/:name/config` with body `{ "reasoningEffort": "extreme" }`
- **THEN** the server SHALL respond HTTP 400 with an RFC 9457 Problem Details body identifying `reasoningEffort` as the offending field and SHALL NOT modify the persisted file

### Requirement: Token usage persistence in chat execution

`executeChat()` in `writer/lib/chat-shared.ts` SHALL, on successful completion, append a `TokenUsageRecord` (shape defined in `token-usage-tracking`) to `playground/<series>/<story>/_usage.json` via the helper `appendUsage()` in a new `writer/lib/usage.ts`, provided the captured `tokenUsage` has non-null `prompt`, `completion`, and `total` values. The returned `ChatResult` SHALL gain an optional `usage: TokenUsageRecord | null` field.

#### Scenario: Successful generation appends a record and returns it
- **GIVEN** `executeChat()` runs with upstream usage `{ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }`
- **WHEN** generation completes normally
- **THEN** a record with those values, the resolved `model`, the target chapter number, and an ISO 8601 timestamp SHALL be appended to `_usage.json`, and `ChatResult.usage` SHALL equal that record

#### Scenario: Aborted generation leaves `_usage.json` untouched
- **GIVEN** the client aborts the WebSocket generation mid-stream
- **WHEN** `executeChat()` throws `ChatAbortError`
- **THEN** no record SHALL be appended

#### Scenario: Append failure does not fail the chat
- **GIVEN** `appendUsage()` throws an I/O error (e.g. read-only directory)
- **WHEN** `executeChat()` handles the error
- **THEN** `executeChat()` SHALL still return a `ChatResult` with the generated content and SHALL log the append failure at warn level

### Requirement: `GET /api/stories/:series/:name/usage` route registration

The backend SHALL register `GET /api/stories/:series/:name/usage` via a new `registerUsageRoutes(app, deps)` in `writer/routes/usage.ts`, wired from `writer/app.ts` behind the existing auth and rate-limit middleware. The handler SHALL validate `:series` and `:name` via `safePath()`, read the ledger via `readUsage()`, compute totals via `computeTotals()`, and return `{ records, totals }` as HTTP 200 JSON. An absent or malformed ledger SHALL be treated as empty.

#### Scenario: Route is mounted behind auth
- **WHEN** a client calls `GET /api/stories/<series>/<name>/usage` without a valid `X-Passphrase`
- **THEN** the server SHALL respond with HTTP 401 via the existing passphrase middleware

#### Scenario: Route rejects reserved series/name
- **WHEN** a client calls `GET /api/stories/_prompts/foo/usage` with a valid passphrase
- **THEN** the server SHALL respond with HTTP 400 via the existing reserved-directory validation

#### Scenario: Route returns empty ledger for fresh story
- **GIVEN** a story with no `_usage.json`
- **WHEN** an authenticated client calls the endpoint
- **THEN** the response SHALL be HTTP 200 with `{ records: [], totals: { promptTokens: 0, completionTokens: 0, totalTokens: 0, count: 0 } }`

### Requirement: LLM defaults exposure endpoint

The server SHALL register an authenticated `GET /api/llm-defaults` route that returns the env-derived `llmDefaults` filtered to exactly the keys allowed in the per-story `_config.json` whitelist. Every whitelisted key SHALL be present and well-typed, and the response SHALL include no other key, so the full `LlmConfig` object and its secrets are never serialized. The endpoint SHALL take no URL parameters and SHALL not consult per-story config.

#### Scenario: Authenticated client receives whitelist-shaped defaults

- **GIVEN** the server is started with `LLM_MODEL=deepseek/deepseek-v4-pro`, `LLM_TEMPERATURE=0.1`, `LLM_REASONING_ENABLED=true`, `LLM_REASONING_EFFORT=high`, and the remaining `LLM_*` env vars at their defaults
- **WHEN** an authenticated client sends `GET /api/llm-defaults` with a valid `X-Passphrase` header
- **THEN** the server SHALL respond `200 OK` with a JSON body containing exactly the per-story whitelist keys, including `model: "deepseek/deepseek-v4-pro"`, `temperature: 0.1`, `reasoningEnabled: true`, `reasoningEffort: "high"`, AND no other keys
- **AND** `reasoningEffort` SHALL be one of the literal `REASONING_EFFORTS` values

#### Scenario: Unauthenticated request is rejected

- **WHEN** a client sends `GET /api/llm-defaults` without an `X-Passphrase` header (or with an incorrect one)
- **THEN** the server SHALL respond with HTTP 401 and an RFC 9457 Problem Details body, identical in shape to the existing per-story config route's unauthenticated response, AND SHALL NOT include any LLM defaults in the body

#### Scenario: Response excludes secrets and non-LLM config

- **WHEN** an authenticated client receives a `GET /api/llm-defaults` response
- **THEN** the response body SHALL NOT contain any of: `apiKey`, `apiUrl`, `LLM_API_KEY`, `LLM_API_BASE_URL`, `LLM_API_MODE`, `PASSPHRASE`, `BACKGROUND_IMAGE`, `PROMPT_FILE`, `LOG_LEVEL`, `LOG_FILE`, `LLM_LOG_FILE`, `PORT`, `PLAYGROUND_DIR`, `READER_DIR`, `PLUGIN_DIR`, AND SHALL NOT contain any key not listed in the per-story `_config.json` whitelist

#### Scenario: Response keys lock-step with the per-story whitelist

- **GIVEN** `writer/lib/story-config.ts` exports a single source-of-truth constant `STORY_LLM_CONFIG_KEYS` listing the whitelisted per-story `_config.json` keys
- **WHEN** the per-story `_config.json` whitelist gains or loses a key (e.g. `maxCompletionTokens` is added by the `update-llm-defaults-and-completion-tokens` change) by editing `STORY_LLM_CONFIG_KEYS`
- **THEN** the `GET /api/llm-defaults` response SHALL gain or lose the same key in the same shape, AND a backend test SHALL compare `Object.keys(response).sort()` against `[...STORY_LLM_CONFIG_KEYS].sort()` and fail loudly if the two sets of keys diverge

#### Scenario: Response is not cached by intermediaries

- **WHEN** an authenticated client receives a `GET /api/llm-defaults` response
- **THEN** the response SHALL include a `Cache-Control: no-store` header so a deployment env change picked up by a manual server restart is reflected on the next fetch without intermediary cache hits

### Requirement: Continue endpoint resumes generation in place

The server SHALL expose `POST /api/stories/:series/:name/chat/continue` as a sibling of the chat route. The endpoint SHALL invoke `executeContinue()` from `writer/lib/chat-shared.ts`, passing `c.req.raw.signal` as the abort signal. It SHALL append each delta to the existing chapter tail and return the JSON `{ chapter, content, usage }` envelope, where `content` is the full updated chapter taken from `chapterContentAfter` and `chapter` is the extended chapter number.

#### Scenario: Successful continue via HTTP

- **GIVEN** a story whose latest chapter is non-empty with on-disk bytes `B0`
- **WHEN** the client sends `POST /api/stories/s1/n1/chat/continue` with auth headers (and any body, including empty), and the upstream LLM streams continuation bytes that, after server-side transforms, are appended to the chapter as `B1`
- **THEN** the server SHALL stream the LLM continuation, append each delta to the latest chapter file, AND respond HTTP 200 with body `{ chapter: <n>, content: C, usage: <TokenUsageRecord | null> }` where `C` is byte-for-byte equal to the chapter file contents read from disk after the stream completes (i.e. `C === B0 + B1`)

#### Scenario: Continue dispatch reuses shared helpers and error taxonomy
- **WHEN** the continue route handles `POST /api/stories/:series/:name/chat/continue`
- **THEN** it SHALL invoke `executeContinue()` from `writer/lib/chat-shared.ts` (see the `continue-last-chapter` capability) and read `chapterContentAfter` from the `streamLlmAndPersist()` return value rather than its `content` field, which holds only the newly generated bytes
- **AND** a `ChatError` SHALL be serialized as `{ title: ERROR_TITLES[code] | "Internal Server Error", status: httpStatus, detail: <ChatError.message> }`, using `ChatError.httpStatus` for the status
- **AND** the existing `ERROR_TITLES` map SHALL already cover `"no-chapter"` (`"Bad Request"`), `"no-content"` (`"Bad Gateway"`), `"concurrent"` (`"Conflict"`), and `"llm-stream"` (`"Bad Gateway"`), so no new titles are required

### Requirement: Continue endpoint error translation

Continue-route failures SHALL be translated exactly like `POST /chat`: `ChatAbortError` SHALL become HTTP 499 with Problem Details `{ title: "Client Closed Request", status: 499, detail: "Generation aborted by client" }`, a `ChatError` SHALL respond with its `httpStatus` and `{ title: ERROR_TITLES[code] | "Internal Server Error", status, detail: <ChatError.message> }`, and unknown errors SHALL become HTTP 500 Problem Details. No new `ERROR_TITLES` entries SHALL be required.

#### Scenario: Continue refused with no chapters

- **GIVEN** a story directory with zero chapter files
- **WHEN** the client sends `POST /chat/continue`
- **THEN** the server SHALL respond HTTP 400 with Problem Details `{ title: "Bad Request", status: 400, detail: "Cannot continue: no existing chapter file", type: <RFC 9457 type uri> }`, AND SHALL NOT modify any file on disk

#### Scenario: Continue refused with empty latest chapter

- **GIVEN** a story whose latest chapter file is whitespace-only
- **WHEN** the client sends `POST /chat/continue`
- **THEN** the server SHALL respond HTTP 400 with Problem Details whose `detail` is `"Latest chapter is empty; nothing to continue"`, AND SHALL NOT open the chapter file for writing

#### Scenario: Continue refused while another generation is active

- **GIVEN** the per-story generation lock for `(series, story)` is held by another in-flight `executeChat()` or `executeContinue()`
- **WHEN** the client sends `POST /chat/continue`
- **THEN** the server SHALL respond HTTP 409 with Problem Details whose `detail` is `"Another generation is already in progress for this story"`

#### Scenario: HTTP client disconnect aborts continue

- **GIVEN** an in-flight `POST /chat/continue` whose upstream LLM stream has emitted two deltas
- **WHEN** the HTTP client disconnects (TCP close)
- **THEN** `c.req.raw.signal` SHALL be aborted by the runtime, `executeContinue()` SHALL throw `ChatAbortError`, the chapter file SHALL retain the two deltas already appended, AND no HTTP response body SHALL be observable by the (now-disconnected) client (the server SHALL still log the abort)

#### Scenario: Mid-stream provider error returns 502

- **GIVEN** an in-flight `POST /chat/continue` whose upstream sends an SSE `error` chunk
- **WHEN** the SSE parser detects the error chunk
- **THEN** the server SHALL respond HTTP 502 with Problem Details `{ title: "Bad Gateway", status: 502, detail: "<provider message>" }`, AND the chapter file SHALL retain the bytes appended before the error chunk

### Requirement: Continue endpoint middleware and template policy

The continue route SHALL apply the existing `validateParams` middleware for path-traversal safety on `:series` and `:name` and a rate limit as strict as that of `POST /chat`, counted separately. It SHALL NOT pass a `template` field to `executeContinue()`: the prompt build SHALL always use the resolved `PROMPT_FILE` (or the default `system.md`), because Continue is invoked from the reading flow rather than the prompt-editor preview flow.

#### Scenario: Path traversal on continue is rejected

- **GIVEN** a request `POST /api/stories/..%2F..%2Fetc/chat/continue` (or any series / name that fails `validateParams`)
- **WHEN** the route receives the request
- **THEN** the existing `validateParams` middleware SHALL reject with HTTP 400 BEFORE `executeContinue()` is invoked, AND SHALL NOT touch the filesystem

#### Scenario: Rate limiter applies to continue

- **GIVEN** a client address that has used up its requests per minute for the continue route
- **WHEN** the client sends `POST /chat/continue`
- **THEN** the rate limiter middleware SHALL respond HTTP 429 BEFORE `executeContinue()` is invoked, identical to its behaviour on `POST /chat`

#### Scenario: Continue accepts any request body
- **WHEN** a client sends `POST /api/stories/:series/:name/chat/continue` with no body, `{}`, or arbitrary JSON
- **THEN** the server SHALL ignore the body and proceed with the continue, because no request fields are required

#### Scenario: Continue ignores template overrides
- **WHEN** a client sends a `template` field in the continue request body
- **THEN** the server SHALL ignore it and build the prompt from the resolved `PROMPT_FILE` (or the default `system.md`)
- **AND** the prompt-editor preview SHALL keep using `POST /api/stories/:series/:name/preview-prompt`, which accepts a `template` override

### Requirement: Parameters declared by plugins

`PluginManager.getParameters()` SHALL return the core template variables with `source: "core"`, followed by the `parameters` and the `promptFragments` variables that the loaded plugins declare in their manifests, each with the plugin name as `source`. A variable that only a plugin provides SHALL NOT appear as a core parameter.

#### Scenario: Plugin declares a parameter
- **WHEN** a loaded plugin named `mood` declares the parameter `mood_level` and `getParameters()` is called
- **THEN** the returned array SHALL contain an entry with `name: "mood_level"` and `source: "mood"`
- **AND** it SHALL contain no entry with `name: "mood_level"` and `source: "core"`

### Requirement: Prompt fragments and chapter tag stripping

For each prompt, the server SHALL read the files that enabled plugins declare in `promptFragments`. A file with a `variable` SHALL become the template variable of that name; the contents of the others SHALL form `plugin_fragments`, ordered by `priority` with 100 as the default. Before the text of a chapter enters `previous_context`, the matches of all `promptStripTags` SHALL be removed and the result trimmed.

#### Scenario: Fragments without a variable
- **WHEN** two plugins declare fragments without a `variable` and with the priorities 50 and 10
- **THEN** `plugin_fragments` SHALL contain the text with priority 10 first

#### Scenario: No plugins contribute prompt fragments
- **WHEN** no plugin declares `promptFragments`
- **THEN** `plugin_fragments` SHALL be an empty array and the template SHALL render without plugin prompt sections

#### Scenario: Chapter tag stripping uses plugin-declared promptStripTags
- **WHEN** a chapter's content contains tags declared by plugins in their `promptStripTags` manifest field (e.g., `<options>`, `<disclaimer>`, `<user_message>`)
- **THEN** those tags and all content between them SHALL be removed from the chapter text before it is included in the `previous_context` array

#### Scenario: Chapter without special tags
- **WHEN** a chapter's content does not contain any tags declared in any plugin's `promptStripTags`
- **THEN** the chapter content SHALL be included in `previous_context` unchanged (aside from trimming)
- **AND** the content SHALL still be trimmed to remove `leading/trailing` whitespace left by removed tags

### Requirement: Log entries for API requests

The server SHALL log every request to `/api/` with method, path, status and duration, at level `info` below status 400 and at `warn` from there on. The passphrase check SHALL also log each request with a missing or wrong passphrase at `warn` and each accepted one at `info`, with method and path. These entries SHALL NOT contain a passphrase or a request body.

#### Scenario: Request with an invalid passphrase
- **WHEN** a client sends a request with a missing or invalid passphrase
- **THEN** the server SHALL log a warning with the method, the path and the reason
- **AND** the entry SHALL NOT contain the passphrase that the client sent

#### Scenario: Request above a rate limit
- **WHEN** a client exceeds a rate limit
- **THEN** the server SHALL log a warning with the path and the status 429

### Requirement: Theme routes

The writer backend SHALL register `GET /api/themes` and `GET /api/themes/:id` in `writer/routes/themes.ts` via a `registerThemeRoutes(app, deps)` helper. It SHALL register them before the passphrase middleware, so these two routes are publicly accessible. The handlers SHALL read from an in-memory theme index populated at startup by `writer/lib/themes.ts`, which scans the directory configured by the `THEME_DIR` environment variable (default `./themes/`).

#### Scenario: Themes are readable without a passphrase
- **WHEN** a client requests `GET /api/themes`, or `GET /api/themes/:id` with the id of a loaded theme, without an `X-Passphrase` header
- **THEN** the server SHALL answer with HTTP 200

#### Scenario: THEME_DIR is loaded into config
- **WHEN** `writer/lib/config.ts` is imported
- **THEN** the exported config object SHALL contain a `THEME_DIR` field of type `string` defaulting to `./themes/` and SHALL NOT contain a `BACKGROUND_IMAGE` field

#### Scenario: Theme index is populated at startup
- **GIVEN** `THEME_DIR` points at a directory containing `default.toml`, `light.toml`, `dark.toml`
- **WHEN** the server has finished initialising
- **THEN** the in-memory theme index SHALL contain three entries keyed by id, and `GET /api/themes` SHALL return all three

### Requirement: Chat resend endpoint

The server SHALL expose `POST /api/stories/:series/:name/chat/resend` with the chat body and errors. It SHALL apply the replacement policy of `chapter-editing` and add `incompleteReason` to successful results only for accepted incomplete replacements.

#### Scenario: Successful resend
- **WHEN** a client sends `{ "message": "retry" }` to the endpoint for a story with two chapters and the generation completes
- **THEN** the server SHALL return HTTP 200 with the `chapter` 2 and its new content

#### Scenario: Provider returns no text
- **WHEN** the provider ends the response without any text
- **THEN** the server SHALL return HTTP 502, and both chapters SHALL have their old content

#### Scenario: Invalid message
- **WHEN** `message` is missing, empty or not a string
- **THEN** the server SHALL return HTTP 400 and change no file

#### Scenario: Incomplete HTTP result
- **WHEN** a replacement with usable body text commits after filtering, interrupted delivery or another provider incomplete reason
- **THEN** HTTP 200 SHALL include the chapter, content, usage and `incompleteReason` equal to `content_filter`, `interrupted` or `provider_incomplete` respectively

### Requirement: Error details in responses
An unexpected error of the server SHALL reach the client only as a generic message, over HTTP together with a status code, and its details SHALL only be logged. The error text of the LLM provider is no such detail: the server SHALL forward it, as the requirements "Upstream error diagnostics and app attribution" and "Mid-stream provider error detection" describe.

#### Scenario: Error text of the LLM provider is forwarded
- **WHEN** the LLM API answers a chat request with HTTP 401 and a body that contains `Invalid API key`
- **THEN** the server SHALL return HTTP 401 with a Problem Details body whose `detail` contains `Invalid API key`, and SHALL log the error text

#### Scenario: Internal server error is sanitized
- **WHEN** an unexpected error occurs while the server processes a chat request
- **THEN** the server SHALL return HTTP 500 with a generic message and SHALL NOT include stack traces or internal details in the response

### Requirement: Reader-only mode refuses every change

While `HEARTREVERIE_READER_ONLY` is `1`, one guard SHALL answer every HTTP request that passes the passphrase check with 403 and a Problem Details body of the type `reader-only`, unless its method is `GET` or `HEAD` or it is a check: `POST /api/templates/lint`, `POST /api/templates/preview` and `POST /api/stories/:series/:name/preview-prompt`. It SHALL cover the routes of plugins, but not the settings routes of the core, which answer 404. With any other value, it SHALL refuse nothing.

#### Scenario: Core route that writes or generates
- **WHEN** a client sends `PUT`, `POST` or `DELETE` to any route of the core that is neither a settings route of a plugin nor one of the three checks, in reader-only mode
- **THEN** the server SHALL answer 403 with the type `reader-only`, and no file SHALL change

#### Scenario: Route of a plugin
- **WHEN** a plugin has registered a `POST` or `DELETE` route, below its base path or outside of it, and a client requests it in reader-only mode
- **THEN** the server SHALL answer 403 without calling the handler of the plugin

#### Scenario: Reading and checking
- **WHEN** a client lists stories, reads or exports a story, or verifies the passphrase, or sends one of the three checks
- **THEN** the server SHALL answer as it does without the variable

#### Scenario: Settings of plugins
- **WHEN** a client requests a settings route of the core below `/api/plugins/:name/` in reader-only mode
- **THEN** the server SHALL answer 404

#### Scenario: Missing passphrase
- **WHEN** a request below `/api/` that the guard would refuse has no passphrase, and its path is not `/api/ws`, which the passphrase check lets through
- **THEN** the server SHALL answer 401

### Requirement: Authenticated mode and prompt status

Authenticated clients SHALL be able to distinguish reader-only mode, restricted custom syntax, stored prompt selection and a container path override without receiving filesystem paths or prompt text in status metadata.

#### Scenario: Restricted reader
- **WHEN** an authenticated client requests the status in reader-only mode
- **THEN** the status SHALL identify the restriction. Reading, exporting and allowed checks SHALL remain available and write denials SHALL remain in force on both transports

#### Scenario: Template state
- **WHEN** an authenticated client requests the status, including after an editor saves or resets the system template
- **THEN** the status SHALL distinguish custom, default fallback and unavailable source, signal any container remapping and identify the restricted expression policy for editable templates

#### Scenario: No access
- **WHEN** a caller requests status without a valid passphrase
- **THEN** the server SHALL answer 401 without disclosing status

### Requirement: Restricted template diagnostics

The editor and chat reader SHALL display rejected filter and variable diagnostics from existing template checks as plain text. Restricted constructs SHALL remain rejected. Optional missing names and spelling hints SHALL retain their nonblocking behavior.

#### Scenario: Forbidden filter or variable
- **WHEN** a custom system template uses an unsupported pipe filter, internal identifier or reserved global
- **THEN** lint, save, preview and chat SHALL identify the offending token and position without evaluating it. Chat SHALL report the same rejection over HTTP and WebSocket without contacting a provider

#### Scenario: Hint rather than refusal
- **WHEN** a permitted identifier is absent and meets the spelling-hint rules
- **THEN** the preview SHALL display the suggestion and keep the rendered result; valid guarded optional variables SHALL remain usable

#### Scenario: Correction
- **WHEN** a subsequent preview or chat succeeds
- **THEN** the previous rejection SHALL no longer be shown
