# Proposal

## Why

The settings page of a plugin handles a few situations badly:

- When saving fails, an error message replaces the whole form, together with the edits of the user. When the user has already left the page, nobody learns about the failure.
- Resetting the form does not stop a validation that is still open. An error of the discarded edit then appears, and the save button stays disabled.
- An action can ask to load the options of the fields again (`reloadOptionsOnSuccess`). Since the redesign of the form this does nothing.

The page also uses CSS properties that no theme declares, as do the code editor and the template editor.

## What Changes

- A failed save shows an error notification with the name of the plugin and the reason, also after the user has left the page. The form and the edits stay.
- A reset discards a validation that waits or runs.
- After a successful action with `reloadOptionsOnSuccess`, the fields fetch their options again. The edits stay.
- The reader uses no undeclared custom property any more. A test checks every component and stylesheet. The appearance with the themes of the repository does not change.
- `settings-page` names the event that the code emits, `plugin-settings:changed`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-page`: failed save, reset, name of the event.
- `plugin-settings-actions`: reloading the options.
- `settings-form-widget-registry`: the widgets fetch their options again.
- `theme-system`: one rule for all custom properties, checked by a test, instead of lists of single components.

## Impact

`PluginSettingsPage.vue`, `widgets/useFieldOptions.ts`, the form context in `lib/widget-registry.ts`, the styles of `TemplateEditorPage.vue` and `VentoCodeEditor.vue`, three changed and one new file with tests, and one sentence in `docs/plugin-dev/settings.md`.

The wording of the error notification is human-reviewed; see "Human review" in `design.md`.

## Batch:

- depends-on: none

No file and no requirement overlaps with another change of the batch. `ship-only-runtime-files` adds the changelog entry.
