# container-file-permissions

## MODIFIED Requirements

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
