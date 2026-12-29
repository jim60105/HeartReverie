# Proposal

## Why

Two paths treat the saved settings of plugins with too little care:

- `GET /api/plugins` returns the saved value of fields that a plugin declares as `writeOnly`. `GET /api/plugins/:name/settings` masks them, as the documentation says.
- When `config.json` is damaged, the server answers with the defaults as if nothing had been saved. The next save overwrites the file, and the old settings are lost without a hint. `report-settings-load-failures` named this as a gap of the backend.

## What Changes

- `GET /api/plugins` masks `writeOnly` fields with `null`. **BREAKING** for a plugin frontend that read such a value. Sending the mask back still keeps the saved value.
- A `config.json` that exists but cannot be read as a JSON object is never overwritten. **BREAKING**: `GET` and `PUT` of the settings answer with 409 for it. The plugin keeps running with its defaults.
- `GET /api/plugins` has the new field `settingsUnreadable`. The reader shows a notification for such plugins.
- The settings page explains the problem and offers to keep the old file under another name and to continue with the defaults: `POST /api/plugins/:name/settings/set-aside`.
- A missing file still means defaults.

The new texts of the user interface and of `docs/` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-settings`: unreadable files; setting one aside; masking in every response; storage and endpoints.
- `settings-page`: report of unreadable files.
- `plugin-core`: fields of `GET /api/plugins`.

## Impact

`writer/lib/plugin-settings.ts`, `plugin-manager.ts`, `writer/routes/plugins.ts`, `plugin-settings.ts`, `reader-src/src/components/PluginSettingsPage.vue`, `composables/usePlugins.ts`, `types/index.ts`, three test files, three pages of the documentation and two files of the skill `heartreverie-create-plugin`.

## Batch:

- depends-on: none

`keep-built-in-plugin-on-refusal` edits other methods of `writer/lib/plugin-manager.ts` and other requirements of `plugin-core`. `restore-chapter-after-failed-resend` edits other lines of `docs/reference/api.md` and of `reader-src/src/types/index.ts`. The changelog entries are part of `correct-error-and-passphrase-docs`.
