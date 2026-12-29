# Token Usage Tracking

## Purpose

Persists LLM token usage per generation in a per-story `_usage.json` ledger, exposes it through a read endpoint, surfaces usage on chat completion frames, and renders cumulative/per-chapter stats in the reader UI so writers can monitor token consumption without external tooling.

## Requirements

### Requirement: Per-story `_usage.json` file format and location

Each story MAY have a backend-managed usage ledger at `playground/<series>/<story>/_usage.json`: a JSON array of `TokenUsageRecord` objects. The leading underscore SHALL mark the file as system-reserved so the `writer/lib/story.ts` listing logic keeps excluding it from user-visible series/story/chapter listings. Each record SHALL carry `chapter` (integer ≥ 1), `promptTokens`, `completionTokens`, `totalTokens` (integers ≥ 0), `model` (non-empty string), and `timestamp` (ISO 8601 UTC string).

#### Scenario: Story without `_usage.json` returns empty ledger
- **WHEN** the read endpoint or `readUsage()` helper is invoked for a story that has never generated with usage data
- **THEN** the response SHALL be an empty `records` array with zeroed totals

#### Scenario: Records preserve insertion order
- **GIVEN** a story with three successful generations producing usage for chapters 1, 2, 3
- **WHEN** the ledger is read
- **THEN** `records` SHALL appear in append order, matching chapter creation order

#### Scenario: `_usage.json` is hidden from story listings
- **GIVEN** a story directory containing `001.md`, `002.md`, and `_usage.json`
- **WHEN** `GET /api/stories/<series>/<name>/chapters` is called
- **THEN** the returned chapter list SHALL NOT include `_usage.json`

### Requirement: Append-on-success semantics in `executeChat()`

After `executeChat()` in `writer/lib/chat-shared.ts` completes a generation successfully (no `ChatError`, no `ChatAbortError`), it SHALL append a `TokenUsageRecord` to `_usage.json` if and only if `prompt`, `completion`, and `total` are all non-null. The append SHALL occur on every successful `writeMode` branch, with `chapter` equal to the `targetNum` used for the file write and `model` equal to the effective merged model.

#### Scenario: Successful generation with full usage appends a record

- **GIVEN** the upstream LLM emits `usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }` on the final SSE chunk
- **WHEN** `executeChat()` completes normally
- **THEN** exactly one record SHALL be appended to `_usage.json` with `promptTokens=100`, `completionTokens=50`, `totalTokens=150`, the resolved `model`, the target chapter number, and the append timestamp

#### Scenario: Every successful write mode appends
- **WHEN** `executeChat()` completes successfully in any of the `write-new-chapter`, `append-to-existing-chapter`, `continue-last-chapter`, or `replace-last-chapter` write modes
- **THEN** it SHALL append one `TokenUsageRecord`, so the ledger is invariant to which branch produced the completion

#### Scenario: Aborted generation does not append

- **GIVEN** the client sends `chat:abort` mid-stream
- **WHEN** `executeChat()` throws `ChatAbortError`
- **THEN** `_usage.json` SHALL NOT be modified

#### Scenario: Errored generation does not append

- **GIVEN** the upstream LLM returns HTTP 500 or the SSE stream errors
- **WHEN** `executeChat()` throws `ChatError`
- **THEN** `_usage.json` SHALL NOT be modified

#### Scenario: Provider omits usage — no record appended

- **GIVEN** the upstream LLM never emits a `usage` object
- **WHEN** `executeChat()` completes normally
- **THEN** the captured `tokenUsage` SHALL remain `{ prompt: null, completion: null, total: null }`, and no record SHALL be appended to `_usage.json`

#### Scenario: Partial usage is treated as unavailable

- **GIVEN** the upstream emits `usage: { total_tokens: 150 }` only
- **WHEN** `executeChat()` completes
- **THEN** no record SHALL be appended (full triple required) and the event SHALL be debug-logged

#### Scenario: Per-story model override is reflected in the persisted record

