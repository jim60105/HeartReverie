# Spec Delta

## MODIFIED Requirements

### Requirement: Lint pipeline uses compile() AST path

The engine SHALL expose `ventoEnv.compile(source, filename?, defaults?): VentoTemplate` (synchronous, parse-only), typed by the declarations that the `ventojs` package ships, and the lint pipeline SHALL use `compile()` rather than `runString()` (dry-run) to collect parse-time diagnostics. The pipeline SHALL preserve the parsed AST for downstream consumers (variable AST walk, future lint rules).

#### Scenario: compile() catches parse-time SourceError

- **GIVEN** a template that includes nested `{{ message }}` blocks
- **WHEN** the lint pipeline calls `ventoEnv.compile(source, "<lint>")` (sync)
- **THEN** the call throws a `SourceError` whose `name === "SourceError"`
- **AND** the lint pipeline maps this to a `vento.message-nested` diagnostic

#### Scenario: compile() does not invoke filesystem IO

- **WHEN** the lint pipeline parses a template referencing variables it does not have
- **THEN** the call throws a parse error OR returns an AST (no execution)
- **AND** no filesystem reads occur, because only the in-memory source is parsed
