# Spec Delta

## ADDED Requirements

### Requirement: Package scripts SHALL include coverage-specific commands
The root `package.json` script catalog SHALL define separate coverage commands for backend and frontend test suites, plus an aggregate coverage check command that contributors can run without custom shell scripting.

#### Scenario: Coverage commands are discoverable in the script list
- **WHEN** contributors inspect the `package.json` scripts
- **THEN** they SHALL find named coverage commands for backend, frontend, and aggregate checks

#### Scenario: Aggregate command executes both layers
- **WHEN** contributors run the aggregate coverage command
- **THEN** it SHALL execute backend and frontend coverage commands in a deterministic sequence

## REMOVED Requirements

### Requirement: Test task catalog SHALL include coverage-specific commands

**Reason**: Replaced by `Package scripts SHALL include coverage-specific commands`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Package scripts SHALL include coverage-specific commands` in this specification.
