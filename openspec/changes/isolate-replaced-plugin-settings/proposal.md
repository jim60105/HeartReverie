# Proposal

## Why

A rejected external plugin can leave its settings behind under the name of a built-in plugin. Merging by name exposes fields that the surviving schema cannot recognize or mask.

## What Changes

- Separate the fallback view from the ambiguous saved object before migration, validation or plugin registration.
- Keep explicit disablement and the original bytes. **BREAKING**: Refuse writes against ambiguous settings during fallback.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-settings`: Define the safe fallback view and write conflict for the same-name case.

## Impact

Core discovery, settings service, plugin and settings APIs. No edits to plugin packages or user configuration.

## Batch: Core integrity

depends-on: none

Code conflicts: preserve-custom-plugin-options consumes the plugin settings responses and shares settings documentation. Apply it second.
