# Proposal

## Why

An external plugin replaces a built-in one of the same name. The plugin loader stores the rules of its settings schema before it checks the hook declarations, which can still refuse the plugin. The built-in plugin then stays loaded, but its settings follow the rules of the refused one: with an unsupported schema version, they return only defaults and cannot be saved. In the opposite case, a replacing plugin without a usable schema keeps the rules of the plugin that it replaced.

Two smaller gaps of the plugin system are closed with it:

- A strip pattern with a numbered back-reference such as `\1` is accepted without a hint, although it cannot work on the server, which joins all patterns into one.
- The directories below `playground/_plugins/` are created without the mode `775` that all other directories of the playground request.

## What Changes

- The rules are part of the loaded plugin instead of a separate map, and the hook declarations are checked before anything of a manifest takes effect.
- Server and reader skip a strip pattern with a numbered back-reference and log a warning, as for other patterns that cannot be used.
- The core and the plugin `reading-progress` request the mode `775` for their directories.
- The documentation and the skill `heartreverie-create-plugin` describe the skipped patterns, and their example is a short pattern that is correct with and without an attribute. The skill showed the old pattern of the plugin `t-task`.

The two sentences and the example in `docs/plugin-dev/strip-tags.md` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-settings`: the rules belong to the loaded manifest.
- `plugin-core`, `display-strip-tags`: numbered back-references, and a simple example.
- `container-file-permissions`: directories of the plugin system.

## Impact

Six files in `writer/lib/`, `plugins/reading-progress/backend.ts`, `reader-src/src/composables/usePlugins.ts`, `docs/plugin-dev/strip-tags.md`, `.agents/skills/heartreverie-create-plugin/references/manifest-schema.md` and four test files. No plugin of the two repositories uses a numbered back-reference.

## Batch:

- depends-on: none

Other changes edit other requirements of `plugin-core` and other sections of `manifest-schema.md`. The changelog entries are part of `pass-only-container-paths`.
