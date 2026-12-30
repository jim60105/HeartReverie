# Proposal

## Why

Startup and resend currently trust directory names. Moving guessed files or recursively removing an unrelated directory can destroy the only copy of a chapter.

## What Changes

- Require independent ownership evidence for a transaction and its files before recovery or cleanup.
- Restore pre-commit originals across process interruption and keep committed replacements.
- **BREAKING**: Leave legacy, linked or ambiguous state untouched for manual resolution. Keep reader-only startup passive.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-editing`: Narrow automatic recovery to proven resend state.

## Impact

Core filesystem transaction, replacement finalization, writer startup and synthetic restart tests. No file migration.

## Batch: Core integrity

depends-on: none

Code conflicts: guard-story-mutations extends its lock boundary. retain-partial-resends extends the replacement inventory and outcome. Sequence both after this change.
