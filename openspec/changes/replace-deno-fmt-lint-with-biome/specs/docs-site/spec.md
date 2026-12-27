# Spec Delta

## ADDED Requirements

### Requirement: Formatter SHALL keep docs/ out of scope

The formatter configuration SHALL NOT include HTML or Markdown files, so that no file under `docs/` is reformatted.

#### Scenario: Formatter does not modify the docs site bootstrap
- **WHEN** a contributor runs `bun run fmt` at the repository root
- **THEN** `docs/index.html` SHALL NOT be modified

## REMOVED Requirements

### Requirement: deno.json SHALL keep docs/ out of fmt scope explicitly

**Reason**: Replaced by `Formatter SHALL keep docs/ out of scope`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Formatter SHALL keep docs/ out of scope` in this specification.
