# Spec Delta

## ADDED Requirements

### Requirement: Bun executes the backend

The backend SHALL run on Bun and SHALL NOT require a `Deno` global in the core or in built-in plugins.

#### Scenario: Server starts
- **WHEN** `bun run start` is executed after `bun install`
- **THEN** the server accepts plain HTTP requests on the configured port

#### Scenario: Plugin needs the Deno global
- **WHEN** an external plugin calls the `Deno` global while it registers
- **THEN** that plugin is reported as failed
- **AND** the server and the other plugins start
