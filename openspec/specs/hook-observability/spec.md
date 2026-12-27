# hook-observability Specification

## Purpose
Exposes per-handler observability for the plugin hook system: a `pre-llm-fetch` dispatch site with an observe-only payload, a dispatcher subscription API emitting `handler-start` / `handler-end` events with context snapshots, and plugin-facing plus HTTP introspection surfaces for observing hook activity without logging payloads.

## Requirements

### Requirement: Pre-LLM-fetch hook dispatch site

The engine SHALL dispatch a hook stage named `pre-llm-fetch` from `streamLlmAndPersist()` in `writer/lib/chat-shared.ts` exactly once per generation, after the body is fully built and immediately before the first upstream transport attempt's `fetch(...)`, before any network I/O. A rejecting dispatch or throwing handler SHALL NOT prevent the upstream request, and the single site — all callers funnel through `streamLlmAndPersist()` — SHALL NOT re-dispatch on retry or fallback.

#### Scenario: Dispatch occurs before upstream fetch
- **WHEN** `streamLlmAndPersist()` has built the request body, with handlers able to see the final `messages` array and request parameters, and is about to issue the first upstream transport attempt's `fetch(...)`
- **THEN** the engine SHALL call `hookDispatcher.dispatch("pre-llm-fetch", payload)` and SHALL await the returned promise before issuing the upstream request
- **AND** the upstream URL SHALL be built from `config.LLM_API_BASE_URL` per the `llm-api-transport` capability

#### Scenario: Covers both executeChat and executeContinue
- **WHEN** the user triggers either a chat completion via `executeChat()` or a continue-last-chapter completion via `executeContinue()`
- **THEN** the `pre-llm-fetch` hook SHALL be dispatched exactly once for each call, because both execution paths delegate to `streamLlmAndPersist()` which holds the single dispatch site

#### Scenario: Handler exception does not prevent the fetch
- **WHEN** a `pre-llm-fetch` handler throws an exception
- **THEN** `streamLlmAndPersist()` SHALL continue to the `fetch(...)` call, the upstream request SHALL be issued with the request body byte-identical to the no-handler case, the error SHALL be logged via the existing dispatcher catch-and-log path, and the offending handler entry's `errorCount` SHALL increment by one

#### Scenario: Dispatcher-level rejection does not prevent the fetch
- **WHEN** the awaited `hookDispatcher.dispatch("pre-llm-fetch", payload)` promise itself rejects (e.g., an internal dispatcher bug bubbles past the per-handler catch)
- **THEN** `streamLlmAndPersist()` SHALL catch the rejection, log it once via `log.warn("pre-llm-fetch dispatch failed", { correlationId, error })`, and SHALL still issue the upstream `fetch(...)` with the byte-identical request body

#### Scenario: No handler registered — fetch unchanged
- **WHEN** no plugin has registered a `pre-llm-fetch` handler
- **THEN** the bytes posted upstream SHALL be byte-for-byte identical to the pre-activation behaviour, and dispatch overhead SHALL be limited to the existing `handlers.length === 0` early return in `HookDispatcher.dispatch`

### Requirement: Pre-LLM-fetch payload shape

The `pre-llm-fetch` context object SHALL carry a per-request correlation ID, the final message array, the resolved model name, structured request metadata, the first planned attempt's transport, story/series/name identifiers, the write-mode tag, and an injected `logger`. A TypeScript interface `PreLlmFetchPayload` SHALL be exported from `writer/types.ts` defining these fields, while the dispatcher continues to accept `Record<string, unknown>`.

#### Scenario: Payload fields are present and correct
- **WHEN** a `pre-llm-fetch` handler runs during a normal chat request
- **THEN** `context.correlationId`, `context.messages`, `context.model`, `context.requestMetadata`, `context.transport`, `context.storyDir`, `context.series`, `context.name`, and `context.writeMode.kind` SHALL all be defined and SHALL reflect the values that will be used for the first planned upstream transport attempt's `fetch(...)` call

#### Scenario: TypeScript type is exported
- **WHEN** a plugin module imports `PreLlmFetchPayload` from `writer/types.ts`
- **THEN** the import SHALL succeed and the interface SHALL include the fields listed above

