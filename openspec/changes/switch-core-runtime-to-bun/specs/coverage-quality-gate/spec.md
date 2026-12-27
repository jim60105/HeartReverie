# Spec Delta

## MODIFIED Requirements

### Requirement: Coverage tasks SHALL exist for backend, frontend, and aggregate execution
The repository SHALL define explicit `package.json` scripts for backend coverage, frontend coverage, and an aggregate command that executes both coverage flows, merges their coverage artifacts into a canonical root `coverage.lcov` report, and produces a combined line-coverage result.

#### Scenario: Developer runs backend coverage task
- **WHEN** a developer executes the backend coverage task defined in `package.json`
- **THEN** backend tests SHALL run with coverage instrumentation and emit a backend coverage artifact

#### Scenario: Developer runs frontend coverage task
- **WHEN** a developer executes the frontend coverage task defined in `package.json`
- **THEN** frontend tests SHALL run with coverage instrumentation and emit a frontend coverage artifact

#### Scenario: Developer runs aggregate coverage task
- **WHEN** a developer executes the aggregate coverage task defined in `package.json`
- **THEN** backend and frontend coverage flows SHALL both execute
- **AND** the task SHALL merge the backend and frontend coverage artifacts into the canonical root `coverage.lcov` report
- **AND** the task SHALL use that merged report to compute the combined line-coverage result used for gating
