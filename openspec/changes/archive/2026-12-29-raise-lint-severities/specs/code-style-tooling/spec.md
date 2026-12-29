# Spec Delta

## MODIFIED Requirements

### Requirement: biome.json SHALL declare an explicit lint configuration scoped to source code

The repository's `biome.json` SHALL enable the recommended lint rules, list every rule the project disables, and limit linting to `.ts`, `.tsx`, `.js`, and `.jsx` files. It SHALL give error severity to every rule that must fail the command and is milder by default. The linter SHALL use the same path exclusions as the formatter. Lint errors SHALL fail the command; warnings SHALL NOT.

#### Scenario: Clean tree passes
- **WHEN** a contributor runs `bun run lint` on a clean checkout
- **THEN** the command SHALL exit with code 0

#### Scenario: Lint error fails the command
- **WHEN** a source file violates an enabled rule of error severity
- **THEN** `bun run lint` SHALL exit non-zero and identify the file and rule

#### Scenario: Rules of the former linter fail the command
- **WHEN** a source file contains an explicit `any`, an unused variable, a `let` that is never reassigned, or a `var`
- **THEN** `bun run lint` SHALL exit non-zero and identify the file and rule

#### Scenario: Suppression carries a reason
- **WHEN** a suppression comment has no reason
- **THEN** `bun run lint` SHALL report it