#### Scenario: correlationId is non-empty
- **WHEN** any `pre-llm-fetch` dispatch occurs
- **THEN** `context.correlationId` SHALL be a non-empty string (the UUID minted on entry to `streamLlmAndPersist()`)

#### Scenario: Responses-first payload mirrors the Responses body
- **GIVEN** `LLM_API_MODE` is `auto` with the default `LLM_API_BASE_URL`, an empty fallback cache, and a `write-new-chapter` generation
- **WHEN** a `pre-llm-fetch` handler runs
- **THEN** `context.transport` SHALL be `"responses"`, `context.requestMetadata` SHALL contain `store: false` and SHALL NOT contain `input` or `messages`, and the hook SHALL be dispatched exactly once even if the generation falls back to Chat Completions

#### Scenario: Payload field types match the exported interface
- **WHEN** a `pre-llm-fetch` handler receives a dispatch
- **THEN** `correlationId` SHALL be a non-empty string, `messages` SHALL match the `ChatMessage` interface in `writer/types.ts`, `model` SHALL be the resolved string from `llmConfig.model`, and `requestMetadata` SHALL be a `Readonly<Record<string, unknown>>`
- **AND** `transport` SHALL be `"responses"` or `"chat-completions"`, `storyDir` SHALL be an absolute path, `series` and `name` SHALL be strings, `writeMode` SHALL be a discriminated union whose `kind` is one of `"write-new-chapter"`, `"append-to-existing-chapter"`, `"continue-last-chapter"`, or `"replace-last-chapter"`, and `logger` SHALL be injected by `HookDispatcher`
- **AND** the declared field types SHALL be `"responses" | "chat-completions"` for `transport`, `ChatMessage[]` for `messages`, `{ kind: string }` for `writeMode`, and `playground/` plus `playground/<series>/` paths for `series` and `name`
- **AND** `requestMetadata` SHALL be a structured view of the upstream `sampler/control` knobs that will be sent on the first attempt: every key of that attempt's request body except `requestBody.messages` (Chat Completions) or `input` (Responses)

#### Scenario: Chat Completions requestMetadata mirrors the request body
- **WHEN** the first planned attempt uses the Chat Completions transport
- **THEN** `context.requestMetadata` SHALL contain every key of that attempt's request body except `messages`, including `temperature`, `top_p`, `top_k`, `repetition_penalty`, `frequency_penalty`, `presence_penalty`, `min_p`, `top_a`, `stream`, and `model`, plus `max_completion_tokens` and `reasoning` when configured

#### Scenario: Responses requestMetadata mirrors the Responses body
- **WHEN** the first planned attempt uses the Responses transport
- **THEN** `context.requestMetadata` SHALL contain every key of that attempt's request body except `input`, as defined by the `llm-api-transport` Responses request body, with at minimum `stream` and `model`

### Requirement: Pre-LLM-fetch payload is observe-only

Handlers for `pre-llm-fetch` MAY read any field for observation, but SHALL NOT influence the upstream request. The dispatcher SHALL type `messages` and `requestMetadata` as `Readonly` in `PreLlmFetchPayload` and SHALL enforce this at runtime by dispatching `deepFreeze(structuredClone(...))` copies, so any mutation attempt throws `TypeError` under strict mode. The other context fields SHALL NOT be frozen and SHALL have no effect on the request, and the stage SHALL remain parallel-eligible.

#### Scenario: Handler mutation does not alter the request
- **WHEN** a `pre-llm-fetch` handler executes `context.messages = []` or `context.messages.push({ role: "system", content: "rogue" })`
- **THEN** the bytes posted upstream SHALL be byte-for-byte identical to the no-handler case for that request

#### Scenario: Nested mutation throws under strict mode
- **WHEN** a `pre-llm-fetch` handler executes `context.messages[0].content = "tampered"` or `context.requestMetadata.temperature = 9.9` (nested-property reassignment of a deeply-frozen object)
- **THEN** the assignment SHALL throw a `TypeError` (ES module strict mode) and the bytes posted upstream SHALL remain byte-for-byte identical to the no-handler case. The thrown error SHALL be absorbed by the existing per-handler `try/catch` and SHALL NOT prevent the fetch.

