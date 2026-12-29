## MODIFIED Requirements

### Requirement: Git executable permissions

`scripts/serve.sh` MUST be tracked in git with the executable permission bit set (filemode `100755`), not `100644`. This ensures the script is executable when checked out. The `entrypoint.sh` script no longer exists in the repository (deleted as part of removing in-application TLS), so its filemode requirement is dropped.

#### Scenario: serve.sh is executable in git
- **WHEN** `git ls-files -s scripts/serve.sh` is examined
- **THEN** the filemode SHALL be `100755`

#### Scenario: entrypoint.sh does not exist

- **WHEN** the repository root is examined
- **THEN** there SHALL be no file at `entrypoint.sh` (`ls entrypoint.sh` returns "No such file or directory")

### Requirement: Mode of directories created at runtime

Every `mkdir()` call that creates a chapter, lore or prompt directory MUST pass `mode: 0o775` so that created directories are owner-rwx, group-rwx, and other-rx. This ensures directories are group-writable for OpenShift arbitrary UID compatibility.

Affected files:
- `writer/lib/chat-stream-and-persist.ts`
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
