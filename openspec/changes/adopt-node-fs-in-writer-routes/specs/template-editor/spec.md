# Spec Delta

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
- **THEN** the new backup is named `system.md.bak.<timestamp>`
- **AND** the original `.bak` is preserved

#### Scenario: Symlink target is rejected

- **WHEN** `templatePath` resolves to a symlink (verified by `lstat`)
- **THEN** the response status is `400`
- **AND** the symlink is not followed

#### Scenario: Concurrent writes do not corrupt file

- **WHEN** two PUTs with different sources race against the same `templatePath`
- **THEN** the final file contents are byte-for-byte equal to exactly one of the two sources
- **AND** the `.bak` (or `.bak.<ts>`) contains the prior version

### Requirement: Plugin-fragment path normalisation

`promptFragments[].file` MAY use a leading `./` prefix per Node's relative-import convention documented in `docs/plugin-system/overview.md` and `docs/prompt-template/overview.md`; the resolver SHALL normalise any number of leading `./` segments so `./snippet.md` equals `snippet.md`. The `..` rejection SHALL be a segment-equals check, not a substring check, so `foo..bar.md` is accepted; the post-resolution `isPathContained()` check SHALL remain the authoritative guard against directory escape.

#### Scenario: Plugin-fragment path with leading ./ accepted

- **GIVEN** plugin `thinking` ships `T-task.md` at its plugin root
- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./T-task.md`
- **THEN** the response status is `200` and `source` contains the fragment contents

#### Scenario: Plugin-fragment path with leading ./ on nested file accepted

- **GIVEN** plugin `thinking` ships `fragments/think.md`
- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./fragments/think.md`
- **THEN** the response status is `200` and `source` contains the fragment contents

#### Scenario: Plugin-fragment path with dotfile segment after ./ rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./.env`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with dotfile segment in a nested directory rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:foo/.git/bar.md`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with bare .. segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:..`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with ../ traversal rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:../escape.md`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with embedded .. segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:foo/../bar.md`
- **THEN** the response status is `400`

#### Scenario: Plugin-fragment path with compound dots in filename accepted

- **GIVEN** plugin `thinking` ships `foo..bar.md` at its plugin root
- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:foo..bar.md`
- **THEN** the response status is `200` and `source` contains the fragment contents

#### Scenario: Plugin-fragment path that normalizes to empty rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:./` (or `plugin:thinking:././`, or any all-`./` sequence)
- **THEN** the response status is `400` with `detail: "Plugin path is empty"`
- **AND** the resolver SHALL NOT call `readFile()` on the plugin directory itself

#### Scenario: Plugin-fragment path with backslash leading marker rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:.\foo.md` (backslash form of leading current-dir)
- **THEN** the response status is `400`
- **AND** the resolver SHALL NOT normalize backslash-separated leading markers; plugin-fragment paths are forward-slash-only per Node convention

#### Scenario: Plugin-fragment path with interior ./ segment rejected

- **WHEN** the caller `GET /api/templates/source?templatePath=plugin:thinking:sub/./foo.md`
- **THEN** the response status is `400` (the interior `.` segment fails the dotfile-segment check; only **leading** `./` markers are stripped during normalization)
