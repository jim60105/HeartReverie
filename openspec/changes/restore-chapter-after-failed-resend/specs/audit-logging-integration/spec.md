# Audit logging integration

## MODIFIED Requirements

### Requirement: File operation logging

All file system operations performed by the backend (chapter writes, deletes and renames, story directory creation, prompt file saves, lore passage writes/deletes) SHALL be logged at `info` level with category `"file"`. Each entry SHALL include: operation type (`write`, `delete`, `rename`, `mkdir`), file path, and content length (for writes).

#### Scenario: Chapter write logged
- **WHEN** a new chapter file is written during chat execution
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "write", path: "...", bytes: N } }`

#### Scenario: Chapter delete logged
- **WHEN** the last chapter is deleted via the API, or a completed resend deletes the old chapter
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "delete", path: "..." } }`

#### Scenario: Lore passage write logged
- **WHEN** a lore passage is created or updated via the API
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "write", path: "...", bytes: N } }`

#### Scenario: Prompt file save logged
- **WHEN** the prompt template is saved via the API
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "write", path: "...", bytes: N } }`

#### Scenario: Chapter set aside or restored
- **WHEN** a resend sets the last chapter aside, or the server restores it
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "rename", path: "..." } }`
