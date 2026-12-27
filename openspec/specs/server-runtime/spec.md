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

### Requirement: Slow responses are not cut off by the server

The server SHALL keep an HTTP request open while its handler is still working, with no idle limit of its own.

#### Scenario: Handler is silent for longer than ten seconds
- **WHEN** a handler takes 15 seconds before producing its first byte
- **THEN** the client receives the complete response

### Requirement: Silent model responses are not cut off

The core SHALL NOT end its chat and plugin-action requests to the model provider because the provider sends no data for some time. A client abort still ends them.

#### Scenario: Provider is silent before the response headers
- **WHEN** the provider sends nothing for longer than the runtime's default idle limit and then answers
- **THEN** the answer is used

#### Scenario: Provider pauses in the middle of the stream
- **WHEN** the provider pauses for longer than that limit after the first chunk
- **THEN** the chunks after the pause are used as well

### Requirement: External plugins may use jsr and npm import specifiers

The server SHALL resolve `jsr:` and `npm:` specifiers in plugin backend modules to installed packages, first from the plugin's location and then from the core installation. It SHALL NOT download packages at run time.

#### Scenario: Package is installed with the core
- **WHEN** a plugin without its own packages imports `jsr:@std/yaml@^1`
- **THEN** the plugin loads with the core's installed copy

#### Scenario: Plugin has its own copy
- **WHEN** a package is installed next to the plugin
- **THEN** that copy is used

#### Scenario: Package is not installed
- **WHEN** a specifier names a package that is installed in neither place
- **THEN** that plugin fails to load with an error naming the specifier
- **AND** the other plugins still load

### Requirement: Bun executes the backend

The backend SHALL run on Bun and SHALL NOT require a `Deno` global in the core or in built-in plugins.

#### Scenario: Server starts
- **WHEN** `bun run start` is executed after `bun install`
- **THEN** the server accepts plain HTTP requests on the configured port

#### Scenario: Plugin needs the Deno global
- **WHEN** an external plugin calls the `Deno` global while it registers
- **THEN** that plugin is reported as failed
- **AND** the server and the other plugins start