#### Scenario: Non-frozen fields are observational only
- **WHEN** a handler reassigns `context.model`, `context.writeMode`, `context.correlationId`, `context.storyDir`, `context.series`, or `context.name`, or the outer context object itself, on its local view
- **THEN** the bytes posted upstream SHALL remain unchanged because the engine fetches from its locally built `requestBody`, not the dispatched context
- **AND** the dispatcher SHALL provide NO peer-isolation guarantee for those non-frozen fields when handlers run in parallel, so handlers MUST treat the entire stage as observe-only and MUST NOT depend on peer handlers leaving any field untouched
- **AND** the `Readonly` typing and deep freeze SHALL cover both the top-level `array/object` and every nested object

#### Scenario: Stage is parallel-eligible under readOnly contract
- **WHEN** a plugin manifest declares `hooks: [{ stage: "pre-llm-fetch", parallel: true, readOnly: true }]` or a plugin calls `hooks.register("pre-llm-fetch", h, { parallel: true, readOnly: true })`
- **THEN** the dispatcher SHALL register the handler in the parallel bucket (it SHALL NOT coerce `parallel: true` to `false`), and at the next dispatch the handler SHALL be invoked concurrently with other parallel `pre-llm-fetch` handlers
- **AND** the deep-freeze invariant on `messages` and `requestMetadata` SHALL apply equally to parallel handlers — any nested mutation attempt from a parallel handler SHALL throw `TypeError`
- **AND** this SHALL follow the standard `PARALLEL_ALLOWED` + `readOnly: true` rules of the `hook-parallel-dispatch` capability, including registering `{ readOnly: true }` alone and relying on Track B auto-promote, with fan-out via `Promise.allSettled`; the observe-only guarantee SHALL hold in either bucket

#### Scenario: Parallel handler mutation does not affect peer handlers
- **WHEN** two parallel `pre-llm-fetch` handlers are dispatched concurrently and one of them attempts `context.messages.push(...)`
- **THEN** the pushing handler's call SHALL throw `TypeError` (due to the deep-freeze)
- **AND** the second handler SHALL observe the unchanged frozen `messages` array
- **AND** the bytes posted upstream SHALL remain byte-for-byte identical to the no-handler case

### Requirement: HookDispatcher per-handler event subscription API

`HookDispatcher` SHALL expose `subscribeHandlerEvents(cb)` and `unsubscribeHandlerEvents(cb)`, which synchronously add to and remove from an internal `Set` without I/O or dispatch-state side effects. The dispatcher SHALL emit one `handler-start` event before each handler invocation and one `handler-end` event after it returns or throws, invoking every subscriber in order inside its own `try/catch`. With zero subscribers it SHALL skip snapshot construction and fan-out at runtime.

#### Scenario: Subscribe receives both start and end events
- **WHEN** a caller invokes `subscribeHandlerEvents(cb)` then triggers a hook dispatch with one registered handler
- **THEN** `cb` SHALL be invoked exactly twice, first with `event.kind === "handler-start"` and second with `event.kind === "handler-end"`, in that order

#### Scenario: Unsubscribe stops events
- **WHEN** a caller invokes `subscribeHandlerEvents(cb)`, then `unsubscribeHandlerEvents(cb)`, then triggers a dispatch
- **THEN** `cb` SHALL NOT be invoked for that dispatch

#### Scenario: Subscription methods are synchronous and side-effect-free
- **WHEN** a caller invokes `subscribeHandlerEvents(cb: (event: HandlerEvent) => void)` or `unsubscribeHandlerEvents(cb)`
- **THEN** the method SHALL return `void` synchronously, perform no I/O, and leave the dispatcher's per-stage handler arrays and dispatch state unchanged

#### Scenario: Subscription methods expose full HandlerEvent signatures
- **WHEN** the dispatcher's public methods are inspected
- **THEN** they SHALL be declared as `subscribeHandlerEvents(cb: (event: HandlerEvent) => void): void` and `unsubscribeHandlerEvents(cb: (event: HandlerEvent) => void): void`

