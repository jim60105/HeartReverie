# Template editor

## MODIFIED Requirements

### Requirement: Vento helper drift CI check

The repository SHALL ship `scripts/check-vento-helpers.ts` which compares the `VENTO_HELPERS` const exported from `reader-src/src/lib/template.ts` against the actual filter set registered on `ventoEnv`, and the `TEMPLATE_FILTERS` const of the same file against the one in `writer/lib/vento-helpers.ts`. It SHALL exit non-zero when the names of either pair differ.

#### Scenario: Matching sets pass

- **GIVEN** `VENTO_HELPERS` lists exactly the filters registered on `ventoEnv`, and both `TEMPLATE_FILTERS` list the same names
- **WHEN** CI runs `bun run check:vento-helpers`
- **THEN** the script exits with status `0`

#### Scenario: Missing helper fails CI

- **GIVEN** `ventoEnv` registers a new filter `foo` not in `VENTO_HELPERS`
- **WHEN** CI runs the check script
- **THEN** the script exits non-zero
- **AND** the output names the missing helper

#### Scenario: Different lists of allowed filters fail CI

- **GIVEN** `TEMPLATE_FILTERS` of the reader lacks a name that the backend allows
- **WHEN** CI runs the check script
- **THEN** the script exits non-zero and prints both lists
