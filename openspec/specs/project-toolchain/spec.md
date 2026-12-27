# project-toolchain Specification

## Purpose
Defines the dependency manifest, lockfile, package scripts and static type checking of the core repository.

## Requirements

### Requirement: One lockfile pins every dependency

The core repository SHALL declare backend and frontend dependencies in the root `package.json` and pin them in `bun.lock`.

#### Scenario: Clean install is reproducible
- **WHEN** `bun install --frozen-lockfile` runs in a clean checkout
- **THEN** it exits 0 and leaves `bun.lock` unchanged

#### Scenario: Manifest and lockfile disagree
- **WHEN** a dependency range in `package.json` is changed without updating `bun.lock`
- **THEN** `bun install --frozen-lockfile` exits non-zero

### Requirement: Type checking is a separate gate

The `typecheck` package script SHALL type-check the backend, built-in plugins, scripts and backend tests in strict mode, because the runtime executes TypeScript without checking it.

#### Scenario: Type error fails the gate
- **WHEN** a file under `writer/` assigns a value of the wrong type
- **THEN** `bun run typecheck` exits non-zero and names the file

#### Scenario: CI runs the gate
- **WHEN** a pull request targets `master`
- **THEN** CI runs the `typecheck` script and fails if it exits non-zero

### Requirement: Package scripts are the task entry points

The root `package.json` SHALL provide scripts to start the server, build and serve the reader, run backend and frontend tests, measure coverage, format and lint.

#### Scenario: Full test run
- **WHEN** `bun run test` is executed
- **THEN** the backend and frontend suites both run
- **AND** the command exits non-zero if either fails

#### Scenario: Reader build
- **WHEN** `bun run build:reader` is executed
- **THEN** the reader is type-checked and then built into `reader-dist/`
- **AND** a type error in a `.ts` or `.vue` file under `reader-src/src/` stops the build, with and without Node.js on the machine

#### Scenario: Vue support is missing from the type check
- **WHEN** the compiler starts without its support for `.vue` files
- **THEN** the type check exits non-zero instead of reporting success
