## REMOVED Requirements

### Requirement: Prompt assembly fragments and chapter tag stripping

**Reason**: Fragments come from the files in `promptFragments`. No handler of the hook `prompt-assembly` returns one.

**Migration**: None. "Prompt fragments and chapter tag stripping" takes its place.

### Requirement: Request audit logging for security events

**Reason**: It described event types and a client address that no entry contains, and denied that successful requests are logged.

**Migration**: None. "Log entries for API requests" takes its place.

### Requirement: Theme route registration

**Reason**: Two of its scenarios describe the continue endpoint. They move to "Continue endpoint middleware and template policy".

**Migration**: None. "Theme routes" takes its place.

## MODIFIED Requirements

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

### Requirement: Rate limiting

The server SHALL limit the requests per minute and client address with fixed-window counters: 300 on all `/api` routes except `/api/ws`; 30 on `/api/auth/verify`, on `/api/stories/:series/:name/chat`, on `/api/stories/:series/:name/chat/continue`, and on `/api/plugins/:pluginName/run-prompt`; 60 on `/api/stories/:series/:name/preview-prompt`. A request SHALL count for every limit that matches its path, and an exceeded limit SHALL return HTTP 429 with a Problem Details body.

#### Scenario: Global rate limit enforced
- **WHEN** a client exceeds 300 requests per minute to `/api` routes
- **THEN** the server SHALL return HTTP 429 with a Problem Details error

#### Scenario: Auth verify rate limit enforced
- **WHEN** a client exceeds 30 requests per minute to `/api/auth/verify`
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Chat endpoint rate limit enforced
- **WHEN** a client exceeds 30 requests per minute to the chat endpoint
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Preview prompt rate limit enforced
- **WHEN** a client exceeds 60 requests per minute to the preview-prompt endpoint
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Normal usage within limits
- **WHEN** a client sends requests within the configured rate limits (including rapid page loads, polling fallback at 3-second intervals, and batch chapter loading)
- **THEN** all requests SHALL be processed normally without throttling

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

### Requirement: Plugin API endpoints

The writer backend SHALL expose `GET /api/plugins`, protected by the same `verifyPassphrase` middleware as all other API routes, returning a JSON array of loaded plugins. Each entry SHALL include the plugin `name`, `displayName`, `type`, and the verbatim manifest `hooks` declaration array of `PluginHookDeclaration` objects as defined in the `plugin-core` capability, defaulting to `hooks: []` when the manifest omits that field.

#### Scenario: List all loaded plugins
- **WHEN** a client sends `GET /api/plugins` with a valid passphrase
- **THEN** the server SHALL return a JSON array containing an entry for each loaded plugin with its `name`, `displayName`, `type`, and `hooks` declaration array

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

### Requirement: Vento message-tag rendering and buffer isolation

`createTemplateEngine()` SHALL install the message-tag Vento plugin registering the `{{ message }}` / `{{ /message }}` pair on the shared `Environment` once. Each `renderSystemPrompt()` call SHALL generate a fresh per-render UUID nonce via `crypto.randomUUID()` plus an empty message buffer, and inject both as `__messageState: { nonce, messages }` into the render context before calling `runString`. After `runString` resolves it SHALL call `splitRenderedMessages()` to assemble the final `ChatMessage[]`.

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

### Requirement: Continue endpoint middleware and template policy

The continue route SHALL apply the existing `validateParams` middleware for path-traversal safety on `:series` and `:name` and a rate limit as strict as that of `POST /chat`, counted separately. It SHALL NOT pass a `template` field to `executeContinue()`: the prompt build SHALL always use the resolved `playground/_prompts/system.md` (or the default `system.md`), because Continue is invoked from the reading flow rather than the prompt-editor preview flow.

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
- **THEN** the server SHALL ignore it and build the prompt from the resolved `playground/_prompts/system.md` (or the default `system.md`)
- **AND** the prompt-editor preview SHALL keep using `POST /api/stories/:series/:name/preview-prompt`, which accepts a `template` override

## ADDED Requirements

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

The writer backend SHALL register `GET /api/themes` and `GET /api/themes/:id` in `writer/routes/themes.ts` via a `registerThemeRoutes(app, deps)` helper. The global passphrase middleware SHALL let requests to these two paths pass without a check, so the routes are publicly accessible. The handlers SHALL read from an in-memory theme index populated at startup by `writer/lib/themes.ts`, which scans the directory configured by the `THEME_DIR` environment variable (default `./themes/`).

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
