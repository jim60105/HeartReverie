# Spec: container-file-permissions

> Defines requirements for runtime file and directory permission modes in the backend and entrypoint script, ensuring files created at runtime are group-writable for OpenShift arbitrary UID compatibility.

## Purpose

When the container runs with an arbitrary UID (as OpenShift does), the effective user belongs to GID 0 but has a random UID. Files and directories created at runtime must be group-writable so that subsequent container restarts (potentially with a different arbitrary UID, still in GID 0) can read and modify them. This spec ensures all runtime file-creation calls use explicit POSIX permission modes and that the entrypoint sets an appropriate umask.

## Requirements

### Requirement: Process umask is set at startup

The container `CMD` and `scripts/serve.sh` MUST set `umask 0002` at process start, before the server serves requests. The Containerfile SHALL do this through its final-stage `CMD`, and `scripts/serve.sh` SHALL insert a `umask 0002` line after `set -euo pipefail` and before `exec bun …`. Because `mkdir` honours the inherited umask, directories created at runtime with `mkdir({ recursive: true, mode: 0o775 })` keep group-write semantics under OpenShift arbitrary UID + GID 0.

#### Scenario: Containerfile CMD includes umask 0002

- **WHEN** the root `Containerfile` final-stage `CMD` JSON array is examined
- **THEN** the `sh -c` argument string SHALL contain the substring `umask 0002` followed by `exec bun`
- **AND** the final-stage `CMD` SHALL be `["sh", "-c", "umask 0002 && exec bun --no-install --no-env-file writer/server.ts"]`

#### Scenario: scripts/serve.sh sets umask 0002

- **WHEN** `scripts/serve.sh` is read top-to-bottom
- **THEN** there SHALL be a `umask 0002` line after `set -euo pipefail` that runs before the final `exec bun …` line

#### Scenario: Runtime-created directory is group-writable

- **WHEN** the running container creates a directory at runtime via code that calls `mkdir(path, { recursive: true, mode: 0o775 })`
- **THEN** the resulting directory mode SHALL include the group-write bit (`0o775`, NOT `0o755`)

### Requirement: Git executable permissions

`scripts/serve.sh` MUST be tracked in git with the executable permission bit set (filemode `100755`), not `100644`. This ensures the script is executable when checked out. The `entrypoint.sh` script no longer exists in the repository (deleted as part of removing in-application TLS), so its filemode requirement is dropped.

#### Scenario: serve.sh is executable in git
- **WHEN** `git ls-files -s scripts/serve.sh` is examined
- **THEN** the filemode SHALL be `100755`

#### Scenario: entrypoint.sh does not exist

- **WHEN** the repository root is examined
- **THEN** there SHALL be no file at `entrypoint.sh` (`ls entrypoint.sh` returns "No such file or directory")

### Requirement: Created files are group-writable

Every backend call that creates a chapter, lore passage or prompt file MUST request mode `0o664`, so that created files are owner-rw, group-rw, and other-r. This ensures files are group-readable and group-writable for OpenShift arbitrary UID compatibility.

Affected files:
- `writer/lib/chat-chapter-io.ts`
- `writer/routes/chapters.ts`
- `writer/routes/lore.ts`
- `writer/routes/prompt.ts`

#### Scenario: Streamed chapter file requests mode 0o664
- **WHEN** `writer/lib/chat-chapter-io.ts` opens a new chapter file for streaming
- **THEN** the call MUST request mode `0o664`

#### Scenario: File write in chapters route uses mode 0o664
- **WHEN** `writer/routes/chapters.ts` creates a chapter file
- **THEN** the call MUST request mode `0o664`

#### Scenario: File write in lore route uses mode 0o664
- **WHEN** `writer/routes/lore.ts` saves a lore passage
- **THEN** the call MUST request mode `0o664`

#### Scenario: File write in prompt route uses mode 0o664
- **WHEN** `writer/routes/prompt.ts` saves a prompt template
- **THEN** the call MUST request mode `0o664`

### Requirement: Staged library writes ignore the umask