- **GIVEN** env default `LLM_MODEL=deepseek/deepseek-v3.2` and the target story's `_config.json` (from the `per-story-llm-settings` capability) contains `{ "model": "openai/gpt-4o-mini" }`
- **WHEN** `executeChat()` completes a successful generation using the merged configuration
- **THEN** the appended `TokenUsageRecord.model` SHALL equal `"openai/gpt-4o-mini"` (the effective merged model), and SHALL NOT equal the env default
- **AND** the persisted value SHALL be the `model` field of the per-request `LlmConfig` produced by merging env defaults with any per-story override, NOT the raw env `config.LLM_MODEL`

#### Scenario: Append-to-existing-chapter branch also appends

- **GIVEN** a successful plugin-action run whose `writeMode` is `append-to-existing-chapter` and whose upstream `usage` triple is fully populated
- **WHEN** `executeChat()` completes normally and appends the wrapped block to the existing chapter file
- **THEN** exactly one `TokenUsageRecord` SHALL be appended to `_usage.json` before the `post-response` hook is dispatched, with `chapter` equal to the existing chapter's number, matching the behaviour of the other three success branches

### Requirement: Append must be resilient to concurrent writes and malformed existing files

`appendUsage()` in `writer/lib/usage.ts` SHALL serialise concurrent appends for the same story directory using a per-story async lock so read-modify-write cycles cannot interleave. If the existing `_usage.json` cannot be parsed as a JSON array of records, it SHALL copy the file to `_usage.json.bak`, log a warning, treat the ledger as empty, and write the new record as the sole element of a fresh array. Append failures SHALL be logged and swallowed so generation is never blocked.

#### Scenario: Concurrent appends to the same story serialise
- **GIVEN** two `executeChat()` invocations targeting the same story complete near-simultaneously (hypothetical)
- **WHEN** both call `appendUsage()`
- **THEN** both records SHALL end up in the file and neither SHALL overwrite the other

#### Scenario: Malformed existing file is backed up and replaced
- **GIVEN** `_usage.json` contains the string `not json`
- **WHEN** a new append is issued
- **THEN** the backend SHALL rename/copy the existing file to `_usage.json.bak`, log a warning, and write a fresh array containing only the new record

#### Scenario: File write failure does not fail the chat
- **GIVEN** the story directory becomes read-only between chapter write and usage append
- **WHEN** the usage append fails
- **THEN** `executeChat()` SHALL still return a successful `ChatResult` and SHALL log the append failure

### Requirement: Deleting the last chapter prunes its usage record

When the highest-numbered chapter `N` is deleted via `DELETE /api/stories/:series/:name/chapters/last`, or replaced by a resend, the backend SHALL remove the usage records of chapter `N` from `_usage.json` and keep those of the chapters up to `N - 1`, so persisted totals do not drift upward. A resend that does not complete SHALL bring the old records back. When `_usage.json` is absent, nothing SHALL be removed.

#### Scenario: Last-chapter delete removes only the deleted chapter's record
- **GIVEN** a story whose `_usage.json` contains one record for chapter 1 and one record for chapter 2, and the directory contains `001.md` and `002.md`
- **WHEN** the last chapter is deleted via DELETE-last
- **THEN** `_usage.json` SHALL retain only the chapter-1 record and SHALL NOT contain the chapter-2 record

#### Scenario: Resend
- **GIVEN** the same story
- **WHEN** a resend completes
- **THEN** `_usage.json` SHALL contain the record of chapter 1 and, when the provider reported the usage, one record of the new chapter 2
- **AND** when the resend fails instead, `_usage.json` SHALL have its old content

#### Scenario: Prune is a no-op when no usage ledger exists
- **GIVEN** a story with chapters `001.md` and `002.md` but no `_usage.json`
- **WHEN** the last chapter is deleted
- **THEN** the deletion SHALL succeed and SHALL NOT create or fail on the missing `_usage.json`

### Requirement: `GET /api/stories/:series/:name/usage` read endpoint

The backend SHALL expose `GET /api/stories/:series/:name/usage`, registered in `writer/routes/usage.ts` behind the existing `validateParams` middleware, passphrase auth, and global rate limiter. The response SHALL be `{ "records": TokenUsageRecord[], "totals": { "promptTokens": number, "completionTokens": number, "totalTokens": number, "count": number } }`, and an absent `_usage.json` SHALL yield empty records with zeroed totals at HTTP 200.

