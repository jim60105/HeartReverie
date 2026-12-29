# Hook Parallel Dispatch

## Purpose

Opt-in parallel dispatch of hook handlers within a single stage, gated by per-handler declarations, with serial-first ordering, concurrency caps, dependency DAG, debug endpoints, and Track B default-on rule for readOnly handlers.

## Requirements

### Requirement: Two-bucket serial-first dispatch algorithm

`HookDispatcher.dispatch(stage, context)` SHALL split a stage's handlers by effective `parallel` flag, run the serial bucket first in priority-ascending order awaiting each handler, then run the parallel bucket via `Promise.allSettled` under the concurrency cap and `dependsOn` order, returning the same `context` reference. `response-stream` SHALL launch its parallel bucket without awaiting it; other stages await it. An empty parallel bucket SHALL behave exactly like the legacy sequential loop.

#### Scenario: Serial bucket runs to completion before parallel bucket starts

- **GIVEN** stage `post-response` has three serial handlers with priorities 50, 100, 150 and two parallel handlers with priorities 10 and 200
- **WHEN** `dispatch("post-response", ctx)` is invoked
- **THEN** the serial handlers SHALL run in order 50 → 100 → 150 to completion before either parallel handler starts
- **AND** the two parallel handlers SHALL both start AFTER the serial handler at priority 150 has settled, regardless of their own priority values

#### Scenario: Parallel handler with low priority does not preempt serial handler with high priority

- **GIVEN** stage `prompt-assembly` has one serial handler at priority 150 and one parallel handler at priority 10
- **WHEN** `dispatch("prompt-assembly", ctx)` is invoked
- **THEN** the serial handler SHALL start first and run to completion
- **AND** the parallel handler SHALL only start AFTER the serial handler has settled

#### Scenario: Empty parallel bucket preserves legacy behaviour

- **GIVEN** a stage whose handlers are all `parallel: false` (or whose plugins declare no `hooks[]` at all)
- **WHEN** `dispatch(stage, ctx)` is invoked
- **THEN** the dispatcher SHALL execute the handlers in priority-ascending order with sequential `await`
- **AND** SHALL NOT construct any Proxy view or call `Promise.allSettled`
- **AND** the returned context SHALL be the same reference passed in, with the same set of own properties as today's implementation

#### Scenario: response-stream dispatch returns before parallel bucket settles (no back-pressure)

- **GIVEN** a `response-stream` parallel handler whose body deliberately blocks for 200 ms (`await new Promise(r => setTimeout(r, 200))`)
- **AND** the engine's per-chunk dispatch point at `writer/lib/chat-shared.ts` awaits `dispatch("response-stream", ctx)` before forwarding the chunk
- **WHEN** the LLM stream delivers one content delta
- **THEN** the `await dispatch(...)` SHALL resolve within milliseconds of the serial bucket completing (well before the 200 ms parallel handler settles)
- **AND** the engine SHALL forward the chunk to the chapter file / `onDelta` callback without waiting for the parallel handler
- **AND** when the parallel handler eventually settles, the dispatcher SHALL still update the ring buffer and emit any rejection log normally
- **AND** the dispatcher SHALL retain the parallel-bucket promise internally so rejections, ring-buffer updates, and sliding-window timing still occur on settlement
- **AND** for ring-buffer and SSE accounting, this dispatch's completion SHALL be recorded when it returns to the caller, not when the parallel bucket settles

#### Scenario: response-stream non-back-pressure is per-chunk (next chunk not blocked by prior chunk's parallel handler)

- **GIVEN** the same blocking 200 ms parallel handler is registered on `response-stream`
- **WHEN** the LLM stream delivers two content deltas in rapid succession
- **THEN** the second `dispatch("response-stream", ctx)` call SHALL start (and return) without waiting for the first chunk's parallel handler to settle
- **AND** both chunks SHALL be forwarded to the engine's downstream pipeline before the first parallel handler resolves

#### Scenario: SSE dispatchPhase reflects parallel scheduling

- **GIVEN** a stage with at least one handler whose effective `parallel` is `true`
- **WHEN** its dispatch completes
- **THEN** the emitted `dispatchPhase` SHALL be `"mixed"`
- **AND** for a `response-stream` dispatch that launched no parallel handler, the emitted phase SHALL be `"serial"`

#### Scenario: bucket predicates and the response-stream launch expression

- **GIVEN** a dispatch whose stage is `response-stream`
- **WHEN** the dispatcher partitions handlers and launches the parallel bucket
- **THEN** `serial[]` SHALL hold entries with effective `parallel !== true` and `parallel[]` entries with effective `parallel === true`
- **AND** when `stage === "response-stream"`, the launch SHALL call `Promise.allSettled(parallelHandlers.map(...))` and return without awaiting that promise

### Requirement: Parallel context view via Proxy with per-handler logger

For every parallel handler, `HookDispatcher` SHALL pass a `Proxy(context)` view: `logger` resolves to a per-handler logger derived from the entry's `baseLogger` and the dispatch `correlationId` and is immutable, while every other key falls through to `Reflect`. Serial handlers SHALL receive the shared base context with `logger` mutated in place. Under `HOOK_DEBUG=1`, a parallel write SHALL additionally emit `log.warn` with `{ plugin, stage, mutatedKey, dispatchPhase: "parallel" }`.

#### Scenario: Parallel handlers each receive their own logger via Proxy

- **GIVEN** two parallel handlers from plugins `plugin-a` and `plugin-b` registered for the same stage
- **WHEN** both handlers read `context.logger.info("...")`
- **THEN** each handler's log entry SHALL be tagged with its own plugin name (the Proxy returns a per-handler logger keyed by entry identity)
- **AND** assigning `context.logger` inside a parallel handler SHALL be silently ignored (the slot is immutable through the Proxy)
- **AND** writes to any other key SHALL pass through to the base object in production, with the `HOOK_DEBUG=1` warning added only as an advisory signal

#### Scenario: Serial mutator regression — `preContent` write survives dispatch

