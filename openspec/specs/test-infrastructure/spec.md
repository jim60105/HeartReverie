# Test Infrastructure

## Purpose

Test runner configuration, file conventions, and isolation guarantees for both backend and frontend test execution.

## Requirements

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

### Requirement: Test isolation
Each test case SHALL be independent and not rely on shared mutable state or execution order.

#### Scenario: Tests run in any order
- **WHEN** tests are executed in a different order
- **THEN** all tests still pass without side effects from other tests

### Requirement: Coverage command outputs SHALL support CI reuse
Coverage task outputs SHALL use stable file paths and machine-readable formats so CI can reuse the same artifacts without duplicating logic, including a canonical merged `coverage.lcov` report at the repository root.

#### Scenario: CI consumes local coverage outputs
- **WHEN** CI invokes the same aggregate coverage command used locally
- **THEN** CI SHALL read backend and frontend coverage artifacts from the documented output paths
- **AND** CI SHALL consume the canonical root `coverage.lcov` merged report produced by the aggregate command
- **AND** CI SHALL evaluate the same threshold result as local execution

### Requirement: Failing steps fail their test without hiding later steps

The backend test harness SHALL run the steps of a test in order, SHALL run the remaining steps after one fails, and SHALL report the test as failed when any step failed.

#### Scenario: One step fails
- **WHEN** the first of two steps throws
- **THEN** the second step still runs
- **AND** the runner exits non-zero

### Requirement: Script helper runs on the current runtime

The backend test harness SHALL provide a helper that runs a script in a child process of the runtime executing the tests, passes on the inherited environment together with the given variables, and returns the exit code, standard output and standard error.

#### Scenario: Script helper reports the child result
- **WHEN** a test runs a script that exits with a non-zero code
- **THEN** the helper returns that code with the captured standard output and standard error

### Requirement: Package scripts SHALL include coverage-specific commands
The root `package.json` script catalog SHALL define separate coverage commands for backend and frontend test suites, plus an aggregate coverage check command that contributors can run without custom shell scripting.

#### Scenario: Coverage commands are discoverable in the script list
- **WHEN** contributors inspect the `package.json` scripts
- **THEN** they SHALL find named coverage commands for backend, frontend, and aggregate checks

#### Scenario: Aggregate command executes both layers
- **WHEN** contributors run the aggregate coverage command
- **THEN** it SHALL execute backend and frontend coverage commands in a deterministic sequence
