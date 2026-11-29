# Hook Inspector

## Purpose

Provides developer-tools visibility into the backend and frontend hook dispatcher state — including per-handler registration metadata, manifest declarations, strip-tag declarations, and the engine-owned pipeline-field allowlist — so plugin authors can detect ordering conflicts, stale reads, multi-write contention, and runtime handler failures without manually crawling logs.

## Requirements

### Requirement: Hook introspection HTTP route


The engine SHALL expose `GET /api/plugin-introspection/hooks` behind the standard passphrase middleware (HTTP 401 when `X-Passphrase` is missing or invalid), returning backend hook subscriptions, all manifest-declared hook entries, strip-tag declarations, the engine-owned pipeline-field allowlist, and a `generatedAt` ISO-8601 timestamp. The route SHALL mount under the dedicated `/api/plugin-introspection/*` namespace, distinct from `/api/plugins/*`.

#### Scenario: Authenticated request returns hook graph
- **WHEN** a client sends `GET /api/plugin-introspection/hooks` with a valid `X-Passphrase` header
- **THEN** the server SHALL respond `200 OK` with a JSON body containing the keys `backend`, `manifestDeclarations`, `stripTags`, `pipelineFields`, and `generatedAt`

#### Scenario: Missing passphrase rejected
- **WHEN** a client sends `GET /api/plugin-introspection/hooks` without an `X-Passphrase` header
- **THEN** the server SHALL respond `401 Unauthorized` and SHALL NOT include any hook graph data in the body

#### Scenario: Namespace isolation
- **WHEN** a plugin is loaded whose name is `_introspect`
- **THEN** that plugin's routes mount under `/api/plugins/_introspect/*` and the introspection route at `/api/plugin-introspection/hooks` SHALL remain reachable and SHALL serve the introspection payload (not the plugin)

#### Scenario: pipelineFields content matches engine module
- **WHEN** the response is generated
- **THEN** the `pipelineFields` array SHALL be the same set of `(stage, field)` pairs exported by `writer/lib/hook-pipeline-fields.ts`'s `PIPELINE_FIELDS` constant, and the array SHALL include at minimum `{stage: "response-stream", field: "chunk"}`, `{stage: "chat:send:before", field: "message"}`, and `{stage: "prompt-assembly", field: "previousContext"}`

#### Scenario: Response fields carry the documented shapes

- **WHEN** the introspection response is generated from a loaded plugin set
- **THEN** `backend` SHALL map each hook stage to entries `{ plugin, priority, errorCount, reads, writes }` sorted by priority ascending, with `reads`/`writes` `null` when the manifest declares no `hooks` entry for that stage and an array (possibly empty) when declared
- **AND** `manifestDeclarations` SHALL be a flattened array of `{ plugin, stage, priority, reads, writes }` covering backend and frontend stage names, with `priority` possibly `null`
- **AND** `stripTags` SHALL be `{ _kind: "declarative", patterns: [{ plugin, tags, scope }] }` with `scope` one of `"prompt+display"`, `"prompt"`, `"display"`
- **AND** `pipelineFields` SHALL be an array of `{ stage, field }` pairs copied from `writer/lib/hook-pipeline-fields.ts`, which plugins MUST NOT extend

#### Scenario: manifestDeclarations entries carry the documented type

- **WHEN** the response's `manifestDeclarations` array is inspected
- **THEN** each element SHALL be typed `Array<{ plugin: string, stage: string, priority: number | null, reads: string[], writes: string[] }>`
- **AND** every `hooks[]` entry from every loaded plugin manifest SHALL contribute one element

### Requirement: Engine-owned pipeline-field allowlist module

The engine SHALL provide a dedicated module `writer/lib/hook-pipeline-fields.ts` exporting `PIPELINE_FIELDS` as a `readonly Array<{ stage: string, field: string }>`. This module SHALL be the single source of truth for which `(stage, field)` pairs represent intended multi-write pipeline semantics rather than conflicts. Plugin manifests SHALL NOT extend, override, or otherwise contribute to this list — there SHALL NOT be any `x-pipeline-fields` manifest key or analogous mechanism.

#### Scenario: Module exports the canonical set
- **WHEN** any consumer imports `PIPELINE_FIELDS` from `writer/lib/hook-pipeline-fields.ts`
- **THEN** the returned value SHALL include `{stage: "response-stream", field: "chunk"}`, `{stage: "chat:send:before", field: "message"}`, and `{stage: "prompt-assembly", field: "previousContext"}`