#### Scenario: Zero subscribers means zero snapshot cost
- **WHEN** `subscribeHandlerEvents` has never been called (or all subscribers have unsubscribed) and a hook dispatch occurs
- **THEN** the dispatcher SHALL NOT invoke `structuredClone` on any context field and SHALL NOT allocate `HandlerEvent` objects
- **AND** the skip SHALL be a runtime check on `subscribers.size === 0`, not a compile-time toggle

#### Scenario: Subscriber error does not break dispatch
- **WHEN** a subscriber callback throws
- **THEN** the dispatcher SHALL log the error once at `warn` level, the hook handler SHALL still run to completion, the remaining subscribers SHALL still be invoked for the same event, and the overall `dispatch()` return value SHALL be unaffected
- **AND** the warning SHALL be rate-limited to at most once per stage per 60 seconds

#### Scenario: Two consecutive subscriber throws auto-unsubscribe
- **WHEN** the same subscriber callback throws on two consecutive event invocations
- **THEN** the dispatcher SHALL remove that callback from the subscriber set after the second throw and SHALL NOT invoke it again

### Requirement: HandlerEvent payload shape and snapshot semantics

Each `HandlerEvent` SHALL be a plain object discriminated by `kind`, carrying `stage`, `plugin`, `priority`, `handlerIndex`, a top-level `correlationId`, and `timestamp`. Start events SHALL provide a deep-cloned allowlisted `ctxBeforeSnapshot` and live `ctxBeforeRefs`; end events SHALL provide `ctxAfterSnapshot`, `ctxAfterRefs`, `reassigned`, an optional stack-free `error`, and `durationMs`. Snapshots SHALL be cloned once per event, and subscribers SHALL fan out in insertion order.

#### Scenario: Event carries common fields and timing
- **WHEN** any handler event is emitted
- **THEN** the discriminated-union type `HandlerEvent` SHALL be exported from `writer/types.ts`, and `kind`, `stage`, `priority`, `handlerIndex` (0-based position in the per-stage handler array), `correlationId`, and `timestamp` from `performance.now()` SHALL be present at the event's top level, never nested inside `ctxBeforeSnapshot` or `ctxAfterSnapshot`
- **AND** `plugin` SHALL be the handler's owning plugin name, or `undefined` only for handlers registered without a plugin name (the test harness case), and `correlationId` SHALL be `undefined` only for stages whose context does not carry one
- **AND** `durationMs` SHALL be the `performance.now()` delta between the paired `handler-start` and `handler-end` events

#### Scenario: HandlerEvent field declarations match the exported interface
- **WHEN** the `HandlerEvent` discriminated-union type is inspected in `writer/types.ts`
- **THEN** the common fields SHALL be declared as `kind: "handler-start" | "handler-end"`, `stage: HookStage`, `plugin: string | undefined`, `priority: number`, `handlerIndex: number`, `correlationId: string | undefined`, and `timestamp: number`
- **AND** `handler-start` SHALL declare `ctxBeforeSnapshot: unknown` and `ctxBeforeRefs: Record<string, unknown>`, whose values are the current live references held by `context[field]` captured before cloning (the dispatcher already extracts `correlationId` on line `251`)
- **AND** `handler-end` SHALL declare `ctxAfterSnapshot: unknown`, `ctxAfterRefs: Record<string, unknown>`, `reassigned: string[]` (sorted names where `ctxAfterRefs[k] !== ctxBeforeRefs[k]`), `error: { message: string; name: string } | undefined`, and `durationMs: number`
- **AND** `correlationId` SHALL be read as `event.correlationId`, never as `event.ctxBeforeSnapshot.correlationId`, and a non-cloneable field's slot SHALL be `{ __snapshotError: <error message string> }`

#### Scenario: Snapshot allowlist per stage
- **WHEN** a `handler-start` event fires for a stage
- **THEN** `ctxBeforeSnapshot` SHALL contain exactly `{ previousContext, rawChapters }` for `prompt-assembly`, exactly `{ messages, model, requestMetadata }` for `pre-llm-fetch`, and `{}` for any other stage

