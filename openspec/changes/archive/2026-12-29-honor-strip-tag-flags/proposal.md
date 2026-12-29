# Proposal

## Why

A plugin can write its strip tags as regular expressions with flags, such as `/<task>.*?<\/task>/g`. The engine ignores these flags: the reader, the prompt and the story export all match with `gi`. A pattern therefore removes text in other letter cases than its author wrote, and `m` and `s` have no effect.

## What Changes

- **BREAKING**: a pattern in `promptStripTags` or `displayStripTags` follows its own flags `i`, `m` and `s`. A pattern written as `/…/g` no longer matches other letter cases; `/…/gi` does.
- An entry with another or a repeated flag is skipped with a warning. The reader now also logs a warning for the entries that it skipped silently.
- Plain tag names still ignore the letter case, and every match is still removed, with or without `g`.
- The documentation and the skill for plugin authors describe the flags. The skill also says that modules which a frontend module imports must be declared in `frontendImports`, and the page about hooks says which stages `hooks[]` accepts.

The texts in `docs/plugin-dev/strip-tags.md` and `docs/plugin-dev/hooks.md` (Traditional Chinese) and in the skill are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `display-strip-tags`: flags of a pattern, and skipped entries.
- `plugin-core`: the same rules for both manifest fields.
- `story-export`: the export follows these rules.

## Impact

`writer/lib/plugin-strip-tags.ts`, `reader-src/src/composables/usePlugins.ts`, a comment in `writer/lib/chapter-paragraphs.ts`, their tests, two pages of the documentation and two files of the plugin skill. The plugins of this repository only use plain names, so their manifests do not change.

## Batch:

- depends-on: none

No file overlaps with another change of the batch. `correct-stale-specs` changes other requirements of `plugin-core`. `ship-only-runtime-files` adds the changelog entry.
