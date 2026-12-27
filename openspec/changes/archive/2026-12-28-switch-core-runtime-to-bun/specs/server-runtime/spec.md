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

## MODIFIED Requirements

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
