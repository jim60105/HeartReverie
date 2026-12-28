# Spec Delta

## ADDED Requirements

### Requirement: Backend handler execution

For each backend hook stage invocation the hook system SHALL execute all registered handlers in priority order. `response-stream` handlers SHALL transform the chunk by assigning `context.chunk` (return values are ignored, as for all backend stages); assigning `""` drops the chunk. `prompt-assembly` handlers SHALL receive a context with `previousContext`, `rawChapters`, `storyDir`, `series`, `name` and `correlationId`, and SHALL change the prompt by mutating `previousContext`.

#### Scenario: Prompt-assembly handler changes the previous chapters
- **WHEN** a `prompt-assembly` handler replaces an entry of `context.previousContext`
- **THEN** the template SHALL receive the new text in `previous_context`

#### Scenario: Response-stream handler transforms via context mutation
- **WHEN** a `response-stream` handler assigns a new string to `context.chunk`
- **THEN** that new value SHALL be what is written to the chapter file, accumulated into the full response, and emitted to the `onDelta` callback

#### Scenario: Post-response handler runs side effect
- **WHEN** a `post-response` handler writes a file next to the chapter
- **THEN** the side effect SHALL complete before the server sends the HTTP response to the client

## MODIFIED Requirements

### Requirement: Undispatched hook stages documentation

The `strip-tags` hook stage is defined in `VALID_STAGES` but is not currently dispatched anywhere in the codebase. Documentation SHALL note this stage exists for future use but is not yet active. The `response-stream` stage is now dispatched (see the Response-stream hook dispatch point requirement) and SHALL NOT appear in any list of dormant/undispatched stages.

#### Scenario: Documentation lists only strip-tags as dormant
- **WHEN** a reader consults the plugin-hooks specification or `docs/plugin-dev/hooks.md` for a list of hook stages that exist but are not dispatched
- **THEN** the list SHALL contain only `strip-tags` and SHALL NOT contain `response-stream`

## REMOVED Requirements

### Requirement: Handler execution
**Reason**: It describes a context of `prompt-assembly` and a registration API of `strip-tags` that do not exist, and the binary of a plugin that is not part of this repository.
**Migration**: "Backend handler execution" describes the context that the server and `docs/plugin-dev/hooks.md` define. Tags are declared with `promptStripTags`, and prompt text with `promptFragments`.