#### Scenario: Manifests cannot extend pipelineFields
- **WHEN** a plugin manifest contains an `x-pipeline-fields` key or any analogous custom field intended to add pipeline pairs
- **THEN** the plugin loader SHALL ignore that key (no effect on the introspection response or conflict detection)

### Requirement: Hook introspection CLI

The engine SHALL provide a Deno task `deno task introspect:hooks` (backed by `scripts/introspect-hooks.ts`) that loads the `PluginManager`, queries `HookDispatcher.introspect()`, gathers strip-tag declarations and `PIPELINE_FIELDS`, and writes a JSON document to stdout with the SAME shape as the HTTP route response. The CLI SHALL exit `0` on success and SHALL NOT write secrets, environment variables, or passphrases to either stdout or stderr.

#### Scenario: CLI dump shape matches HTTP route
- **WHEN** `deno task introspect:hooks` is invoked after the engine has loaded the same plugin set served by the HTTP route
- **THEN** the JSON written to stdout SHALL contain the same top-level keys (`backend`, `manifestDeclarations`, `stripTags`, `pipelineFields`, `generatedAt`) and the `backend`, `manifestDeclarations`, `stripTags`, and `pipelineFields` values SHALL deep-equal those returned by the HTTP route for the same plugin set

#### Scenario: CLI does not leak secrets
- **WHEN** `deno task introspect:hooks` runs in an environment where `PASSPHRASE` is set
- **THEN** the stdout and stderr output SHALL NOT contain the passphrase value

### Requirement: Hook conflict detection heuristics


The frontend SHALL provide a pure, deterministic function `detectConflicts(serverIntrospect, frontendIntrospect): ConflictReport[]` in `reader-src/src/lib/hook-inspector.ts` implementing four rules: multi-write (C1, `warn`), stale-read (C2, `error`), same-priority (C3, `warn`), and runtime-error (C4, `error`). It SHALL have no side effects beyond its return value and SHALL skip handlers whose `reads` or `writes` are `null` instead of raising.

#### Scenario: Multi-write on pipeline field is not a conflict
- **WHEN** two plugins both declare `writes: ["chunk"]` on stage `response-stream`
- **THEN** `detectConflicts` SHALL NOT emit a `multi-write` report for `response-stream::chunk` because that pair is on the engine pipeline-fields allowlist

#### Scenario: Stale read across priorities
- **WHEN** plugin A (priority 100) declares `reads: ["previousContext"]` on `prompt-assembly`, plugin B (priority 200) declares `writes: ["previousContext"]` on the same stage, and `prompt-assembly::previousContext` IS in the pipeline-fields allowlist
- **THEN** `detectConflicts` SHALL still emit `{ code: "stale-read", severity: "error", field: "previousContext", plugins: ["A", "B"] }` because the C2 rule applies independently of the pipeline-fields allowlist (the allowlist only suppresses C1)

#### Scenario: Undeclared handler does not poison detection
- **WHEN** a plugin's manifest has no `hooks` entry and its handler appears in `backend` with `reads: null, writes: null`
- **THEN** `detectConflicts` SHALL NOT raise and SHALL NOT emit C1 or C2 reports for that handler's stage on its behalf

