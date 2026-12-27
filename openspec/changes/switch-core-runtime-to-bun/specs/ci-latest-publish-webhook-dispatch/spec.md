# Spec Delta

## MODIFIED Requirements

### Requirement: Plugin checks gate the exported build context

The `plugins` job SHALL run the ordered plugin gates before publication and build from a clean archive of the checked commit.

#### Scenario: Checks and export succeed

- **WHEN** the plugin checkout is ready
- **THEN** the job uses Bun `1.4.4` and runs `bun install --frozen-lockfile`, `bun run test`, `bun run test:coverage`, `bun run coverage:gate`, `bun run fmt:check`, and `bun run lint` in `plugins/` in that order
- **AND** it extracts `git -C plugins archive HEAD` into a clean directory and uses that directory as the context and its `Containerfile` as the build recipe
- **AND** repository history, generated coverage, and dependencies installed by the gates are excluded from that context

#### Scenario: A plugin check fails

- **WHEN** any gate exits nonzero
- **THEN** the job fails and no later gate, export, or publish step runs