#### Scenario: prompt-assembly start event snapshots previousContext
- **WHEN** a `prompt-assembly` handler is invoked and `subscribeHandlerEvents(cb)` is active
- **THEN** the `handler-start` event SHALL include `ctxBeforeSnapshot.previousContext` deep-equal to the current `context.previousContext` array, and modifying the original array AFTER the event fires SHALL NOT change the snapshot

#### Scenario: Reassignment detection uses pre-clone live refs
- **GIVEN** the dispatcher captured `ctxBeforeRefs.previousContext = <live ref to array A>` before invoking the handler (and before any clone)
- **WHEN** a `prompt-assembly` handler executes `context.previousContext = ["new"]` (reassignment of the slot to a new array B)
- **THEN** the dispatcher re-reads `ctxAfterRefs.previousContext = <live ref to array B>`, observes `ctxAfterRefs.previousContext !== ctxBeforeRefs.previousContext`, and the corresponding `handler-end` event SHALL include `reassigned: ["previousContext"]`
- **AND** `ctxBeforeRefs` SHALL hold raw live references into the dispatcher's context, captured before `structuredClone` runs and retained solely to compute `reassigned`; subscribers SHALL treat it as opaque, use `ctxBeforeSnapshot` for safe inspection, and SHALL NOT mutate the referenced objects

#### Scenario: In-place mutation does not trigger reassigned
- **GIVEN** the dispatcher captured `ctxBeforeRefs.previousContext = <live ref to array A>` before invoking the handler
- **WHEN** a `prompt-assembly` handler executes `context.previousContext[0] = "modified"` or `context.previousContext.push("new")` (in-place mutation of array A; the slot is never reassigned)
- **THEN** `ctxAfterRefs.previousContext` SHALL still strictly equal `ctxBeforeRefs.previousContext` (same array A), the corresponding `handler-end` event SHALL include `reassigned: []`, but `ctxAfterSnapshot.previousContext` SHALL deep-differ from `ctxBeforeSnapshot.previousContext` so subscribers can detect the content change via diff
- **AND** comparing `ctxBeforeSnapshot.previousContext` against `ctxAfterSnapshot.previousContext` by reference is meaningless (they are independent clones); subscribers MUST use `reassigned` as the authoritative reassignment signal

#### Scenario: Handler error attaches error field
- **WHEN** a registered handler throws an exception `new Error("boom")`
- **THEN** the corresponding `handler-end` event SHALL include `error: { message: "boom", name: "Error" }` and `error.message` SHALL NOT contain a stack trace
- **AND** `ctxAfterSnapshot` SHALL still be captured after the throw, recording partial mutations, and `error` SHALL remain absent for handlers that return normally

#### Scenario: handlerIndex demuxes multiple handlers from the same plugin
- **WHEN** plugin X registers two `prompt-assembly` handlers at priorities 50 and 150
- **THEN** the events emitted for each handler SHALL have distinct `handlerIndex` values (0 and 1, sorted by dispatch order) so subscribers can attribute events to the correct handler entry

#### Scenario: correlationId propagates from context
- **WHEN** `pre-llm-fetch` is dispatched with `context.correlationId === "abc-123"`
- **THEN** both the `handler-start` and `handler-end` events for every `pre-llm-fetch` handler invocation under that dispatch SHALL carry `correlationId: "abc-123"`

#### Scenario: Snapshot allowlist for unrecognized stage is empty
- **WHEN** events fire for a handler on stage `post-response` (not in the snapshot allowlist)
- **THEN** `ctxBeforeSnapshot` and `ctxAfterSnapshot` SHALL each equal `{}`, `reassigned` SHALL be `[]`, but the event SHALL still fire with valid `stage`, `plugin`, `priority`, `handlerIndex`, `correlationId`, and `durationMs` fields

### Requirement: Per-handler events fire for serial and parallel buckets

The per-handler event API SHALL emit events for handlers in both the serial and parallel buckets. Event order MAY interleave when the parallel bucket has more than one handler, but each handler's `handler-start` SHALL strictly precede its own `handler-end`. For parallel handlers the dispatcher SHALL snapshot `ctxBeforeRefs` from the Proxy-wrapped context view, so `reassigned` is expected to be empty under the read-only contract.