#### Scenario: Missing passphrase is rejected
- **WHEN** a client calls `GET /api/stories/<series>/<name>/usage` without `X-Passphrase`
- **THEN** the server SHALL respond with HTTP 401 and an RFC 9457 Problem Details body

#### Scenario: Invalid series or name is rejected
- **WHEN** a client calls `GET /api/stories/_lore/foo/usage`
- **THEN** the server SHALL respond with HTTP 400 via the existing reserved-directory validation

#### Scenario: Absent file returns empty ledger with 200
- **GIVEN** a valid story with no `_usage.json`
- **WHEN** a client calls the usage endpoint with a valid passphrase
- **THEN** the response SHALL be HTTP 200 with `{ records: [], totals: { promptTokens: 0, completionTokens: 0, totalTokens: 0, count: 0 } }`

#### Scenario: Populated file returns records and correct totals
- **GIVEN** `_usage.json` contains records summing to `promptTokens=300`, `completionTokens=150`, `totalTokens=450` across 3 records
- **WHEN** a client calls the usage endpoint
- **THEN** `totals` SHALL equal `{ promptTokens: 300, completionTokens: 150, totalTokens: 450, count: 3 }` and `records` SHALL contain all three records in insertion order

### Requirement: Usage payload on HTTP and WebSocket chat completion

When `executeChat()` returns a `ChatResult`, both chat transports SHALL surface usage additively: the `POST /api/stories/:series/:name/chat` body SHALL include `usage: TokenUsageRecord | null` alongside `chapter` and `content`, and the WebSocket `chat:done` frame (`WsChatDoneMessage`) SHALL include `readonly usage?: TokenUsageRecord | null`. When no record was appended the field SHALL be explicitly `null`, never omitted, so the frontend can distinguish "unavailable" from "unsupported".

#### Scenario: HTTP response includes usage when available
- **GIVEN** a successful generation with captured usage
- **WHEN** the client receives the HTTP chat response
- **THEN** the JSON body SHALL contain a `usage` field matching the appended record

#### Scenario: WebSocket `chat:done` includes usage when available
- **GIVEN** a successful WebSocket generation with captured usage
- **WHEN** the client receives `chat:done`
- **THEN** the frame SHALL contain `usage: <record>` with all six fields populated

#### Scenario: Usage is null when provider omits it
- **GIVEN** the upstream LLM emits no usage
- **WHEN** the client receives `chat:done` (or the HTTP response)
- **THEN** `usage` SHALL be `null` and no record SHALL exist on disk

### Requirement: Frontend `useUsage` composable and collapsible stats panel

The reader SHALL expose a `useUsage()` composable at `reader-src/src/composables/useUsage.ts` holding per-story `records` and `totals` with `load(series, story)` (calling `GET /api/stories/:series/:name/usage`) and `pushRecord(record)` (local append on `chat:done`). The reading view SHALL render a collapsible "Token usage" panel (e.g. `UsagePanel.vue`) showing cumulative totals and the last chapter's prompt+completion breakdown when collapsed and the 10 most recent records when expanded.

#### Scenario: Panel loads existing usage on story selection
- **WHEN** the user opens a story that has a populated `_usage.json`
- **THEN** the panel SHALL call `load(series, story)` and render cumulative totals matching the server's totals

#### Scenario: Panel updates on `chat:done` with usage
- **GIVEN** the panel is mounted for the current story
- **WHEN** a WebSocket `chat:done` frame arrives with `usage: <record>`
- **THEN** the panel SHALL push the record, the cumulative totals SHALL update, and the "last chapter" summary SHALL reflect the new record without a manual refresh

#### Scenario: Expanded panel lists the most recent records
- **GIVEN** a story with more than 10 records in `_usage.json`
- **WHEN** the user expands the "Token usage" panel
- **THEN** it SHALL show at least the 10 most recent records, each with `chapter`, `promptTokens`, `completionTokens`, `totalTokens`, `model`, and `timestamp`

#### Scenario: Panel handles absent usage gracefully
- **GIVEN** a `chat:done` frame arrives with `usage: null`
- **WHEN** the panel processes the event
- **THEN** the panel SHALL show `—` for that chapter's breakdown and leave the cumulative totals unchanged

