# Gitignore Configuration

## Purpose

Ensures that the root `.gitignore` covers the project's own artifacts and the standard Bun, editor and operating system patterns.

## Requirements

### Requirement: Stock Bun gitignore coverage

The root `.gitignore` file SHALL include standard Bun ignore patterns in addition to existing project-specific entries. The standard patterns SHALL cover at minimum: `node_modules/`, coverage output, IDE/editor files, and OS-generated files. The project-specific entries SHALL cover `.worktrees/`, where changes are developed in parallel.

#### Scenario: Merged gitignore content
- **WHEN** the root `.gitignore` is updated
- **THEN** it SHALL contain all existing project-specific entries (`tmp/`, `.worktrees/`, `.env`, `.certs/`, `playground/`, `**/current-status.yaml`, `.coverage/`) plus standard Bun ignore patterns