- **GIVEN** a serial handler registered for stage `pre-write` that assigns `context.preContent = "<user_message>hi</user_message>"`
- **WHEN** `dispatch("pre-write", ctx)` returns
- **THEN** the returned `ctx.preContent` SHALL equal `"<user_message>hi</user_message>"`
- **AND** the engine reading `preWriteCtx.preContent` immediately after dispatch SHALL observe that value (no Proxy or prototype-chain has hidden the write on a derived object)
- **AND** the serial handler SHALL have received the same base context object that the caller passed in

#### Scenario: HOOK_DEBUG detects parallel handler write violation

- **GIVEN** `HOOK_DEBUG=1` is set in the environment
- **AND** a parallel handler from plugin `bad-actor` writes `context.foo = 1` despite having declared `readOnly: true`
- **WHEN** the parallel pass executes
- **THEN** the dispatcher SHALL emit a single `log.warn` with `plugin: "bad-actor"`, `stage`, `mutatedKey: "foo"`, and `dispatchPhase: "parallel"`
- **AND** the dispatch SHALL still complete successfully (no rethrow, no crash)

#### Scenario: Proxy traps implement the exact read and write semantics

- **GIVEN** a parallel handler receives the `Proxy(context)` view
- **WHEN** it reads and writes context keys
- **THEN** `get(target, "logger")` SHALL return the per-handler logger, while `get(target, otherKey)` SHALL fall through via `Reflect.get(target, otherKey)`
- **AND** `set(target, "logger", _)` SHALL be a no-op returning `true`, while `set(target, otherKey, value)` SHALL pass through via `Reflect.set(target, otherKey, value)`
- **AND** under `HOOK_DEBUG=1` that write SHALL additionally emit the readOnly-violation warning

#### Scenario: serial mutators such as user-message and context-compaction remain visible

- **GIVEN** serial handlers `user-message` (writing `context.preContent`) and `context-compaction` (mutating `context.previousContext` in place)
- **WHEN** `dispatch()` returns to the engine
- **THEN** those mutations SHALL be visible on the same shared base context object
- **AND** no `Proxy` or derived object SHALL have intercepted them

### Requirement: `readOnly:true` contract for parallel entries

A manifest `hooks[]` entry MAY declare `parallel: true` ONLY together with `readOnly: true`. For `prompt-assembly` and `post-response`, a missing or false `readOnly` SHALL coerce `parallel` to `false` with `log.warn` `parallel:true requires readOnly:true`; for `response-stream` it SHALL be rejected. Parallel handlers SHALL NOT write any top-level `context` field, including in-place mutation; enforcement is best-effort, with the manifest declaration as primary guarantee.

#### Scenario: parallel:true without readOnly:true on post-response is coerced

- **WHEN** a manifest declares `hooks: [{ stage: "post-response", parallel: true }]` (no `readOnly`)
- **THEN** the validator SHALL emit a `log.warn` containing the literal phrase `parallel:true requires readOnly:true`
- **AND** the handler entry SHALL be registered with `parallel: false`

#### Scenario: parallel:true with readOnly:true on post-response is accepted

- **WHEN** a manifest declares `hooks: [{ stage: "post-response", parallel: true, readOnly: true }]`
- **THEN** the validator SHALL accept the entry without coercion
- **AND** the resulting handler entry SHALL be placed in the parallel bucket at dispatch time

### Requirement: Response-stream allow_with_readOnly gate

`response-stream` MAY accept `parallel: true` only with `readOnly: true`; otherwise the validator SHALL reject it with `log.error` `response-stream + parallel:true requires readOnly:true` and register the handler as `parallel: false` so the plugin still loads. Accepted entries SHALL fan out per chunk without blocking the next chunk or the forward pipeline. The dispatcher SHALL track a sliding 50-chunk average and warn once per crossing above 5 ms.

#### Scenario: response-stream + parallel:true + readOnly:true is accepted with per-chunk fan-out

- **GIVEN** a plugin declares `hooks: [{ stage: "response-stream", parallel: true, readOnly: true }]` with two parallel handlers (a metrics counter and a log accumulator)
- **WHEN** the LLM stream delivers two consecutive content deltas
- **THEN** the dispatcher SHALL invoke the two parallel handlers concurrently within each chunk (observed by overlapping start timestamps)
- **AND** the second chunk's dispatch SHALL start without waiting for the first chunk's parallel handlers to settle

#### Scenario: response-stream + parallel:true + missing readOnly is rejected

- **GIVEN** a plugin declares `hooks: [{ stage: "response-stream", parallel: true }]` (no `readOnly`)
- **WHEN** the plugin manager validates the manifest
- **THEN** the validator SHALL emit `log.error` containing the literal phrase `response-stream + parallel:true requires readOnly:true`
- **AND** the resulting handler entry SHALL be registered with `parallel: false`
- **AND** the plugin SHALL still load (the declaration is dropped, not the plugin)

#### Scenario: response-stream slow parallel handler triggers soft warn

- **GIVEN** an accepted parallel `response-stream` handler whose average wall-time over the last 50 chunks exceeds 5 ms
- **WHEN** the dispatcher updates the sliding window after the 50th sample crossing the threshold
- **THEN** the dispatcher SHALL emit a single `log.warn { plugin, stage: "response-stream", avgMs, samples }`
- **AND** subsequent dispatches SHALL continue normally (the warn is advisory, not blocking)

### Requirement: Parallel error isolation via Promise.allSettled

The dispatcher SHALL collect parallel results with `Promise.allSettled`; for each rejection it SHALL emit `log.error` with `{ stage, plugin, dispatchPhase: "parallel", error: { message, stack } }`, increment the handler's `errorCount`, and SHALL NOT rethrow. One failure SHALL NOT stop other handlers or later dispatches. Serial handlers SHALL keep the existing per-handler try/catch, with `log.error` extended by `dispatchPhase: "serial"`.

#### Scenario: One rejected parallel handler does not stop the others

