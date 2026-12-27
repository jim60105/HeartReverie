# Spec Delta

## MODIFIED Requirements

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
