# Spec: container-file-permissions

> Defines requirements for runtime file and directory permission modes in the backend and entrypoint script, ensuring files created at runtime are group-writable for OpenShift arbitrary UID compatibility.

## Purpose

When the container runs with an arbitrary UID (as OpenShift does), the effective user belongs to GID 0 but has a random UID. Files and directories created at runtime must be group-writable so that subsequent container restarts (potentially with a different arbitrary UID, still in GID 0) can read and modify them. This spec ensures all runtime file-creation calls use explicit POSIX permission modes and that the entrypoint sets an appropriate umask.

## Requirements

### Requirement: Runtime directory creation permissions

Every `mkdir()` call in the backend that creates directories at runtime MUST include the options `{ recursive: true, mode: 0o775 }` so that created directories are owner-rwx, group-rwx, and other-rx. This ensures directories are group-writable for OpenShift arbitrary UID compatibility.

Affected files:
- `writer/lib/chat-shared.ts`
- `writer/routes/chapters.ts`
- `writer/routes/lore.ts`
- `writer/routes/prompt.ts`

#### Scenario: mkdir in chat-shared uses mode 0o775
- **WHEN** `writer/lib/chat-shared.ts` calls `mkdir()` to create a chapter directory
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

### Requirement: Process umask is set at startup

The container `CMD` and `scripts/serve.sh` MUST set `umask 0002` at process start, before the Deno server serves requests. The Containerfile SHALL do this through its final-stage `CMD`, and `scripts/serve.sh` SHALL insert a `umask 0002` line after `set -euo pipefail` and before `exec deno run …`. Because Deno's `mkdir` honours the inherited umask, directories created at runtime with `Deno.mkdir({ recursive: true, mode: 0o775 })` keep group-write semantics under OpenShift arbitrary UID + GID 0.

#### Scenario: Containerfile CMD includes umask 0002

- **WHEN** the root `Containerfile` final-stage `CMD` JSON array is examined
- **THEN** the `sh -c` argument string SHALL contain the substring `umask 0002` followed by `exec deno run`
- **AND** the final-stage `CMD` SHALL be `["sh", "-c", "umask 0002 && exec deno run --allow-net --allow-read --allow-write --allow-env --allow-run writer/server.ts"]`

#### Scenario: scripts/serve.sh sets umask 0002

- **WHEN** `scripts/serve.sh` is read top-to-bottom
- **THEN** there SHALL be a `umask 0002` line after `set -euo pipefail` that runs before the final `exec deno run …` line

#### Scenario: Runtime-created directory is group-writable

- **WHEN** the running container creates a directory at runtime via code that calls `Deno.mkdir(path, { recursive: true, mode: 0o775 })`
- **THEN** the resulting directory mode SHALL include the group-write bit (`0o775`, NOT `0o755`)

### Requirement: Git executable permissions

`scripts/serve.sh` MUST be tracked in git with the executable permission bit set (filemode `100755`), not `100644`. This ensures the script is executable when checked out and when copied into the container image. The `entrypoint.sh` script no longer exists in the repository (deleted as part of removing in-application TLS), so its filemode requirement is dropped.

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

Story initialization, lore passage writes, prompt template writes and the lore files copied by a story branch SHALL leave the written file with mode `0o664` regardless of the process umask, whether or not the file existed before.

#### Scenario: New file under a restrictive umask
- **WHEN** a story is initialized, a lore passage or prompt template is created, or a story with lore is branched while the process umask is `0022`
- **THEN** each written file has mode `0664`

#### Scenario: Existing file with a narrower mode
- **WHEN** a lore passage or prompt template whose file has mode `0600` is saved again
- **THEN** the file has mode `0664`
