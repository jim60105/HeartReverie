# Proposal

## Why

Two settings pages act after the user has moved on.

- The router reuses the plugin settings page when the user opens another plugin. A slow answer with the settings of the first plugin then replaces those of the second, and "Save" writes them to the second plugin. A pending validation checks the wrong plugin, a late validation answer blocks the save button of the other plugin, and a save that finishes late reports the wrong plugin as changed.
- The template editor sends its delayed preview after the page is closed.

## What Changes

- Every plugin gets its own instance of `PluginSettingsPage.vue`. Timers and late answers of one plugin cannot reach the page of another.
- The page ignores a validation answer that a newer validation has overtaken.
- After a save, the page reports the settings that it sent, not edits made while the save was running.
- `TemplateEditorPage.vue` cancels the pending preview when the page is closed, and starts no new one.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-page`: answers and timers belong to one plugin.
- `template-editor`: a pending preview ends with the page.

## Impact

`reader-src/src/router/index.ts`, two Vue components and three test files, one of them new. No API changes.

## Batch:

- depends-on: none

No file overlaps with the other changes of the batch.
