# Proposal

## Why

Dynamic multi-select currently loses the free-entry path. Mounting or refreshing a disabled plugin can still query its remote service.

## What Changes

- Allow manual additions to open string lists alongside remote choices, including when offline.
- Suppress automatic option requests while disabled. Distinguish an explicit field request from automatic refresh in the core/plugin contract.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-form-widget-registry`: Define free entry and disabled-state fetch eligibility.
- `plugin-settings-actions`: Apply the same gate on action-triggered reloads.

## Impact

Reader settings form, dynamic widgets, mock-network component tests and plugin developer documentation. The plugin endpoint policy is a separate follow-up.

## Batch: Core integrity

depends-on: isolate-replaced-plugin-settings

Code conflicts: Consumes isolate-replaced-plugin-settings settings responses. No overlap with story changes.
