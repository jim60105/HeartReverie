# Spec Delta

## ADDED Requirements

### Requirement: Created files are group-writable

Every `writeFile()` and creating `open()` call in the backend MUST include `{ mode: 0o664 }` in its options so that created files are owner-rw, group-rw, and other-r. This ensures files are group-readable and group-writable for OpenShift arbitrary UID compatibility.

Affected files:
- `writer/lib/chat-shared.ts`
- `writer/routes/chapters.ts`
- `writer/routes/lore.ts`
- `writer/routes/prompt.ts`

#### Scenario: open in chat-shared uses mode 0o664
- **WHEN** `writer/lib/chat-shared.ts` calls `open()` in a creating mode to create a chapter file
- **THEN** the call MUST include `mode: 0o664` in its options

#### Scenario: writeTextFile in chapters route uses mode 0o664
- **WHEN** `writer/routes/chapters.ts` calls `writeFile()` to save chapter content
- **THEN** the call MUST include `{ mode: 0o664 }` in its options

#### Scenario: writeTextFile in lore route uses mode 0o664
- **WHEN** `writer/routes/lore.ts` calls `writeFile()` to save a lore passage
- **THEN** the call MUST include `{ mode: 0o664 }` in its options

#### Scenario: writeTextFile in prompt route uses mode 0o664
- **WHEN** `writer/routes/prompt.ts` calls `writeFile()` to save a prompt template
- **THEN** the call MUST include `{ mode: 0o664 }` in its options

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
