# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Runtime file creation permissions

**Reason**: Replaced by `Created files are group-writable`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Created files are group-writable` in this specification.
