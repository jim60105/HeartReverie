# Spec Delta

## ADDED Requirements

### Requirement: Relative import specifiers

All internal imports within the `writer/` directory SHALL use `.ts` file extensions in their import specifiers. Bare specifiers without extensions SHALL NOT be used for local module imports.

#### Scenario: Internal imports use .ts extension
- **WHEN** a TypeScript file under `writer/` imports another local module
- **THEN** the import path SHALL end with `.ts` (e.g., `import { safePath } from "./lib/utils.ts"`)

#### Scenario: Bun resolves .ts imports
- **WHEN** the Bun runtime loads a module with a `.ts` import specifier
- **THEN** the module SHALL resolve and load without errors

## REMOVED Requirements

### Requirement: Import path convention

**Reason**: Replaced by `Relative import specifiers`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Relative import specifiers` in this specification.
