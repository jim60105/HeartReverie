# Proposal

## Why

The settings page of a plugin hides two problems from the user:

- When the saved settings cannot be loaded, nothing says so. A reset then seems to do nothing. On opening the page, the form is empty, and saving it overwrites the saved settings.
- A saved value that is not among the options of a menu or a list of checkboxes, for example a model that was deleted, is invisible. It stays in use, and in a list the user cannot remove it. More users will see this once `sd-webui-image-gen` loads real option lists.

The documentation for plugin authors is wrong or incomplete in the same area. The example for a list puts `x-options-url` on the array, where it has no effect; it does not say that number and path fields ignore the keyword; and it does not describe `x-actions` at all.

## What Changes

- A failed reset shows an error notification and keeps the edits. When the settings cannot be loaded on opening the page, a message replaces the form.
- `select` and `multi-select` also list the selected values that no option offers. The combobox is a text field and shows such a value already.
- `docs/plugin-dev/settings.md` and the skill `heartreverie-create-plugin` get a correct example, the limits of `x-options-url` and a description of `x-actions`. `docs/author/plugin-settings.md` no longer says that edits are written at once.

The new texts of the user interface and of `docs/` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-page`: saved settings that cannot be loaded.
- `settings-form-widget-registry`: selected values without an option; fields that ignore `x-options-url`.

## Impact

`reader-src/src/components/PluginSettingsPage.vue`, `components/widgets/useFieldOptions.ts`, `SelectWidget.vue`, `MultiSelectWidget.vue`, three test files, two pages of the documentation and two files of the skill. The API does not change.

## Batch:

- depends-on: none

`tighten-plugin-loading` and `align-specs-with-code` edit other sections of `references/manifest-schema.md`, and `remove-unused-template-code` another line of `SKILL.md`. The changelog entries are part of `pass-only-container-paths`.
