# Spec Delta

## ADDED Requirements

### Requirement: biome.json SHALL declare an explicit formatter configuration

The repository's `biome.json` SHALL set the formatter options explicitly and SHALL include TypeScript, JavaScript, JSON, JSONC, YAML, YML, and CSS files. Markdown and `.vue` files, files that Git ignores, hidden paths other than `.github/`, and vendored, theme, Helm-template, and archived-change paths SHALL stay outside its scope. The formatter options and lint rules SHALL match the sibling `HeartReverie_Plugins` repository.

#### Scenario: Formatter options pin the code style
- **WHEN** `biome.json` is read
- **THEN** it SHALL set two-space indentation, line width 100, double quotes, and semicolons

#### Scenario: Clean tree passes
- **WHEN** a contributor runs `bun run fmt` on a clean checkout and then runs `bun run fmt:check`
- **THEN** the second command SHALL exit with code 0

#### Scenario: Formatting drift is reported
- **WHEN** `bun run fmt:check` runs and a file such as `reader-src/tsconfig.json` or one under `.github/workflows/` has formatting drift
- **THEN** the command SHALL exit non-zero and identify the file

#### Scenario: Excluded paths are not modified
- **WHEN** `bun run fmt` is invoked at the repository root
- **THEN** no `.md` or `.vue` file and no file inside `.worktrees/`, `playground/`, `themes/`, `reader-dist/`, `coverage/`, `**/node_modules/`, `**/vendor/`, `helm/heart-reverie/templates/`, or `openspec/changes/archive/` SHALL be modified

#### Scenario: Linked worktree does not disturb the check
- **WHEN** a linked worktree under `.worktrees/` holds its own `biome.json` and `bun run fmt:check` runs at the repository root
- **THEN** the command SHALL check only the files of the repository root

### Requirement: biome.json SHALL declare an explicit lint configuration scoped to source code

The repository's `biome.json` SHALL enable the recommended lint rules, list every rule the project disables, and limit linting to `.ts`, `.tsx`, `.js`, and `.jsx` files. The linter SHALL use the same path exclusions as the formatter. Lint errors SHALL fail the command; warnings SHALL NOT.

#### Scenario: Clean tree passes
- **WHEN** a contributor runs `bun run lint` on a clean checkout
- **THEN** the command SHALL exit with code 0

#### Scenario: Lint error fails the command
- **WHEN** a source file violates an enabled rule of error severity
- **THEN** `bun run lint` SHALL exit non-zero and identify the file and rule

#### Scenario: Suppression carries a reason
- **WHEN** a suppression comment has no reason
- **THEN** `bun run lint` SHALL report it

### Requirement: Package scripts SHALL expose fmt and lint

The `package.json` scripts SHALL define `fmt` (writes formatting), `fmt:check` (reports drift without writing), and `lint`. Contributors SHALL be able to run each with `bun run <name>` from the repository root.

#### Scenario: Contributor formats the tree
- **WHEN** a contributor runs `bun run fmt`
- **THEN** files in scope SHALL be rewritten in the configured style

#### Scenario: Check does not write
- **WHEN** a contributor runs `bun run fmt:check` on a tree with drift
- **THEN** the command SHALL exit non-zero and SHALL NOT modify any file

## MODIFIED Requirements

### Requirement: CI SHALL run fmt and lint on every push and pull request

The GitHub Actions CI workflow (`.github/workflows/ci.yaml`) SHALL include a job running `bun run fmt:check` then `bun run lint`, on the `test` job's triggers: push to `master`, pull requests targeting `master`, and `workflow_dispatch`. The job SHALL exit non-zero if either command fails, marking the pull request's checks list red. Branch-protection rulesets turning a red build into a hard merge block are RECOMMENDED but NOT part of this capability (repo-admin configuration).

#### Scenario: The job needs only Bun
- **WHEN** the `fmt-lint` job runs
- **THEN** it SHALL set up Bun and install the locked packages, and SHALL NOT set up Deno

#### Scenario: CI marks the build red on a pull request with formatting drift
- **WHEN** a pull request is opened that contains a file not formatted according to `biome.json`
- **THEN** the CI `fmt-lint` job SHALL exit non-zero and SHALL be reported as a failing check on the pull request

#### Scenario: CI marks the build red on a pull request with lint violations
- **WHEN** a pull request is opened that introduces a lint violation under the configured rule set
- **THEN** the CI `fmt-lint` job SHALL exit non-zero and SHALL be reported as a failing check on the pull request

### Requirement: AGENTS.md SHALL document the fmt and lint contributor workflow

The root `AGENTS.md` SHALL contain a `### Before finalizing a change` subsection, parallel in title and wording to the sibling `HeartReverie_Plugins` repo's AGENTS.md, instructing contributors (human and AI) to run `bun run fmt` and `bun run lint`. It SHALL note CI runs `bun run fmt:check` and `bun run lint` on every PR/push, that Markdown is excluded from the configured scope, and that every suppression MUST have the form `// biome-ignore lint/<group>/<rule>: <reason>`.

#### Scenario: Contributor reads AGENTS.md before submitting a change
- **WHEN** a contributor opens `AGENTS.md` at the repository root
- **THEN** they SHALL find, under the `## Code Style` section, a `### Before finalizing a change` subsection that names both `bun run fmt` and `bun run lint` as required pre-commit steps for human and AI contributors, names the CI commands (`bun run fmt:check`, `bun run lint`), states that failures mark the build red (without claiming the build is a hard merge block) while branch-protection rulesets are recommended but out of scope, notes that Markdown is excluded from the configured scope, and states that a suppression has the form `// biome-ignore lint/<group>/<rule>: <reason>`

## REMOVED Requirements

### Requirement: deno.json SHALL declare an explicit fmt configuration that codifies the existing code style

**Reason**: Replaced by `biome.json SHALL declare an explicit formatter configuration`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `biome.json SHALL declare an explicit formatter configuration` in this specification.

### Requirement: deno.json SHALL declare an explicit lint configuration scoped to source code

**Reason**: Replaced by `biome.json SHALL declare an explicit lint configuration scoped to source code`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `biome.json SHALL declare an explicit lint configuration scoped to source code` in this specification.

### Requirement: deno.json SHALL expose fmt and lint as named tasks

**Reason**: Replaced by `Package scripts SHALL expose fmt and lint`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Package scripts SHALL expose fmt and lint` in this specification.