- **GIVEN** five parallel handlers registered for `post-response`, of which two are programmed to throw
- **WHEN** the parallel pass executes
- **THEN** all five handlers SHALL run to settlement
- **AND** the dispatcher SHALL emit exactly two `log.error` entries, each with `dispatchPhase: "parallel"` and the throwing plugin's name
- **AND** the dispatch promise SHALL resolve (no thrown exception out of `dispatch()`)

#### Scenario: response-stream bookkeeping happens after dispatch returns

- **GIVEN** a `response-stream` dispatch whose parallel bucket has not yet settled
- **WHEN** `dispatch()` has already returned to the caller
- **THEN** rejection logging, `errorCount` increments, ring-buffer updates, and sliding-window updates SHALL occur asynchronously when the bucket settles
- **AND** none of these bookkeeping operations SHALL block engine forward progress

#### Scenario: Serial handler failure is logged with the serial phase

- **WHEN** a serial handler throws during dispatch
- **THEN** the dispatcher SHALL log the error with `dispatchPhase: "serial"`
- **AND** the remaining handlers SHALL still run

#### Scenario: rejection accounting uses allSettled status and the per-handler counter

- **WHEN** a parallel handler rejects
- **THEN** the dispatcher SHALL detect it via `status === "rejected"` on the `Promise.allSettled` result
- **AND** it SHALL increment the matching `HandlerEntry.errorCount`

### Requirement: Parallel opt-in and Track B default-on

The dispatcher SHALL derive each entry's effective `parallel` flag: explicit `true` stays parallel after the allowlist and readOnly gates; explicit `false` stays serial; `undefined` with `readOnly: true` defaults to parallel in the stages of the allowlist (Track B) with a `log.debug`; `undefined` without `readOnly: true`, or no `hooks[]`, is serial. For a plugin, these values SHALL come only from its manifest.

#### Scenario: readOnly:true without parallel is treated as parallel by default

- **GIVEN** a manifest declares `hooks: [{ stage: "post-response", readOnly: true }]` (no explicit `parallel`)
- **WHEN** the plugin's handler is dispatched
- **THEN** the handler SHALL run in the parallel bucket
- **AND** the validator SHALL have emitted at most one `log.debug` (not `log.warn`) recording the auto-promotion

#### Scenario: Explicit parallel:false opts out of Track B default-on

- **GIVEN** a manifest declares `hooks: [{ stage: "post-response", readOnly: true, parallel: false }]`
- **WHEN** the plugin's handler is dispatched
- **THEN** the handler SHALL run in the serial bucket

#### Scenario: Plugin without hooks[] is unaffected by Track B

- **GIVEN** a plugin whose `plugin.json` does NOT declare a `hooks` array at all
- **WHEN** the plugin registers a `post-response` handler
- **THEN** the handler SHALL run in the serial bucket regardless of its actual read/write behaviour
- **AND** the dispatch outcome SHALL be byte-identical to the legacy implementation

#### Scenario: Per-handler register() options follow the same evaluation rules

- **GIVEN** a plugin without `hooks` in its manifest calls `hooks.register("post-response", h, { parallel: true, readOnly: true })`
- **WHEN** the handler is dispatched
- **THEN** it SHALL run in the serial bucket, because both options have no effect
- **AND** a caller of `HookDispatcher.register()` inside the core SHALL be able to set both, under the rules of this requirement

#### Scenario: effective parallel flag evaluation matrix

- **WHEN** the effective flag for an entry is computed
- **THEN** `parallel === true` SHALL yield `parallel = true` after the allowlist and readOnly gates, while `parallel === false` SHALL yield `parallel = false`
- **AND** `parallel === undefined` with `readOnly === true` SHALL yield Track B parallel in the stages of the allowlist, while `parallel === undefined` with `readOnly !== true` SHALL yield `parallel = false`
- **AND** the options that a plugin passes to `register()` SHALL NOT change the flag, as `plugin-core` describes

### Requirement: Concurrency cap for parallel bucket

A manifest entry MAY declare `concurrency: integer (>= 1)`; non-integer or `< 1` values SHALL be coerced to `undefined` with `log.warn`. Effective concurrency SHALL be unbounded when no parallel entry declares it, otherwise `Math.min(...)` over declared values only. A finite cap SHALL chunk each topological layer into sequential `Promise.allSettled` chunks of size N, and every chunk of a layer SHALL settle before the next layer starts.

#### Scenario: concurrency:1 collapses parallel bucket to sequential

- **GIVEN** four parallel entries with `concurrency: 1` declared on at least one
- **WHEN** the parallel pass runs
- **THEN** the four handlers SHALL execute one-at-a-time (each `Promise.allSettled` chunk contains exactly one handler)
- **AND** the observed wall-time SHALL approximate the sum of individual durations (within bench tolerance)

#### Scenario: concurrency:N chunks the bucket

- **GIVEN** four parallel entries with effective `concurrency: 2`
- **WHEN** the parallel pass runs
- **THEN** the dispatcher SHALL execute two `Promise.allSettled` chunks of two handlers each, sequentially
- **AND** the wall-time SHALL approximate `2 × max(handlerDuration)` for uniform handlers

#### Scenario: Non-integer concurrency is coerced to undefined

- **GIVEN** a manifest entry declares `concurrency: 0` (or `-3`, or `"two"`, or `1.5`)
- **WHEN** the validator processes the entry
- **THEN** the entry's `concurrency` SHALL be coerced to `undefined`
- **AND** a `log.warn` SHALL be emitted naming the plugin, stage, and rejected value

#### Scenario: Dependency edge forces a barrier even when chunk would fit both

- **GIVEN** two parallel entries on the same stage: plugin `a` declares `dependsOn: ["b"]`, plugin `b` has no `dependsOn`, and the effective `concurrency` is `2`
- **WHEN** the parallel pass runs
- **THEN** the dispatcher SHALL place `b` in topological layer 0 and `a` in layer 1
- **AND** plugin `b`'s handler SHALL fully settle BEFORE plugin `a`'s handler starts, even though `concurrency: 2` would numerically allow both to share a single chunk
- **AND** the parallel pass SHALL execute as two sequential chunks (layer 0 with `{b}`, then layer 1 with `{a}`), NOT as one chunk containing `{a, b}` together

