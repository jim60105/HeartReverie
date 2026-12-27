# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Stock Deno gitignore coverage`
- TO: `### Requirement: Stock Bun gitignore coverage`

## MODIFIED Requirements

### Requirement: Stock Bun gitignore coverage

The root `.gitignore` file SHALL include standard Bun ignore patterns in addition to existing project-specific entries. The standard patterns SHALL cover at minimum: `node_modules/`, coverage output, IDE/editor files, and OS-generated files.

#### Scenario: Merged gitignore content
- **WHEN** the root `.gitignore` is updated
- **THEN** it SHALL contain all existing project-specific entries (`.env`, `.certs/`, `playground/`, `**/current-status.yaml`, `.coverage/`) plus standard Bun ignore patterns
