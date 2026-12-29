## REMOVED Requirements

### Requirement: Stage allowlist enforcement (PARALLEL_ALLOWED)

**Reason**: A manifest that declares `strip-tags` in `hooks[]` is refused; its entry is not coerced to serial.

**Migration**: None. "Stages that allow parallel handlers" takes its place.

## ADDED Requirements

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
