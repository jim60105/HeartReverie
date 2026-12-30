# Proposal

## Why

Preview alone cannot detect a role or order change after request assembly. Scoped strip flags and plugin settings also change which history reaches the provider.

## What Changes

- Specify observable preview equivalence for matched input and the boundaries for continue and resend.
- Exercise the outbound request with synthetic stories and a recording transport. Keep existing tag semantics and preview privileges.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `prompt-preview`: Clarify which ordered messages the ordinary preview represents, using the existing preview mechanism.

## Impact

Isolated route and strip-pattern regression tests. No new preview mode, live service or shipped prompt snapshots.

## Batch: Core integrity

depends-on: explain-template-compatibility
depends-on: isolate-replaced-plugin-settings

Code conflicts: Consumes prompt and resend behavior from explain-template-compatibility and guard-story-mutations, and plugin enablement from isolate-replaced-plugin-settings. Keep integration tests in a new file.
