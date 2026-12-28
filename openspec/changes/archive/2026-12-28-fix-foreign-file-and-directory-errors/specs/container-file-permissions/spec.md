# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Route file writes ignore the umask

Story initialization, lore passage writes, prompt template writes and the lore files copied by a story branch SHALL leave a file that the server owns with mode `0o664` regardless of the process umask, whether or not the file existed before.

#### Scenario: New file under a restrictive umask
- **WHEN** a story is initialized, a lore passage or prompt template is created, or a story with lore is branched while the process umask is `0022`
- **THEN** each written file has mode `0664`

#### Scenario: Existing file with a narrower mode
- **WHEN** a lore passage or prompt template whose file belongs to the server and has mode `0600` is saved again
- **THEN** the file has mode `0664`

## REMOVED Requirements

### Requirement: Runtime directory creation permissions
**Reason**: It names `writer/lib/chat-shared.ts`, which creates no directory, and covers every `mkdir()` call, although the image and plugin directories are created without a mode.
**Migration**: "Mode of directories created at runtime" states the rule for story, lore and prompt directories with the right file.