#### Scenario: chunk sizing follows ceil(M/N) per layer

- **GIVEN** a topological layer with `M` entries and effective concurrency `N`
- **WHEN** the dispatcher chunks the layer
- **THEN** the layer `produces` `ceil(M/N)` sequential chunks, `, each chunk being a` `Promise.allSettled` whose settlement is awaited before the next chunk begins
- **AND** a non-integer or non-positive declaration such as `0` or `<1` SHALL be coerced to `undefined` with a `log.warn`

### Requirement: Registration-time throttle warning for concurrency

At `register()` time the dispatcher SHALL emit one advisory `log.warn` via the registering plugin's `baseLogger` (or the module logger) when a new parallel registration introduces a finite-vs-unbounded or lower-finite concurrency mismatch on its stage, naming the throttling plugin, its value, and the slowed peers. It SHALL be informational only, O(handlers per stage) with no I/O, and deduped per process.

#### Scenario: Throttle warning fires when a capped handler joins an unbounded bucket

- **GIVEN** plugin `obs-a` is already registered for `prompt-assembly` with `{ parallel: true, readOnly: true }` (no `concurrency` declared)
- **WHEN** plugin `obs-b` registers for `prompt-assembly` with `{ parallel: true, readOnly: true, concurrency: 1 }`
- **THEN** the dispatcher SHALL emit a single `log.warn` whose payload identifies plugin `obs-b` as the throttling plugin, the declared `concurrency` value `1`, the stage `prompt-assembly`, and plugin `obs-a` as the unbounded peer that will be slowed
- **AND** the warning text SHALL state that plugin `obs-b`'s `concurrency` will throttle the entire `prompt-assembly` parallel bucket
- **AND** the dispatch behaviour for that stage SHALL be unchanged from the case where the warning was not emitted (effective concurrency remains `1` per the `Math.min(...)` rule)

#### Scenario: Throttle warning fires when an unbounded handler joins a capped bucket

- **GIVEN** plugin `obs-a` is already registered for `prompt-assembly` with `{ parallel: true, readOnly: true, concurrency: 1 }`
- **WHEN** plugin `obs-b` registers for `prompt-assembly` with `{ parallel: true, readOnly: true }` (no `concurrency` declared)
- **THEN** the dispatcher SHALL emit a single `log.warn` whose payload identifies plugin `obs-a` as the throttling plugin (with `concurrency: 1`), plugin `obs-b` as the unbounded handler being slowed, and the stage `prompt-assembly`
- **AND** the dispatch behaviour for that stage SHALL be unchanged

#### Scenario: Throttle warning fires when a lower finite concurrency joins a higher finite bucket

- **GIVEN** plugin `obs-a` is already registered for `prompt-assembly` with `{ parallel: true, readOnly: true, concurrency: 5 }`
- **WHEN** plugin `obs-b` registers for `prompt-assembly` with `{ parallel: true, readOnly: true, concurrency: 1 }`
- **THEN** the dispatcher SHALL emit a single `log.warn` whose payload identifies plugin `obs-b` as the throttling plugin (declared `concurrency: 1`), plugin `obs-a` (declared `concurrency: 5`) as the peer that will be slowed, and the stage `prompt-assembly`
- **AND** the warning text SHALL state that plugin `obs-b`'s `concurrency` will throttle the entire `prompt-assembly` parallel bucket
- **AND** the effective concurrency for the bucket SHALL be `1` per the `Math.min(...)` rule, and dispatch behaviour SHALL be unchanged from the case where the warning was not emitted

#### Scenario: No throttle warning when all parallel handlers share the same concurrency profile

- **GIVEN** two parallel handlers on `prompt-assembly`, both declaring `concurrency: 2`
- **WHEN** the second handler is registered
- **THEN** the dispatcher SHALL NOT emit a throttle warning (the bucket is homogeneous — every parallel handler declared the same finite cap, so there is no mismatch)
- **AND** the check SHALL inspect only in-memory handlers of the same stage, with no I/O, and SHALL fire only when the new registration itself introduces a mismatch pair

#### Scenario: No throttle warning when all parallel handlers omit concurrency

- **GIVEN** two parallel handlers on `prompt-assembly`, neither declaring `concurrency`
- **WHEN** the second handler is registered
- **THEN** the dispatcher SHALL NOT emit a throttle warning (the bucket runs unbounded; there is no cap to surface)

#### Scenario: Serial-bucket handlers are ignored by the throttle warning check

- **GIVEN** a serial handler is registered on `prompt-assembly` with no `concurrency` field
- **WHEN** a parallel handler with `concurrency: 1` is subsequently registered for the same stage
- **THEN** the dispatcher SHALL NOT cite the serial handler in the throttle warning payload (the serial handler does not participate in the parallel bucket and is not subject to the cap)
- **AND** if the serial handler is the only other handler on the stage, the dispatcher SHALL NOT emit any throttle warning at all

#### Scenario: Throttle warning is deduped across plugin reloads

- **GIVEN** plugin `obs-a` is registered on `prompt-assembly` with `{ parallel: true, readOnly: true }` and plugin `obs-b` is then registered with `{ parallel: true, readOnly: true, concurrency: 1 }`, causing one throttle warning to be emitted for plugin `obs-b`
- **WHEN** the plugin manager re-registers `obs-b` (e.g., during an `auto-reload` cycle) with the same `{ parallel: true, readOnly: true, concurrency: 1 }` declaration
- **THEN** the dispatcher SHALL NOT emit a second throttle warning for that registration (the `${stage}::${plugin}::${concurrency}` tuple is already in the module-scoped suppression set)
- **AND** if the process restarts and `obs-b` re-registers with the same declaration, the warning SHALL fire again exactly once (the suppression set lives only as long as the process)
- **AND** if `obs-b` changes its declared `concurrency` value (e.g., to `2`), the warning SHALL fire again on the next registration because the tuple is now distinct
- **AND** the dispatcher module SHALL export a `/** @internal */`-marked test-only reset helper that clears the suppression set

