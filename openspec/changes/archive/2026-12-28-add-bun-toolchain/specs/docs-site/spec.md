# Spec Delta

## ADDED Requirements

### Requirement: Documentation SHALL need no dependency or build step

Documentation tooling SHALL NOT add any dependency to the root `package.json`, SHALL NOT add a manifest under `docs/`, and SHALL NOT add any build step that is required to view the documentation. The contributor-side `npx docsify-cli serve docs` invocation is explicitly opt-in and does not count as a required dependency.

#### Scenario: No package.json is added
- **WHEN** an auditor runs `find docs -name package.json`
- **THEN** the output SHALL be empty

#### Scenario: No documentation packages in the root manifest
- **WHEN** an auditor searches the root `package.json` for `docsify`
- **THEN** no match SHALL be found

## REMOVED Requirements

### Requirement: Docs tooling SHALL add zero runtime dependencies

**Reason**: Replaced by `Documentation SHALL need no dependency or build step`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Documentation SHALL need no dependency or build step` in this specification.