#### Scenario: HTTP fallback triggers a refetch
- **GIVEN** the client is using the HTTP fallback path (WebSocket disconnected)
- **WHEN** the HTTP chat response resolves
- **THEN** the composable SHALL call `load(series, story)` to refresh state from the server rather than rely on an in-band message

### Requirement: Optional upstream-billed cost in `TokenUsageRecord`

The `TokenUsageRecord` shape SHALL accept an OPTIONAL `upstreamCostUsd` field of type `number | null`, which when present and non-null SHALL be a finite, non-negative USD amount equal to the provider's authoritative billed cost for the generation; when the upstream reports no usable cost the field SHALL be omitted or `null`.

#### Scenario: Cost is taken only from upstream-reported usage
- **GIVEN** a generation whose upstream reports cost as `usage.cost` on the final SSE chunk (Chat Completions) or `response.usage.cost` on the terminal `response.completed` / `response.incomplete` event (Responses)
- **WHEN** `executeChat()` builds the `TokenUsageRecord`
- **THEN** `upstreamCostUsd` SHALL be copied from that upstream value and SHALL NEVER be synthesised from a client-side price table or any other estimate

#### Scenario: Upstream reports a positive cost

- **GIVEN** the final SSE chunk contains `usage: { prompt_tokens: 11, completion_tokens: 22, total_tokens: 33, cost: 0.0123 }`
- **WHEN** `executeChat()` builds the `TokenUsageRecord`
- **THEN** the record SHALL have `upstreamCostUsd === 0.0123`

#### Scenario: Upstream omits `cost`

- **GIVEN** the final SSE chunk contains `usage: { prompt_tokens: 11, completion_tokens: 22, total_tokens: 33 }` with no `cost` key
- **WHEN** `executeChat()` builds the `TokenUsageRecord`
- **THEN** the record SHALL NOT include `upstreamCostUsd` (the field SHALL be absent or `null`)

#### Scenario: Upstream emits a non-finite or negative `cost`

- **GIVEN** the final SSE chunk contains `usage.cost = -1` or `cost = NaN` or `cost = Infinity` or `cost = "0.01"` (a string)
- **WHEN** `executeChat()` builds the `TokenUsageRecord`
- **THEN** the value SHALL be treated as absent and the record SHALL NOT include `upstreamCostUsd`

#### Scenario: `_usage.json` roundtrip preserves `upstreamCostUsd`

- **GIVEN** a `TokenUsageRecord` with `upstreamCostUsd: 0.005` is appended to `_usage.json`
- **WHEN** `readUsage()` reads the file
- **THEN** the returned record SHALL have `upstreamCostUsd === 0.005`

#### Scenario: `_usage.json` roundtrip tolerates absence of `upstreamCostUsd`

- **GIVEN** a `_usage.json` entry without the `upstreamCostUsd` key
- **WHEN** `readUsage()` parses it
- **THEN** the record SHALL be returned and SHALL NOT have an `upstreamCostUsd` property

### Requirement: Request opts into upstream usage accounting

The LLM request body built by `executeChat()` SHALL include `usage: { include: true }` as a top-level field on every Chat Completions request. Responses-transport requests (see `llm-api-transport`) SHALL NOT carry `usage` or `stream_options`, receiving usage and cost in `response.usage` of the terminal `response.completed` / `response.incomplete` event. This OpenRouter opt-in triggers `usage.cost` emission on the final SSE chunk; backends that do not recognise it ignore it without error.

#### Scenario: Every chat completion request opts in

- **GIVEN** any successful or failed `executeChat()` invocation served by the Chat Completions transport
- **WHEN** the request body is serialised for the upstream `fetch()`
- **THEN** the serialised JSON SHALL contain a top-level `usage` object with `include === true`, alongside `stream_options.include_usage === true`

#### Scenario: Responses requests do not carry the opt-in
- **GIVEN** an `executeChat()` invocation whose upstream attempt uses the Responses transport
- **WHEN** the request body is serialised
- **THEN** the serialised JSON SHALL contain neither a `usage` key nor a `stream_options` key