#### Scenario: Serial handlers emit ordered events
- **WHEN** three serial handlers are registered for `prompt-assembly` at priorities 50, 100, 200
- **THEN** the dispatcher SHALL emit events in the order `start(50), end(50), start(100), end(100), start(200), end(200)`

#### Scenario: Parallel handlers may interleave but pair correctly
- **WHEN** two parallel handlers are registered for `response-stream` and a chunk dispatch occurs
- **THEN** each handler's `handler-end` SHALL be preceded by its own `handler-start` (the two pairs may interleave in any order, but pair ordering is preserved)
- **AND** a non-empty `reassigned` from a parallel handler SHALL indicate a contract violation already logged by the existing `HOOK_DEBUG` warning path

### Requirement: Plugin-facing subscription API

`PluginHooks` (exposed via `PluginRegisterContext.hooks`) SHALL include optional `onHandlerStart?(cb)` and `onHandlerEnd?(cb)` methods that forward to `HookDispatcher.subscribeHandlerEvents`, filtering events to the matching `kind`, and SHALL return an unsubscribe function. The methods SHALL be typed optional so plugins can feature-detect them, while the engine always provides them. Events SHALL carry the target handler's `plugin` field, never the subscribing plugin's name.

#### Scenario: Plugin subscribes via PluginHooks
- **WHEN** a plugin's `register(ctx)` calls `const off = ctx.hooks.onHandlerStart!((ev) => { /* ... */ })` and then triggers a dispatch
- **THEN** the callback SHALL be invoked once per `handler-start` event for every stage

#### Scenario: Unsubscribe function works
- **WHEN** a plugin calls `const off = ctx.hooks.onHandlerStart!(cb)` then `off()` and triggers a dispatch
- **THEN** `cb` SHALL NOT be invoked

#### Scenario: Feature detection
- **WHEN** a plugin checks `typeof ctx.hooks.onHandlerStart === "function"` against an engine that has shipped this capability
- **THEN** the check SHALL evaluate to `true`

#### Scenario: Subscribers see the target handler's plugin name
- **WHEN** plugin A subscribes via `ctx.hooks.onHandlerStart!(cb)` with the callback typed `(event: HandlerEvent & { kind: "handler-start" }) => void` and a handler owned by plugin B runs
- **THEN** the event delivered to `cb` SHALL carry `plugin: "B"`, and the originating plugin name `"A"` SHALL NOT be bound onto the event

#### Scenario: Plugin-facing methods declare typed callbacks
- **WHEN** the `PluginHooks` interface is inspected
- **THEN** it SHALL declare `onHandlerStart?(cb: (event: HandlerEvent & { kind: "handler-start" }) => void): () => void` and `onHandlerEnd?(cb: (event: HandlerEvent & { kind: "handler-end" }) => void): () => void`

### Requirement: New observability surfaces SHALL NOT introduce logging of payloads

This SHALL scope only to the new `pre-llm-fetch` dispatch site and per-handler event code, not to pre-existing statements such as `llmLog.info("LLM request", ...)`. The new dispatch site SHALL NOT add any `log.*` call containing `messages`, `requestMetadata`, or other snapshot-allowlist fields; only an aggregated debug line with handler count and latency MAY be emitted. Event fan-out SHALL NOT mirror `HandlerEvent` payloads to logs, and existing aggregated logs SHALL keep only prior fields.

#### Scenario: New pre-llm-fetch dispatch site does not log payloads
- **WHEN** the new `pre-llm-fetch` dispatch is added to `streamLlmAndPersist`
- **THEN** no new `log.info`/`log.debug`/`log.warn`/`log.error` call referencing `messages`, `requestMetadata`, or the dispatched context SHALL be introduced by this change (pre-existing `llmLog.info("LLM request", ...)` is unrelated to this change and remains untouched)
- **AND** only an aggregated debug line with handler count and latency, matching existing dispatch debug logs, MAY be emitted
- **AND** the pre-existing `llmLog.info("LLM request", { ..., messages, ... })` statement in `writer/lib/chat-shared.ts` SHALL remain untouched and out of scope for this change

