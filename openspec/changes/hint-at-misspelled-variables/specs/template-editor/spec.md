## MODIFIED Requirements

### Requirement: Template write endpoint with atomic write and backup

The system SHALL provide `PUT /api/templates` accepting `{ templatePath, source }`. The handler SHALL invoke `validateTemplate(source)`; on non-empty result return `422` with `{ expressions: string[] }`. The handler SHALL refuse any `templatePath` starting with `plugin:` with status `403`. On success the handler SHALL write atomically (temp file + rename) and create a `.bak` backup before overwriting an existing file.

#### Scenario: Plugin-fragment write returns 403

- **WHEN** the caller posts `PUT /api/templates` with `templatePath: "plugin:thinking:fragments/think.md"` and any `source`
- **THEN** the response status is `403`
- **AND** the plugin's fragment file on disk is unchanged

#### Scenario: SSTI violation returns 422

- **WHEN** the caller posts `PUT /api/templates` with `source` containing `{{> dangerousJs }}`
- **THEN** the response status is `422`
- **AND** the response body contains `expressions: string[]` with the offending fragment(s)
- **AND** the target file is unchanged

#### Scenario: Successful write creates backup

- **GIVEN** `system.md` already exists with old content
- **WHEN** the caller posts a valid PUT
- **THEN** the response is `200` with `{ ok: true, backupPath: "<target>.bak" }`
- **AND** `system.md.bak` contains the previous content
- **AND** `system.md` contains the new content

#### Scenario: Subsequent write rotates backup

- **GIVEN** `system.md.bak` already exists from a prior write
- **WHEN** a second PUT succeeds
- **THEN** the existing backup is renamed to `system.md.bak.<timestamp>`
- **AND** `system.md.bak` contains the content that the second PUT replaced

#### Scenario: Symlink target is rejected

- **WHEN** `templatePath` resolves to a symlink (verified by `lstat`)
- **THEN** the response status is `400`
- **AND** the symlink is not followed

#### Scenario: Backslash in the name of the prompt file

- **GIVEN** `PROMPT_FILE` names a file whose name contains a backslash, which is an ordinary character there
- **WHEN** the caller posts a valid PUT with `templatePath: "system.md"`
- **THEN** the response status is `200`
- **AND** the file at `PROMPT_FILE` contains the new content

#### Scenario: Concurrent writes do not corrupt file

- **WHEN** two PUTs with different sources race against the same `templatePath`
- **THEN** the final file contents are byte-for-byte equal to exactly one of the two sources
- **AND** the `.bak` (or `.bak.<ts>`) contains the prior version
