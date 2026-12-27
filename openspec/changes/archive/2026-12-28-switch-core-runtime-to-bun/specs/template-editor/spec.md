# Spec Delta

## MODIFIED Requirements

### Requirement: Vento helper drift CI check

The repository SHALL ship `scripts/check-vento-helpers.ts` which compares the `VENTO_HELPERS` const exported from `reader-src/src/lib/template.ts` against the actual filter set registered on `ventoEnv` and SHALL exit non-zero when the set difference is non-empty.

#### Scenario: Matching sets pass

- **GIVEN** `VENTO_HELPERS` lists exactly the filters registered on `ventoEnv`
- **WHEN** CI runs `bun run check:vento-helpers`
- **THEN** the script exits with status `0`

#### Scenario: Missing helper fails CI

- **GIVEN** `ventoEnv` registers a new filter `foo` not in `VENTO_HELPERS`
- **WHEN** CI runs the check script
- **THEN** the script exits non-zero
- **AND** the output names the missing helper

### Requirement: Bundled default fixture

The engine SHALL ship a `writer/fixtures/template-preview.json` fixture inside the container image, containing at minimum `series_name`, `story_name`, `user_input`, `isFirstRound: false`, `previous_context[]`, `lore`, and `pluginVariables` keys with representative example values.

#### Scenario: Fixture file is present after build

- **WHEN** the engine container is built and started
- **THEN** the path `writer/fixtures/template-preview.json` exists inside the container
- **AND** the file is valid JSON parseable by `JSON.parse`
