# hook-parallel-dispatch

## MODIFIED Requirements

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
