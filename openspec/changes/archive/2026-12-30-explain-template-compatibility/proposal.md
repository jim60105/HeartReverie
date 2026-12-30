# Proposal

## Why

Operators can unknowingly run with a different prompt in a container. Authors need to distinguish an unavailable write, a template fallback and a rejected expression before retrying.

## What Changes

- Report reader-only mode and effective prompt selection in the reader, including container remapping.
- Surface restricted syntax and variable diagnostics on existing validation and rendering paths. **BREAKING**: Never silently substitute the default for an unreadable or empty custom prompt.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-based-prompt-storage`: Identify effective prompt source and distinguish missing from unusable overrides.
- `writer-backend`: Report restricted mode and expression failures to authenticated clients.
- `containerization`: Propagate a safe notice when the helper replaces a host prompt path.

## Impact

Prompt resolution, existing editor and chat surfaces, container helper and synthetic shell tests. No new template privileges.

## Batch: Core integrity

depends-on: retain-partial-resends

Code conflicts: Shares chat paths with guard-story-mutations and retain-partial-resends. Finish before verify-outbound-prompts.
