# Spec Delta

## MODIFIED Requirements

### Requirement: State-diff YAML reads distinguish NotFound from other failures

The state-diff YAML read sites in `writer/routes/chapters.ts` — the batch-list mode and the single-chapter read — SHALL NOT use a bare `catch {}` that treats every failure as "no diff". They SHALL treat `ENOENT` as the silent expected case and SHALL log every other failure at warn level with the operation and the in-scope chapter number. The HTTP response SHALL be unchanged: the resolved `stateDiff` SHALL remain `undefined` in every failure case.

#### Scenario: Absent state-diff file stays silent
- **WHEN** a state-diff read in `chapters.ts` throws `ENOENT`
- **THEN** the catch block SHALL NOT log an error and the resolved `stateDiff` SHALL be `undefined`

#### Scenario: Corrupt or unreadable state-diff file is logged
- **WHEN** a state-diff read in `chapters.ts` fails with an error other than `ENOENT` (e.g. malformed YAML or `EACCES`)
- **THEN** the catch block SHALL log at warn level with the operation and the in-scope chapter number, and the resolved `stateDiff` SHALL still be `undefined` so the HTTP response is unchanged
