# Spec Delta

## MODIFIED Requirements

### Requirement: Process umask is set at startup

The container `CMD` and `scripts/serve.sh` MUST set `umask 0002` at process start, before the server serves requests. The Containerfile SHALL do this through its final-stage `CMD`, and `scripts/serve.sh` SHALL insert a `umask 0002` line after `set -euo pipefail` and before `exec bun …`. Because `mkdir` honours the inherited umask, directories created at runtime with `mkdir({ recursive: true, mode: 0o775 })` keep group-write semantics under OpenShift arbitrary UID + GID 0.

#### Scenario: Containerfile CMD includes umask 0002

- **WHEN** the root `Containerfile` final-stage `CMD` JSON array is examined
- **THEN** the `sh -c` argument string SHALL contain the substring `umask 0002` followed by `exec bun`
- **AND** the final-stage `CMD` SHALL be `["sh", "-c", "umask 0002 && exec bun --no-install --no-env-file writer/server.ts"]`

#### Scenario: scripts/serve.sh sets umask 0002

- **WHEN** `scripts/serve.sh` is read top-to-bottom
- **THEN** there SHALL be a `umask 0002` line after `set -euo pipefail` that runs before the final `exec bun …` line

#### Scenario: Runtime-created directory is group-writable

- **WHEN** the running container creates a directory at runtime via code that calls `mkdir(path, { recursive: true, mode: 0o775 })`
- **THEN** the resulting directory mode SHALL include the group-write bit (`0o775`, NOT `0o755`)