#### Scenario: mismatch pairs and the dedupe tuple definition

- **GIVEN** a bucket containing at least one pair of entries `(x, y)` whose concurrency declarations differ
- **WHEN** a candidate warning is evaluated
- **THEN** the dedupe key SHALL be `${stage}::${registering-plugin}::${declared-concurrency ?? "none"}`, where `registering-plugin` is the plugin whose `register()` call triggered the warning and `declared-concurrency` is that plugin's declared value or the literal `"none"` when omitted
- **AND** the tuple SHALL be computed and checked before emission, and inserted only when not yet present in the module-scoped suppression set

### Requirement: DependsOn DAG ordering

A manifest entry MAY declare `dependsOn: string[]` naming plugins (cross-plugin references are permitted within a stage). After plugins load, the manager SHALL build a per-stage `(stage, plugin)` graph; on a cycle or a name that registered no handler for that stage it SHALL `log.error` and the dispatcher SHALL ignore ALL `dependsOn` declarations on that stage, using priority-ascending only. Acyclic graphs SHALL dispatch in topological layers, priority second and edges as hard barriers.

#### Scenario: A depends on B — B runs first

- **GIVEN** two parallel entries: plugin `a` declaring `dependsOn: ["b"]` and plugin `b` with no `dependsOn`, both on stage `post-response`
- **WHEN** the parallel pass runs
- **THEN** plugin `b`'s handler SHALL start AND settle before plugin `a`'s handler starts

#### Scenario: Cycle triggers stage-wide priority-only fallback

