# code-style-tooling Specification

## Purpose

Codifies the repository's formatting and linting conventions in `biome.json`, exposes them as `bun run` scripts, enforces them in CI, and documents the contributor workflow in `AGENTS.md`. Style options and lint rules match the sibling `HeartReverie_Plugins` repository.

## Requirements

### Requirement: deno.json SHALL declare an explicit fmt configuration that codifies the existing code style

The repository's `deno.json` SHALL contain a top-level `fmt` block that codifies the existing code style and mirrors the sibling `HeartReverie_Plugins` repo's scope. `fmt.include` SHALL be an extension-glob list of TypeScript, JavaScript, JSON, JSONC, YAML, YML, and CSS files; all Markdown files SHALL be excluded, along with generated, vendored, story-data, theme, Helm-template, and archived-change paths.

#### Scenario: fmt block pins the code style and exact scope

- **GIVEN** the repository's `deno.json`
- **WHEN** its top-level `fmt` block is read
- **THEN** it SHALL set `useTabs: false`, `indentWidth: 2`, `lineWidth: 100`, `singleQuote: false`, `semiColons: true`, and `proseWrap: "preserve"`
- **AND** `fmt.include` SHALL be exactly `**/*.ts`, `**/*.tsx`, `**/*.js`, `**/*.jsx`, `**/*.json`, `**/*.jsonc`, `**/*.yaml`, `**/*.yml`, and `**/*.css`
- **AND** `fmt.exclude` SHALL cover `**/*.md`, `**/node_modules/`, `**/vendor/`, `reader-dist/`, `coverage/`, `coverage.lcov`, `playground/`, `themes/`, `helm/heart-reverie/templates/` (Go template syntax is not parseable as YAML), and `openspec/changes/archive/`

#### Scenario: deno fmt --check passes on a clean tree
- **WHEN** a contributor runs `deno fmt` on a clean checkout and then runs `deno fmt --check`
- **THEN** the command SHALL exit with code 0 and report no files needing changes

#### Scenario: deno fmt does not touch Markdown files
- **WHEN** `deno fmt` is invoked at the repository root
- **THEN** no file with the `.md` extension SHALL be modified, including files in `docs/`, `themes/`, `plugins/`, `playground/`, `openspec/`, and the repository root (`README.md`, `CHANGELOG.md`, `AGENTS.md`, `system.md`)

#### Scenario: deno fmt does not touch user story data
- **WHEN** `deno fmt` is invoked at the repository root
- **THEN** no file inside `playground/` SHALL be modified

#### Scenario: deno fmt does not touch generated or vendored output
- **WHEN** `deno fmt` is invoked at the repository root
- **THEN** no file inside `reader-dist/`, `coverage/`, `**/node_modules/`, `**/vendor/`, `helm/heart-reverie/templates/`, or `openspec/changes/archive/` SHALL be modified

#### Scenario: deno fmt covers the frontend bootstrap script and source-adjacent configs
- **WHEN** `deno fmt --check` is invoked at the repository root and one of `reader-src/public/theme-boot.js`, `reader-src/tsconfig.json`, or a file under `.github/workflows/` contains formatting drift
- **THEN** the command SHALL exit non-zero and identify the offending file

#### Scenario: deno fmt does NOT enforce .vue SFC formatting
- **WHEN** `deno fmt` is invoked at the repository root
- **THEN** no file with the `.vue` extension SHALL be modified, because Deno's stable formatter does not handle Vue Single-File Components; `.vue` formatting is explicitly out of scope for this capability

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

### Requirement: deno.json SHALL expose fmt and lint as named tasks

The `deno.json` `tasks` block SHALL define three tasks: `fmt` (runs `deno fmt`), `fmt:check` (runs `deno fmt --check`), and `lint` (runs `deno lint`). Contributors SHALL be able to invoke each via `deno task <name>` from the repository root.

#### Scenario: Contributor formats the tree
- **WHEN** a contributor runs `deno task fmt`
- **THEN** the command SHALL execute `deno fmt` using the configuration from `deno.json` and SHALL exit with code 0 on success

#### Scenario: Contributor lints the tree
- **WHEN** a contributor runs `deno task lint`
- **THEN** the command SHALL execute `deno lint` using the configuration from `deno.json` and SHALL exit with code 0 when no lint violations are present

### Requirement: CI SHALL run fmt and lint on every push and pull request

The GitHub Actions CI workflow (`.github/workflows/ci.yaml`) SHALL include a job running `deno task fmt:check` then `deno task lint`, on the `test` job's triggers: push to `master`, pull requests targeting `master`, and `workflow_dispatch`. The job SHALL exit non-zero if either command fails, marking the pull request's checks list red. Branch-protection rulesets turning a red build into a hard merge block are RECOMMENDED but NOT part of this capability (repo-admin configuration).

#### Scenario: CI marks the build red on a pull request with formatting drift
- **WHEN** a pull request is opened that contains a file not formatted according to `deno.json`'s `fmt` configuration
- **THEN** the CI `fmt-lint` job SHALL exit non-zero and SHALL be reported as a failing check on the pull request

#### Scenario: CI marks the build red on a pull request with lint violations
- **WHEN** a pull request is opened that introduces a lint violation under the configured rule set
- **THEN** the CI `fmt-lint` job SHALL exit non-zero and SHALL be reported as a failing check on the pull request

### Requirement: AGENTS.md SHALL document the fmt and lint contributor workflow

The root `AGENTS.md` SHALL contain a `### Before finalizing a change` subsection, parallel in title and wording to the sibling `HeartReverie_Plugins` repo's AGENTS.md, instructing contributors (human and AI) to run `deno task fmt` and `deno task lint`. It SHALL note CI runs `deno fmt --check` and `deno lint` on every PR/push, that Markdown is excluded from the configured scope, and that every newly added `// deno-lint-ignore <rule>` directive MUST carry a trailing `-- <reason>` comment.

#### Scenario: Contributor reads AGENTS.md before submitting a change
- **WHEN** a contributor opens `AGENTS.md` at the repository root
- **THEN** they SHALL find, under the `## Code Style` section, a `### Before finalizing a change` subsection that names both `deno task fmt` and `deno task lint` as required pre-commit steps for human and AI contributors, names the CI commands (`deno fmt --check`, `deno lint`), states that failures mark the build red (without claiming the build is a hard merge block) while branch-protection rulesets are recommended but out of scope, notes that Markdown is excluded from the configured scope, and states the suppression-hygiene rule that newly added `// deno-lint-ignore` directives must carry a `-- <reason>` comment without retroactively requiring pre-existing untouched suppressions to be cleaned up