#### Scenario: Same-plugin reader/writer is not a stale-read
- **WHEN** plugin A declares two entries on the same stage — one with `reads: ["foo"]` at priority 50 and one with `writes: ["foo"]` at priority 150 — and no other plugin writes `foo` on that stage
- **THEN** `detectConflicts` SHALL NOT emit any `stale-read` report because the reader and writer are the same plugin (note: this presupposes the dispatcher allowed two entries, which currently is rejected by the "Dispatchers reject duplicate registration per (plugin, stage)" rule in `plugin-hooks`; this scenario therefore documents the heuristic's safety net rather than a reachable state today)

#### Scenario: multi-write report lists the shared field and plugins

- **WHEN** two plugins both declare `writes: ["options"]` on stage `prompt-assembly`, which is not on the pipeline-fields allowlist
- **THEN** `detectConflicts` SHALL emit one `{ code: "multi-write", severity: "warn", field: "options", plugins, message }` report for that field

#### Scenario: same-priority conflict is emitted once per shared value

- **WHEN** three plugins register on the same stage, two at priority 100 and one at priority 200
- **THEN** `detectConflicts` SHALL emit exactly one `{ code: "same-priority", severity: "warn", plugins, message }` report, for priority 100

#### Scenario: runtime-error conflict names the plugin and count

- **WHEN** a handler entry has `errorCount: 3`
- **THEN** `detectConflicts` SHALL emit `{ code: "runtime-error", severity: "error", plugins: [plugin], message }` naming the plugin and the count

#### Scenario: rule predicates mirror the C1 and C2 definitions

- **GIVEN** a reader/writer pair on one stage
- **WHEN** `detectConflicts` evaluates them
- **THEN** C1 SHALL emit `{ code: "multi-write", severity: "warn", field, plugins, message }` per shared field `UNLESS` the pair is listed in `serverIntrospect.pipelineFields`
- **AND** C2 SHALL emit `{ code: "stale-read", severity: "error", field: X, plugins: [A, B], message }` when plugin A reads X at `p_a`, plugin B writes X at `p_b > p_a`, and `A !== B`
- **AND** `C1/C2` contributions SHALL be skipped for any handler whose `reads === null` or `writes === null` without raising

### Requirement: Hook inspector settings page


The writer settings area SHALL render `HookInspectorPage.vue` at `/settings/hook-inspector`. The page SHALL fetch `/api/plugin-introspection/hooks` with `useAuth().getAuthHeaders()`, call `frontendHooks.introspect()`, merge manifest declarations onto client entries by `(plugin, stage)`, run `detectConflicts`, and render one collapsible section per hook stage with priority-sorted handlers and severity-coloured conflict reports. A manual refresh SHALL re-run the whole pass.

#### Scenario: Page is accessible only with valid passphrase
- **WHEN** the user navigates to `/settings/hook-inspector` after passing the passphrase gate
- **THEN** the page SHALL mount and call `fetch("/api/plugin-introspection/hooks", { headers: getAuthHeaders() })` which SHALL include the `X-Passphrase` header

#### Scenario: errorCount UI is labelled as session-scoped
- **WHEN** a handler entry has `errorCount > 0` and is rendered
- **THEN** the UI SHALL display the count alongside zh-TW text indicating it represents errors observed since the most recent process start (resets on restart), so authors do not misinterpret it as historical total

#### Scenario: Refresh button re-runs detection
- **WHEN** the user clicks the Refresh button
- **THEN** the page SHALL re-fetch the introspection JSON, re-merge frontend declarations, re-run `detectConflicts`, and re-emit the `hook-inspector:report` event with the new payload

#### Scenario: handler rows show declaration and error metadata

- **WHEN** a stage section renders its handlers
- **THEN** each row SHALL show the plugin name, its priority, the declared `reads/writes` annotations (or an "undeclared" badge when `null`), and the in-memory `errorCount`
- **AND** conflict reports SHALL be coloured by severity: info green, warn amber, error red
- **AND** the manual refresh control SHALL be labelled "重新整理 / Refresh"

### Requirement: Typed hook-inspector report event


The frontend SHALL register `hook-inspector:report` as a fan-out frontend hook stage in `FrontendHookDispatcher`. After each successful conflict-detection pass the page SHALL dispatch it with a payload matching the `HookInspectorReport` interface `{ generatedAt, backend, frontend, conflicts }` exported from `reader-src/src/types/hook-inspector.ts` and re-exported from the `@/types` barrel.

#### Scenario: Event emitted after refresh
- **WHEN** `detectConflicts` completes after a fetch or refresh
- **THEN** `frontendHooks.dispatch("hook-inspector:report", payload)` SHALL be called exactly once with the payload conforming to `HookInspectorReport`

#### Scenario: Subscribers receive typed payload
- **WHEN** a plugin registers a synchronous handler on `hook-inspector:report` and the inspector emits an event
- **THEN** the handler SHALL receive a context object matching `HookInspectorReport` and SHALL be invoked synchronously per the existing frontend dispatcher contract

#### Scenario: payload type matches HookInspectorReport

- **WHEN** the inspector emits a report
- **THEN** the payload SHALL match `{ generatedAt: string, backend: ..., frontend: ..., conflicts: ConflictReport[] }`
- **AND** that type SHALL be importable from the `@/types` barrel

