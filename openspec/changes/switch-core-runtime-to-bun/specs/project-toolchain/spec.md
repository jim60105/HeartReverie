# Spec Delta

## ADDED Requirements

### Requirement: Package scripts are the task entry points

The root `package.json` SHALL provide scripts to start the server, build and serve the reader, run backend and frontend tests, measure coverage, format and lint.

#### Scenario: Full test run
- **WHEN** `bun run test` is executed
- **THEN** the backend and frontend suites both run
- **AND** the command exits non-zero if either fails

#### Scenario: Reader build
- **WHEN** `bun run build:reader` is executed
- **THEN** the reader is type-checked and then built into `reader-dist/`
- **AND** a type error stops the build
