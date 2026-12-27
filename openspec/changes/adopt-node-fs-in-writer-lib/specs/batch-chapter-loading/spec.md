# Spec Delta

## MODIFIED Requirements

### Requirement: State-diff sidecar reads use a single shared helper

The `NNN-state-diff.yaml` sidecar SHALL be read and validated exclusively through `readStateDiff(dirPath, chapterNum, logger?)` in `writer/lib/story-chapter-io.ts`, which returns the parsed `StateDiffPayload` only when it has an `entries` array and `undefined` otherwise. Non-`NotFound` failures SHALL be logged at warn level with the operation and chapter number, while `NotFound` SHALL stay silent. No route handler SHALL retain an inline read/parse/validate block.

#### Scenario: Valid diff file is returned
- **WHEN** `readStateDiff(dir, n)` reads the `NNN-state-diff.yaml` for the given zero-padded chapter number, parses it as YAML, and its parsed content has an `entries` array
- **THEN** the helper SHALL return the parsed `StateDiffPayload`

#### Scenario: Missing diff file returns undefined silently
- **WHEN** `readStateDiff(dir, n, logger)` is called and the `NNN-state-diff.yaml` file does not exist (`ENOENT`)
- **THEN** the helper SHALL return `undefined` and SHALL NOT call `logger.warn`

#### Scenario: Malformed YAML is logged and returns undefined
- **WHEN** `readStateDiff(dir, n, logger)` is called and the file contains malformed YAML (or the read fails with a non-NotFound error)
- **THEN** the helper SHALL return `undefined` and SHALL call `logger.warn` exactly once with the operation and chapter-number context

#### Scenario: Valid YAML without an entries array returns undefined
- **WHEN** `readStateDiff(dir, n)` reads valid YAML that has no `entries` array
- **THEN** the helper SHALL return `undefined`

#### Scenario: WebSocket poll path preserves read-error logging
- **WHEN** the `ws-subscribe.ts` poll loop reads a state-diff sidecar via `readStateDiff` and the read fails with a non-NotFound error
- **THEN** the failure SHALL still be logged on the WebSocket path via the logger adapter passed to the helper

#### Scenario: Every read path uses the shared helper
- **WHEN** the batch-list mode and single-chapter read in `chapters.ts`, and the poll loop in `ws-subscribe.ts`, read a `NNN-state-diff.yaml` sidecar
- **THEN** each SHALL call `readStateDiff`, and none SHALL contain an inline `readTextFile` + `parseYaml` + `entries`-validation block
- **AND** the WebSocket poll path SHALL pass a logger adapter so its historical read-error logging is preserved
