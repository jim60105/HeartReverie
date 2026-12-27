# Spec Delta

## MODIFIED Requirements

### Requirement: deno.json SHALL declare an explicit lint configuration scoped to source code

The repository's `deno.json` SHALL contain a top-level `lint` block enabled with the `"recommended"` tag. Its `rules.exclude` array SHALL contain `"require-await"`, `"no-import-prefix"`, and `"no-unversioned-import"`, intentional project policy aligned with the sibling `HeartReverie_Plugins` repo. `lint.include` SHALL be exactly `**/*.ts`, `**/*.tsx`, `**/*.js`, and `**/*.jsx`; `lint.exclude` SHALL cover generated, vendored, story-data, theme, and archived-change paths.

#### Scenario: deno lint runs successfully
- **WHEN** a contributor runs `deno lint` at the repository root
- **THEN** the command SHALL execute against the configured `lint.include` paths and SHALL exit with code 0
- **AND** the `"recommended"` tag SHALL be enabled through `lint.rules.tags`

#### Scenario: deno lint does not flag intentional async signatures
- **WHEN** `deno lint` is invoked and source files contain `async` functions without `await` (e.g., route handlers, plugin hooks, mock fetch responses)
- **THEN** the `require-await` rule SHALL NOT raise any diagnostic, because it is excluded in `lint.rules.exclude`

#### Scenario: deno lint does not flag explicit-version jsr:/npm: imports
- **WHEN** `deno lint` is invoked and source files contain direct `jsr:@scope/pkg@^x.y.z` or `npm:pkg@^x.y.z` import specifiers
- **THEN** the `no-import-prefix` and `no-unversioned-import` rules SHALL NOT raise any diagnostic, because they are excluded in `lint.rules.exclude`

#### Scenario: deno lint does not scan user story data or generated output
- **WHEN** `deno lint` is invoked
- **THEN** no file inside `playground/`, `themes/`, `reader-dist/`, `coverage/`, `**/node_modules/`, `**/vendor/`, or `openspec/changes/archive/` SHALL be scanned

#### Scenario: deno lint does NOT cover .vue SFCs
- **WHEN** `deno lint` is invoked at the repository root
- **THEN** no `.vue` file SHALL be linted, because Deno's linter does not parse Vue Single-File Components; Vue type/behaviour coverage is delegated to `vue-tsc` (run via `bun run build:reader`) and Vitest
