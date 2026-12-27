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
