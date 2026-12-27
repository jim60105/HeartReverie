# Spec Delta

## ADDED Requirements

### Requirement: Failing steps fail their test without hiding later steps

The backend test harness SHALL run the steps of a test in order, SHALL run the remaining steps after one fails, and SHALL report the test as failed when any step failed.

#### Scenario: One step fails
- **WHEN** the first of two steps throws
- **THEN** the second step still runs
- **AND** the runner exits non-zero

#### Scenario: Script helper reports the child result
- **WHEN** a test runs a script that exits with a non-zero code
- **THEN** the helper returns that code with the captured standard output and standard error