#### Scenario: Dispatcher does not auto-log HandlerEvent payloads
- **WHEN** a plugin subscribes via `ctx.hooks.onHandlerStart` / `onHandlerEnd` and dispatches occur
- **THEN** the dispatcher SHALL fan events out to the subscriber callback only, SHALL NOT emit any `log.*` entry containing `ctxBeforeSnapshot`, `ctxAfterSnapshot`, `ctxBeforeRefs`, `ctxAfterRefs`, or `error.message` from the event, and SHALL NOT raise the verbosity of any existing aggregated log statement
- **AND** existing dispatch-level aggregated logs (e.g., `log.debug("Hook dispatch completed", ...)`) SHALL continue to emit only their pre-existing fields (`stage`, counts, `latencyMs`), never snapshot data
- **AND** subscribers SHALL be responsible for their own retention and redaction, because the new engine surface is observe-only

### Requirement: Non-cloneable snapshot fields use sentinel
Each allowlist field in `ctxBeforeSnapshot` / `ctxAfterSnapshot` SHALL be cloned independently. If `structuredClone` throws for one field (e.g. a function, a `WeakRef`, or a non-cloneable host object), that field's slot SHALL be set to `{ __snapshotError: <message> }` using the thrown error's `message` (or `String(err)` fallback), while all other fields SHALL still be cloned and the event SHALL still be emitted. The dispatch SHALL NOT throw.

#### Scenario: One field non-cloneable, others succeed
- **GIVEN** a `prompt-assembly` handler runs with `context.previousContext = [{ note: "ok" }]` and `context.rawChapters = () => "function"` (a non-cloneable function)
- **WHEN** a subscriber is active and the dispatcher snapshots before invoking the handler
- **THEN** `ctxBeforeSnapshot.previousContext` SHALL be a normal deep clone of the array, `ctxBeforeSnapshot.rawChapters` SHALL be `{ __snapshotError: <message> }`, and the handler SHALL still execute to completion

### Requirement: Observer-subscriber introspection surface
`subscribeHandlerEvents(cb, opts?)` SHALL accept optional `{ plugin?, kind? }` metadata exposed through `getHandlerEventSubscribers()`, which maps plugin names to deduped, sorted kind arrays, grouping untagged subscribers under `"<anonymous>"` and reporting both kinds when `kind` is omitted. `PluginManager` wrappers SHALL tag subscriptions with the loaded plugin name and kind, and the result SHALL surface as `observerSubscribers` in `GET /api/_debug/hooks` and `/api/plugin-introspection/hooks`.

#### Scenario: Plugin name and kind appear in introspection
- **GIVEN** a plugin named `watcher` whose `register()` calls both `ctx.hooks.onHandlerStart!(fn)` and `ctx.hooks.onHandlerEnd!(fn)`
- **WHEN** the operator queries `GET /api/_debug/hooks` or invokes `dispatcher.getHandlerEventSubscribers()`
- **THEN** the response payload SHALL include `observerSubscribers["watcher"]` deep-equal to `["handler-end", "handler-start"]`

#### Scenario: Anonymous subscribers grouped under "<anonymous>"
- **GIVEN** a test harness calls `dispatcher.subscribeHandlerEvents(cb)` without an `opts` argument
- **WHEN** `dispatcher.getHandlerEventSubscribers()` is invoked
- **THEN** the returned record SHALL include the key `"<anonymous>"` with value `["handler-end", "handler-start"]`

#### Scenario: Introspection declarations and manager tagging
- **WHEN** the dispatcher's introspection API is inspected
- **THEN** it SHALL declare `subscribeHandlerEvents(cb, opts?: { plugin?: string; kind?: "handler-start" | "handler-end" })` and `getHandlerEventSubscribers(): Record<string, Array<"handler-start" | "handler-end">>`
- **AND** the `PluginManager` wrappers SHALL tag each underlying subscription with `{ plugin: <loaded plugin name>, kind: "handler-start" | "handler-end" }`, and the result SHALL be surfaced by `buildIntrospectionDump`
