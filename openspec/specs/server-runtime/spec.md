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

### Requirement: Rate limits are counted per client address

The server SHALL supply the peer address of each connection to the rate limiter, so that requests from different addresses use separate counters.

#### Scenario: Two clients have separate counters
- **WHEN** one client address exhausts a limited route and another address then calls the same route
- **THEN** the first address receives HTTP 429 and the second is served

#### Scenario: Address comes from the connection
- **WHEN** a request arrives over a TCP connection
- **THEN** the address available to the rate limiter equals the peer address of that connection

### Requirement: Environment file supplies defaults only

On startup the server SHALL read `.env` from the working directory and set only variables that are not already defined. It SHALL NOT read `.env.local` or any other variant.

#### Scenario: Process environment wins
- **WHEN** a variable is defined both in the process environment and in `.env`
- **THEN** the process environment value is used

#### Scenario: File is absent
- **WHEN** no `.env` file exists
- **THEN** startup continues without an error