- **GIVEN** plugin `a` declares `dependsOn: ["b"]`, plugin `b` declares `dependsOn: ["a"]`, and plugin `c` declares `dependsOn: ["a"]`, all on the same stage
- **WHEN** the plugin manager finalises the dependency graph
- **THEN** the manager SHALL emit `log.error` identifying the cycle
- **AND** **every** `dependsOn` declaration for that stage (including `c`'s, which is not itself part of the cycle) SHALL be ignored
- **AND** the parallel bucket for that stage SHALL run in priority-asc order only (no topological layering)
- **AND** the affected entries SHALL still register with their `parallel` / `readOnly` flags retained

#### Scenario: Unknown dependsOn name triggers stage-wide priority-only fallback

- **GIVEN** plugin `a` declares `dependsOn: ["ghost"]` where no plugin named `ghost` registered a handler for the same stage, and plugin `c` on the same stage declares a perfectly valid `dependsOn: ["b"]`
- **WHEN** the plugin manager finalises the dependency graph
- **THEN** the manager SHALL emit `log.error` identifying plugin `a` and the unknown name `ghost`
- **AND** **every** `dependsOn` declaration for that stage (including the well-formed `c → b` edge) SHALL be ignored
- **AND** the parallel bucket for that stage SHALL run in priority-asc order only
- **AND** all affected entries SHALL retain their `parallel` / `readOnly` flags

### Requirement: Debug endpoints `/api/_debug/hooks` and `/api/_debug/hooks/stream`

The server SHALL expose `GET /api/_debug/hooks`, a JSON aggregate over the most recent N=200 dispatches from an in-memory ring buffer (`perStage`, `perPlugin`, `windowSize`), and `GET /api/_debug/hooks/stream`, an SSE endpoint emitting one event per `dispatch()` completion. Both SHALL use the existing `X-Passphrase` middleware, and their payload keys SHALL be the canonical upstream for the A8 prompt-debugger, changed only additively.

#### Scenario: Aggregate endpoint requires passphrase

- **GIVEN** the server is running with `X-Passphrase: secret` configured
- **WHEN** a client sends `GET /api/_debug/hooks` without the header
- **THEN** the server SHALL respond `401` (or whatever the existing passphrase middleware returns for missing auth)

#### Scenario: Aggregate endpoint returns the documented shape

- **GIVEN** the server has dispatched at least one hook in the current process lifetime
- **WHEN** a client sends `GET /api/_debug/hooks` with a valid passphrase
- **THEN** the response status SHALL be `200`
- **AND** the response body SHALL contain top-level keys `perStage`, `perPlugin`, `windowSize`
- **AND** every `perStage[*]` value SHALL contain numeric fields `count`, `avgMs`, `p50Ms`, `p95Ms`, `serialCount`, `parallelCount`
- **AND** every `perPlugin[*]` value SHALL contain numeric fields `cumulativeMs`, `dispatchCount`, `errorCount`
- **AND** the typed shape SHALL be `{ count: number, avgMs: number, p50Ms: number, p95Ms: number, serialCount: number, parallelCount: number }` for `perStage` entries and `{ cumulativeMs: number, dispatchCount: number, errorCount: number }` for `perPlugin` entries
- **AND** `windowSize` SHALL be a number no greater than `200`, equal to the actual sample count in the buffer

#### Scenario: SSE endpoint emits a payload per dispatch

- **GIVEN** an authenticated SSE connection to `GET /api/_debug/hooks/stream`
- **WHEN** the engine completes one `dispatch("post-response", ctx)` call
- **THEN** the client SHALL receive exactly one SSE `data:` line whose JSON payload contains the keys `stage`, `dispatchPhase`, `durationMs`, `serialCount`, `parallelCount`, `plugins`
- **AND** `plugins[*]` entries SHALL each contain string `plugin`, numeric `durationMs`, and boolean `errored`

### Requirement: Debug SSE lifecycle and no-replay contract

The server SHALL track every `/api/_debug/hooks/stream` subscriber, detect client disconnects within at most one 30-second heartbeat interval, and release its emitter subscription and buffers. A heartbeat comment SHALL be written at least every 30 seconds.

SSE SHALL be replay-free: a reconnecting client receives only events emitted after connect, the `Last-Event-ID` header SHALL be ignored, no `id:` lines are emitted, and no server-side history exists beyond the ring buffer.

#### Scenario: SSE emits heartbeats when idle

- **GIVEN** an authenticated SSE connection with no dispatch activity for 30+ seconds
- **WHEN** the heartbeat interval elapses
- **THEN** the server SHALL write at least one SSE comment line (`: heartbeat\n\n` or equivalent) to keep the connection alive

#### Scenario: Client disconnect releases subscriber resources

- **GIVEN** an authenticated SSE subscriber connected to `/api/_debug/hooks/stream`
- **WHEN** the client closes the connection (TCP FIN, browser tab close, or network drop)
- **THEN** the server SHALL detect the disconnect within at most one heartbeat interval (≤ 30 seconds), including via `req.signal.aborted` or the equivalent close signal
- **AND** the server SHALL unsubscribe the connection from the dispatcher's event emitter, release any per-connection buffers, and SHALL NOT continue to append events for that subscriber
- **AND** a subsequent `dispatch()` SHALL NOT cause writes to the closed connection (no leaked file descriptor or memory)

#### Scenario: Reconnecting client receives no replay; Last-Event-ID is ignored

- **GIVEN** a client previously connected to `/api/_debug/hooks/stream`, received some events, disconnected, and is now reconnecting
- **AND** the reconnect request includes a `Last-Event-ID` header (or any `id:` cursor value)
- **WHEN** the server accepts the new connection
- **THEN** the server SHALL ignore the `Last-Event-ID` header (no buffered events from before reconnect SHALL be replayed)
- **AND** the new connection SHALL receive ONLY events corresponding to `dispatch()` calls that complete after the (re)connection is established
- **AND** the server SHALL NOT emit `id:` lines in the SSE payload (the protocol intentionally provides no replay mechanism; clients needing recent history SHALL query the aggregate endpoint instead)

### Requirement: Parallel hook dispatch (opt-in + readOnly default-on, backend-only)

The backend `HookDispatcher` SHALL support selective parallel dispatch within a stage, gated by per-handler declarations on `HandlerEntry` sourced from the manifest `hooks[]` field. Serial handlers SHALL run first in priority order; parallel handlers SHALL run afterwards regardless of priority, ordered by `dependsOn` then priority and chunked by effective concurrency. Priority SHALL be a sort key only within a bucket.

#### Scenario: Serial-first ordering — mixed bucket

- **GIVEN** stage `post-response` has serial handlers at priorities 50/100/150 and parallel handlers at priorities 10/200
- **WHEN** `dispatch("post-response", ctx)` is invoked
- **THEN** the three serial handlers SHALL run sequentially in order 50 → 100 → 150
- **AND** both parallel handlers SHALL start AFTER the priority-150 serial handler has settled
- **AND** the parallel handler at priority 10 SHALL NOT preempt any serial handler

#### Scenario: Parallel handlers run AFTER all serial handlers regardless of priority

- **GIVEN** one serial handler at priority 150 and one parallel handler at priority 10 on the same stage
- **WHEN** dispatch executes
- **THEN** the serial handler at priority 150 SHALL start and settle first
- **AND** the parallel handler at priority 10 SHALL start only after that

#### Scenario: `Promise.allSettled` error isolation across parallel handlers

- **GIVEN** five parallel handlers, of which two throw during execution
- **WHEN** the parallel pass runs
- **THEN** all five handlers SHALL settle (no early termination)
- **AND** the dispatcher SHALL log exactly two errors, each carrying `dispatchPhase: "parallel"`, the plugin name, and the error message/stack
- **AND** the dispatch promise SHALL resolve (no thrown exception)

#### Scenario: Stage allowlist enforcement coerces non-allowed parallel declarations

- **GIVEN** a manifest declares `hooks: [{ stage: "pre-write", parallel: true, readOnly: true }]`
- **WHEN** the manifest is validated at load time
- **THEN** the entry SHALL be coerced to `parallel: false`
- **AND** the validator SHALL emit `log.warn` containing the phrase `parallel:true is only allowed for stages in PARALLEL_ALLOWED`
- **AND** the affected stage's dispatch SHALL remain sequential

#### Scenario: `readOnly:true` is required for `parallel:true` on prompt-assembly / post-response

- **WHEN** a manifest declares `{ stage: "post-response", parallel: true }` without `readOnly: true`
- **THEN** the validator SHALL coerce `parallel` to `false` with `log.warn` containing `parallel:true requires readOnly:true`

#### Scenario: `response-stream` allow_with_readOnly — accepted

- **WHEN** a manifest declares `{ stage: "response-stream", parallel: true, readOnly: true }`
- **THEN** the validator SHALL accept the entry without coercion
- **AND** dispatch for `response-stream` SHALL invoke the parallel handlers per-chunk using `Promise.allSettled`
- **AND** the engine's forward stream pipeline (write to chapter file, emit `onDelta`) SHALL NOT wait for parallel handlers from the prior chunk to settle (no back-pressure)

#### Scenario: `response-stream` allow_with_readOnly — rejected on missing readOnly

- **WHEN** a manifest declares `{ stage: "response-stream", parallel: true }` (no `readOnly`)
- **THEN** the validator SHALL emit `log.error` containing `response-stream + parallel:true requires readOnly:true`
- **AND** the declaration SHALL be dropped (the handler SHALL register with `parallel: false`)
- **AND** the plugin SHALL still load

#### Scenario: `response-stream` slow parallel handler raises soft warn

- **GIVEN** a parallel `response-stream` handler whose sliding-window average wall-time over the last 50 chunks exceeds 5 ms
- **WHEN** the threshold is crossed
- **THEN** the dispatcher SHALL emit a `log.warn` with `{ plugin, stage: "response-stream", avgMs, samples }` (debounced to one per crossing event)
- **AND** dispatch behaviour SHALL be otherwise unchanged

#### Scenario: Track B — readOnly:true without parallel is treated as parallel

- **GIVEN** a manifest declares `hooks: [{ stage: "prompt-assembly", readOnly: true }]` with `parallel` undefined
- **WHEN** the handler is dispatched
- **THEN** it SHALL run in the parallel bucket (effective `parallel = true`)
- **AND** no `log.warn` SHALL be emitted for this promotion (debug log only)

#### Scenario: Track B opt-out via explicit `parallel: false`

- **GIVEN** a manifest declares `hooks: [{ stage: "prompt-assembly", readOnly: true, parallel: false }]`
- **WHEN** the handler is dispatched
- **THEN** it SHALL run in the serial bucket

#### Scenario: Plugin without `hooks[]` is unaffected

- **GIVEN** a plugin whose `plugin.json` does NOT declare a `hooks` array
- **WHEN** that plugin's `post-response` handler is dispatched
- **THEN** it SHALL run in the serial bucket
- **AND** the dispatch result SHALL be byte-identical to the legacy implementation (snapshot equivalent)

#### Scenario: `context.logger` isolation in parallel pass via Proxy view

- **GIVEN** two parallel handlers from plugins `alpha` and `beta` registered for the same stage
- **WHEN** both handlers read `context.logger` and emit a log line
- **THEN** each handler's log line SHALL be tagged with its own plugin name (per-handler logger derived from `baseLogger` and the dispatch `correlationId`)
- **AND** writes to `context.logger` by either handler SHALL be silently ignored (the slot is immutable through the Proxy)

#### Scenario: Serial mutator regression — preContent survives dispatch

- **GIVEN** a serial handler registered for stage `pre-write` that writes `context.preContent = "<user_message>hello</user_message>"`
- **WHEN** `dispatch("pre-write", ctx)` returns
- **THEN** the caller-visible `ctx.preContent` SHALL equal the written value
- **AND** the engine reading `ctx.preContent` immediately afterwards SHALL observe the same value (this scenario explicitly guards against using `Object.create(ctx)` or a Proxy for serial handlers)

#### Scenario: `concurrency: 1` collapses parallel bucket to sequential

- **GIVEN** four parallel handlers with effective `concurrency: 1`
- **WHEN** the parallel pass runs
- **THEN** the dispatcher SHALL execute the handlers as four sequential chunks of one handler each
- **AND** wall-time SHALL approximate the sum of individual durations

#### Scenario: `concurrency: N` chunks the parallel bucket

- **GIVEN** four parallel handlers with effective `concurrency: 2`
- **WHEN** the parallel pass runs
- **THEN** the dispatcher SHALL execute two `Promise.allSettled` chunks of two handlers each, sequentially

#### Scenario: Unset `concurrency` results in unbounded parallel dispatch

- **GIVEN** four parallel handlers, none declaring `concurrency`
- **WHEN** the parallel pass runs
- **THEN** the dispatcher SHALL invoke `Promise.allSettled` over all four handlers in a single batch

#### Scenario: `dependsOn` enforces topological order

- **GIVEN** parallel entry from plugin `a` declares `dependsOn: ["b"]` and entry from plugin `b` has no `dependsOn`, both on `post-response`
- **WHEN** the parallel pass runs
- **THEN** plugin `b`'s handler SHALL settle before plugin `a`'s handler starts

#### Scenario: `dependsOn` cycle triggers stage-wide priority-only fallback

- **GIVEN** plugin `a` declares `dependsOn: ["b"]`, plugin `b` declares `dependsOn: ["a"]`, and plugin `c` declares a well-formed `dependsOn: ["a"]` on the same stage
- **WHEN** the plugin manager finalises the graph
- **THEN** the manager SHALL emit `log.error` naming the cycle
- **AND** **every** `dependsOn` declaration for that stage (including `c`'s well-formed edge) SHALL be ignored
- **AND** dispatch ordering for that stage's parallel bucket SHALL fall back to priority-asc only

#### Scenario: `dependsOn` unknown plugin name triggers stage-wide priority-only fallback

- **GIVEN** plugin `a` declares `dependsOn: ["ghost"]` where no plugin named `ghost` registered a handler for the same stage, and plugin `c` on the same stage declares a well-formed `dependsOn: ["b"]`
- **WHEN** the plugin manager finalises the graph
- **THEN** the manager SHALL emit `log.error` identifying plugin `a` and `ghost`
- **AND** **every** `dependsOn` declaration for that stage (including `c → b`) SHALL be ignored
- **AND** dispatch ordering for that stage's parallel bucket SHALL fall back to priority-asc only; all affected entries SHALL retain their `parallel` / `readOnly` flags

#### Scenario: Debug endpoint `/api/_debug/hooks` returns documented aggregate

- **GIVEN** the server has dispatched at least one hook in the current process
- **WHEN** a client sends `GET /api/_debug/hooks` with the configured `X-Passphrase`
- **THEN** the response SHALL be `200` with a JSON body containing top-level keys `perStage`, `perPlugin`, `windowSize`
- **AND** every `perStage[*]` SHALL contain `count`, `avgMs`, `p50Ms`, `p95Ms`, `serialCount`, `parallelCount`

#### Scenario: Debug SSE endpoint emits payload per dispatch

- **GIVEN** an authenticated SSE connection to `GET /api/_debug/hooks/stream`
- **WHEN** the engine completes a single `dispatch()` call for a stage with at least one handler
- **THEN** the client SHALL receive exactly one SSE `data:` event whose JSON payload contains `stage`, `dispatchPhase`, `durationMs`, `serialCount`, `parallelCount`, and `plugins[]`

#### Scenario: bucket partition, declaration source, and ownership

- **GIVEN** a stage whose handlers carry manifest `hooks[]` declarations
- **WHEN** dispatch partitions the handlers
- **THEN** entries with effective `parallel !== true` SHALL form `serial[]` and entries with effective `parallel === true` SHALL form `parallel[]`
- **AND** the declarations SHALL be sourced from the `plugin-core` manifest `hooks[]` field
- **AND** the detailed algorithm, allowlist, readOnly contract, response-stream fan-out, concurrency cap, and DAG SHALL be normatively defined in the `hook-parallel-dispatch` capability
- **AND** the priority ordering rule SHALL be `BREAKING`: a parallel handler runs after every serial handler regardless of priority

### Requirement: Priority warning and frontend scope for parallel hook dispatch

The manifest validator SHALL emit `log.warn` identifying the plugin and stage when an entry declares `parallel: true` with `priority < 100`, stating that parallel handlers run after all serial handlers regardless of priority.

v1 SHALL govern the backend dispatcher only: `FrontendHookDispatcher` (`reader-src/src/lib/plugin-hooks.ts`) and every frontend hook stage SHALL be unchanged, and frontend `hooks[]` entries SHALL be accepted for introspection annotations only.

#### Scenario: Frontend dispatcher is unchanged in v1

- **GIVEN** a plugin registers a frontend handler (e.g. `frontend-render`, `notification`, `chapter:dom:ready`, `action-button:click`, `chapter:render:after`, `chapter:dom:dispose`, `story:switch`, `chapter:change`, `chat:send:before`)
- **WHEN** the corresponding frontend dispatch occurs
- **THEN** the dispatcher SHALL behave exactly as it does today (synchronous for-loop or existing async sequential pattern)
- **AND** frontend `hooks[]` entries SHALL be accepted for introspection purposes but their parallel-dispatch fields (`parallel`, `readOnly`, `concurrency`, `dependsOn`) SHALL have no effect on dispatch
- **AND** their `reads/writes/note` annotations SHALL still feed hook-inspector conflict detection

#### Scenario: parallel:true with priority below 100 emits an advisory warning

- **WHEN** a manifest declares `hooks: [{ stage: "post-response", parallel: true, readOnly: true, priority: 50 }]`
- **THEN** the validator SHALL emit `log.warn` identifying the plugin and stage
- **AND** the warning text SHALL state that parallel handlers run after all serial handlers regardless of priority
- **AND** the entry SHALL still register with `parallel: true`

### Requirement: Stages that allow parallel handlers

The dispatcher SHALL hard-code `PARALLEL_ALLOWED = {"prompt-assembly", "post-response", "response-stream", "pre-llm-fetch"}`. A manifest entry declaring `parallel: true` for any other stage SHALL be coerced to `parallel: false` at load time with a `log.warn` naming the plugin and the stage, and the dispatcher SHALL never start a parallel pass for a non-allowed stage. `pre-write` SHALL never be parallel-eligible, and a manifest that declares `strip-tags` SHALL be refused.

#### Scenario: pre-write parallel:true declaration is coerced to serial

- **GIVEN** a plugin manifest declares `hooks: [{ stage: "pre-write", parallel: true, readOnly: true }]`
- **WHEN** the plugin manager validates the manifest
- **THEN** the validator SHALL emit a single `log.warn` containing the literal phrase `parallel:true is only allowed for stages in PARALLEL_ALLOWED`
- **AND** the resulting handler entry SHALL be registered with `parallel: false`
- **AND** the dispatch behaviour for that stage SHALL be unchanged from today

#### Scenario: pre-llm-fetch parallel:true + readOnly:true is accepted

- **GIVEN** a plugin manifest declares `hooks: [{ stage: "pre-llm-fetch", parallel: true, readOnly: true }]`
- **WHEN** the plugin manager validates the manifest and registers the handler
- **THEN** the validator SHALL NOT emit a `parallel:true is only allowed for stages in PARALLEL_ALLOWED` warning for that entry
- **AND** the handler entry SHALL be registered with `parallel: true` and placed in the parallel bucket at dispatch time
- **AND** at the next `pre-llm-fetch` dispatch the handler SHALL run concurrently with any other parallel `pre-llm-fetch` handlers via `Promise.allSettled`

#### Scenario: pre-llm-fetch readOnly:true auto-promotes to parallel (Track B)

- **GIVEN** a plugin manifest declares `hooks: [{ stage: "pre-llm-fetch", readOnly: true }]`, or `HookDispatcher.register("pre-llm-fetch", h, { readOnly: true })` is called, with no explicit `parallel` field
- **WHEN** the manifest is validated or the dispatcher processes the registration
- **THEN** the Track B default-on rule SHALL auto-promote the entry to `parallel: true` (because the stage is in PARALLEL_ALLOWED and `readOnly: true` was declared)
- **AND** the handler SHALL be placed in the parallel bucket at the next dispatch

#### Scenario: strip-tags declaration refuses the plugin

- **GIVEN** a plugin manifest declares `hooks: [{ stage: "strip-tags", parallel: true, readOnly: true }]`
- **WHEN** the plugin manager validates the manifest
- **THEN** the validator SHALL emit `log.error`, and the plugin SHALL NOT be loaded

#### Scenario: frontend stage annotation is coerced to serial

- **GIVEN** a manifest declares `hooks: [{ stage: "chapter:dom:ready", parallel: true, readOnly: true, reads: ["chunk"] }]`
- **WHEN** the manifest is validated
- **THEN** the entry SHALL still be accepted for introspection annotations
- **AND** its `parallel` SHALL be coerced to `false` because the stage is not in PARALLEL_ALLOWED
- **AND** the entry's `reads/writes/note` annotations SHALL still be accepted for hook-inspector conflict detection

#### Scenario: pre-llm-fetch payload is frozen before parallel dispatch

- **GIVEN** the `pre-llm-fetch` dispatch site deep-clones and deep-freezes `messages` and `requestMetadata` via `deepFreeze(structuredClone(...))`
- **WHEN** a parallel `pre-llm-fetch` handler attempts to mutate the dispatched payload
- **THEN** the mutation SHALL throw a `TypeError` rather than corrupting the payload seen by peer handlers
- **AND** this is what makes the inclusion of `pre-llm-fetch` in PARALLEL_ALLOWED sound

#### Scenario: parallel pre-llm-fetch payloads come from the deep-frozen dispatch site

- **GIVEN** the dispatch site `streamLlmAndPersist()` deep-clones and deep-freezes `messages` and `requestMetadata` via `deepFreeze(structuredClone(...))`
- **WHEN** a parallel `pre-llm-fetch` handler violates the `readOnly: true` contract
- **THEN** the write SHALL throw a `TypeError` instead of corrupting peer handlers' view
- **AND** this is what makes `pre-llm-fetch` sound to include in PARALLEL_ALLOWED
