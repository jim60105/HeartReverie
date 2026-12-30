# Proposal

## Why

Two errors on the settings pages, and a few wrong texts:

- When the user loads another story from the header while a settings page is open, the reader can leave the page and open a chapter. The loading asks for no navigation, but the change of the chapter number triggers one.
- A password that the user types into the settings of a plugin reaches the frontend of all plugins after saving. `GET /api/plugins` masks such fields, so the value disappears again only after a reload.
- The reader calls plugins 「插件」 in some places and 「外掛」 in the others. The completion of the template editors says that the filter `empty` returns a default value. It returns `true` or `false`.

## What Changes

- The reader changes the address to a chapter only while a reading page is open. Settings and tools pages stay open when a story is loaded or new chapters arrive.
- The event `plugin-settings:changed` carries `null` for write-only fields. `getSettings()` therefore never returns their value. **BREAKING** for a plugin frontend that read the value after a save.
- All texts of the reader say 「外掛」. The description of `empty` is right. The settings page of a plugin that answers 404 no longer claims that the plugin has no settings, because a read-only server answers 404 as well.
- The documentation says that the event is also sent when an unreadable settings file has been set aside, and that the value of a write-only field stays masked after a save.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-navigation`: no navigation away from pages that are no reading pages.
- `plugin-settings`: payload of `plugin-settings:changed`.
- `settings-page`: name of the section for plugins.

## Impact

`useChapterNav.ts`, `PluginSettingsPage.vue`, `SettingsLayout.vue`, `validation-i18n.ts`, `cm-vento-complete.ts` in `reader-src/src/`, tests, `docs/plugin-dev/hooks.md`, `docs/plugin-dev/settings.md`, `CHANGELOG.md`. The only write-only field in HeartReverie_Plugins is `password` of `sd-webui-image-gen`; its frontend does not read it, and its backend gets the saved value as before. The texts are reviewed by a person; see "Human review" in `design.md`.

## Batch:

- depends-on: none

`refuse-writes-in-reader-only-mode` changes another line of `docs/plugin-dev/settings.md`. Every change of the batch except `keep-tests-out-of-playground` adds an entry to `CHANGELOG.md`; keep both sides when they conflict.
