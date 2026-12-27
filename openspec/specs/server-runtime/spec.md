# server-runtime Specification

## Purpose
Defines the guarantees the backend server keeps regardless of the JavaScript runtime that executes it.

## Requirements

### Requirement: Filesystem failures are classified by error code

The backend SHALL treat a filesystem failure as "missing" only when its error code is `ENOENT`, and as "already exists" only when its code is `EEXIST`, independent of the runtime's error classes.

#### Scenario: Missing file uses the fallback
- **WHEN** a library read targets a path that does not exist
- **THEN** the documented fallback for a missing file applies

#### Scenario: Permission failure is not a missing file
- **WHEN** a library read fails with code `EACCES`
- **THEN** the failure is reported as an error and the missing-file fallback does not apply
