# Proposal

## Why

Two settings pages act after the user has moved on. The template editor sends its delayed preview after the page is closed. The plugin settings page, when the user edits a field and opens another plugin within 300 ms, validates the other plugin, although the user changed nothing there. An answer for the first plugin that arrives late appears as an error of the second and blocks its save button.

## What Changes

- `TemplateEditorPage.vue` cancels the pending preview when the page is closed.
- `PluginSettingsPage.vue` cancels the pending validation when another plugin is opened, and ignores answers to requests that are out of date.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `template-editor`: a pending preview ends with the page.
- `settings-page`: live validation applies only to the plugin that is open.

## Impact

Two Vue components and their two test files. No API changes.

## Batch:

- depends-on: none

No file overlaps with the other changes of the batch.
