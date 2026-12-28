# Spec Delta

## MODIFIED Requirements

### Requirement: Test runner configuration
The project SHALL include a test runner configuration that supports both backend (server-side) and frontend test execution from a single command.

#### Scenario: Run all tests
- **WHEN** the developer executes the test command
- **THEN** the backend tests under `tests/` and `scripts/__tests__/` and the frontend tests under `reader-src/src/` execute and report pass/fail results with exit code 0 on success, non-zero on failure

### Requirement: Test file convention

Tests of the backend, the backend modules of the built-in plugins, and the themes SHALL reside under `tests/`, mirroring the source directory structure, with the `_test.ts` or `.test.ts` suffix. Tests of scripts SHALL reside in `scripts/__tests__/`. Frontend tests, including those of the plugins' browser modules, SHALL use the `.test.ts` suffix in the `__tests__/` directories under `reader-src/src/`.

#### Scenario: Test file discovery
- **WHEN** the test runner scans the project
- **THEN** it discovers all files matching these suffixes in these directories

#### Scenario: Writer tests are TypeScript
- **WHEN** a developer creates a new test file for a writer backend module
- **THEN** the test file SHALL use the `_test.ts` suffix and be written in TypeScript with proper type annotations
