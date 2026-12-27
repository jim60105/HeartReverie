# Spec Delta

## ADDED Requirements

### Requirement: Slow responses are not cut off by the server

The server SHALL keep an HTTP request open while its handler is still working, with no idle limit of its own.

#### Scenario: Handler is silent for longer than ten seconds
- **WHEN** a handler takes 15 seconds before producing its first byte
- **THEN** the client receives the complete response

### Requirement: Silent model responses are not cut off

The server SHALL NOT end an upstream model request because the provider sends no data for some time. A client abort still ends it.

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
