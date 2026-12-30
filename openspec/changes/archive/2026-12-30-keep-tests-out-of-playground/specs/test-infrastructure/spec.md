# Spec delta: test-infrastructure

## ADDED Requirements

### Requirement: Backend tests stay out of the story data

The backend tests SHALL use a temporary data directory instead of `playground/` of the checkout. A guard that is loaded before every backend test file SHALL refuse a call through the default import of `node:fs/promises` that names a path below that directory, and SHALL fail the test file that caused it.

#### Scenario: Data directory of the server modules
- **WHEN** a backend test imports `PLAYGROUND_DIR` from `writer/lib/config.ts`
- **THEN** the path SHALL lie outside of `playground/` of the checkout

#### Scenario: Direct access
- **WHEN** a test reads, writes, copies to, renames or deletes a path below `playground/` of the checkout with a function of this import, given as an absolute path, a relative path or a `file:` URL
- **THEN** the call SHALL be rejected before it reaches the file system

#### Scenario: Code under test hides the error
- **WHEN** the refused call was caught, and every assertion of the test file holds
- **THEN** the run of the test file SHALL fail all the same and name the refused call