Library writes that stage a temporary file and rename it over the target SHALL give the result mode `0o664` regardless of the process umask.

#### Scenario: Staged write is independent of the umask
- **WHEN** a chapter is edited or a template is saved through a staged write while the process umask is `0022`
- **THEN** the resulting file has mode `0664`

### Requirement: Route file writes ignore the umask

Story initialization, lore passage writes, prompt template writes and the lore files copied by a story branch SHALL leave a file that the server owns with mode `0o664` regardless of the process umask, whether or not the file existed before.

#### Scenario: New file under a restrictive umask
- **WHEN** a story is initialized, a lore passage or prompt template is created, or a story with lore is branched while the process umask is `0022`
- **THEN** each written file has mode `0664`

#### Scenario: Existing file with a narrower mode
- **WHEN** a lore passage or prompt template whose file belongs to the server and has mode `0600` is saved again
- **THEN** the file has mode `0664`

### Requirement: A failed mode change does not fail a write

Once the content of a story data file is written, a failure to change the file's mode SHALL NOT fail the operation and SHALL be logged as a warning that names the file. A file that already has mode `0o664` SHALL cause neither a mode change nor a warning.

#### Scenario: Writable file of another user with the shared mode
- **WHEN** a lore passage or the prompt template is saved over a file with mode `0664` that belongs to another UID in the shared group
- **THEN** the request SHALL succeed, the file SHALL hold the new content, and no warning SHALL be logged

#### Scenario: Writable file of another user with a different mode
- **WHEN** a lore passage or the prompt template is saved over a file with mode `0666` that belongs to another UID
- **THEN** the request SHALL succeed, the file SHALL hold the new content, and a warning SHALL name the file

#### Scenario: File that cannot be written
- **WHEN** a lore passage is saved over a file that the server may not write
- **THEN** the request SHALL answer 500 and the file SHALL keep its content

### Requirement: Mode of directories created at runtime

Every `mkdir()` call that creates a chapter, lore, prompt or plugin directory MUST pass `mode: 0o775`, which OpenShift needs for its arbitrary user IDs.

Affected files:
- `plugins/reading-progress/backend.ts`
- `writer/lib/chat-stream-and-persist.ts`
- `writer/lib/plugin-manager.ts`
- `writer/lib/plugin-settings.ts`
- `writer/routes/branch.ts`
- `writer/routes/chapters.ts`
- `writer/routes/lore.ts`
- `writer/routes/prompt.ts`
- `writer/routes/templates-write.ts`

#### Scenario: mkdir for a streamed chapter uses mode 0o775
- **WHEN** `writer/lib/chat-stream-and-persist.ts` calls `mkdir()` to create a chapter directory
- **THEN** the call MUST include `{ recursive: true, mode: 0o775 }` in its options

#### Scenario: mkdir in chapters route uses mode 0o775
- **WHEN** `writer/routes/chapters.ts` calls `mkdir()` to ensure a chapter directory exists
- **THEN** the call MUST include `{ recursive: true, mode: 0o775 }` in its options

#### Scenario: mkdir in lore route uses mode 0o775
- **WHEN** `writer/routes/lore.ts` calls `mkdir()` to create a lore directory
- **THEN** the call MUST include `{ recursive: true, mode: 0o775 }` in its options

#### Scenario: mkdir in prompt route uses mode 0o775
- **WHEN** `writer/routes/prompt.ts` calls `mkdir()` to create a prompt directory
- **THEN** the call MUST include `{ recursive: true, mode: 0o775 }` in its options

#### Scenario: Directories created through the routes
- **WHEN** the process has no umask and clients create a story, a lore passage in a new directory, a branch of a story with images, and a prompt file through the API
- **THEN** every directory that the server creates SHALL have mode `775`

#### Scenario: Directories of the plugin system
- **WHEN** the process has no umask, the plugin manager starts with an empty playground, settings of a plugin are saved, and `reading-progress` registers its routes
- **THEN** every directory that they create SHALL have mode `775`
