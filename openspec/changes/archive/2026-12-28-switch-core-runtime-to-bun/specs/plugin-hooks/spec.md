# Spec Delta

## MODIFIED Requirements

### Requirement: Post-response payload is fully frozen at dispatch

The assembled `PostResponsePayload` SHALL be deep-frozen via `deepFreeze(payload)` before `hookDispatcher.dispatch("post-response", payload)`, generalising the `pre-llm-fetch` freeze from `hook-observability`. Top-level reassignment and nested mutation SHALL throw `TypeError` under strict mode. The dispatcher SHALL NOT mutate the payload, injecting the per-handler logger through a `Proxy` view, and a `null` `usage` SHALL pass through untouched while the payload stays frozen.

#### Scenario: Reassigning the usage slot throws

- **GIVEN** a dispatched `post-response` payload whose `usage` is a non-null `TokenUsageRecord` (or `null`)
- **WHEN** a handler executes `context.usage = null` (or `context.usage = { ...someOtherRecord }`)
- **THEN** `Object.isFrozen(payload) === true` and the assignment SHALL throw `TypeError` under strict mode, because the payload is frozen and ESM modules are strict by default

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
