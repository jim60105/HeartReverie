# Spec Delta

## MODIFIED Requirements

### Requirement: Hook introspection CLI

The engine SHALL provide a package script `bun run introspect:hooks` (backed by `scripts/introspect-hooks.ts`) that loads the `PluginManager`, queries `HookDispatcher.introspect()`, gathers strip-tag declarations and `PIPELINE_FIELDS`, and writes a JSON document to stdout with the SAME shape as the HTTP route response. The CLI SHALL exit `0` on success and SHALL NOT write secrets, environment variables, or passphrases to either stdout or stderr.

#### Scenario: CLI dump shape matches HTTP route
- **WHEN** `bun run introspect:hooks` is invoked after the engine has loaded the same plugin set served by the HTTP route
- **THEN** the JSON written to stdout SHALL contain the same top-level keys (`backend`, `manifestDeclarations`, `stripTags`, `pipelineFields`, `generatedAt`) and the `backend`, `manifestDeclarations`, `stripTags`, and `pipelineFields` values SHALL deep-equal those returned by the HTTP route for the same plugin set

#### Scenario: CLI does not leak secrets
- **WHEN** `bun run introspect:hooks` runs in an environment where `PASSPHRASE` is set
- **THEN** the stdout and stderr output SHALL NOT contain the passphrase value
