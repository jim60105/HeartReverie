# Spec Delta

## ADDED Requirements

### Requirement: Parameters declared by plugins

`PluginManager.getParameters()` SHALL return the core template variables with `source: "core"`, followed by the `parameters` and the `promptFragments` variables that the loaded plugins declare in their manifests, each with the plugin name as `source`. A variable that only a plugin provides SHALL NOT appear as a core parameter.

#### Scenario: Plugin declares a parameter
- **WHEN** a loaded plugin named `mood` declares the parameter `mood_level` and `getParameters()` is called
- **THEN** the returned array SHALL contain an entry with `name: "mood_level"` and `source: "mood"`
- **AND** it SHALL contain no entry with `name: "mood_level"` and `source: "core"`

### Requirement: Error suggestions know plugin variables

When `buildVentoError()` receives an error that names an undefined variable, its suggestion SHALL consider the core variables, the prompt variables and dynamic variables of the loaded plugins, and the lore variables of the story. The fixed list in `writer/lib/errors.ts` SHALL contain core variables only.

#### Scenario: Typo in the name of a plugin variable
- **WHEN** a loaded plugin provides the variable `mood_level` and `buildVentoError()` receives the error `Variable 'mood_levle' is not defined`
- **THEN** the error SHALL suggest `mood_level`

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
- **THEN** each file contains handlers for a single API domain (auth, stories, chapters, chat, plugins, prompt, lore)

#### Scenario: TypeScript type checking passes
- **WHEN** a developer runs `bun run typecheck`
- **THEN** all TypeScript files under `writer/` SHALL pass type checking without errors

#### Scenario: No TLS code paths remain

- **WHEN** a developer greps the `writer/` source tree for `cert`, `key`, `tls`, `https`, `HTTP_ONLY`, `CERT_FILE`, or `KEY_FILE`
- **THEN** there SHALL be no occurrences other than (a) comments or documentation strings, (b) the `Cache-Control: no-store` header, (c) unrelated identifiers like `apiKey`, `tlsCertKey`-style ConfigMap keys, or (d) the `LLM_*` configuration knobs — i.e. the server SHALL contain no code path that enables TLS on the server, reads cert/key files, generates self-signed certificates, or branches on `HTTP_ONLY`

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

## REMOVED Requirements

### Requirement: Core parameter declarations
**Reason**: It describes the removal of `status_data` and names the `state` plugin, which is not part of this repository.
**Migration**: "Parameters declared by plugins" keeps the behaviour.

### Requirement: Dynamic known-variables for error suggestions (status_data removed from hardcoded list)
**Reason**: It describes the removal of `status_data` and depends on a plugin outside this repository.
**Migration**: "Error suggestions know plugin variables" keeps the behaviour.
