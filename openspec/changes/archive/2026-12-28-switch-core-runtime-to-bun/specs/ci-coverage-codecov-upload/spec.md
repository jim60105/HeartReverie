# Spec Delta

## MODIFIED Requirements

### Requirement: CI SHALL generate an LCOV coverage report for backend tests
The CI workflow SHALL execute backend tests with coverage instrumentation and produce an LCOV report file at `coverage.lcov`.

#### Scenario: Coverage report is generated during CI
- **WHEN** the CI workflow runs on push, pull request, or workflow_dispatch
- **THEN** backend tests are executed with coverage enabled
- **AND** an LCOV file is generated at `coverage.lcov` for subsequent upload
