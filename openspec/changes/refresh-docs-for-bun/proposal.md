# Proposal

## Why

After the runtime switch the documentation still tells readers to install Deno, run `deno task`, and write plugins with `Deno.*`. Following it now fails.

## What Changes

- Update 13 documentation, skill and agent-guide files to Bun commands and `node:` modules.
- Add a migration section for authors of third-party backend plugins to the plugin development docs.
- A human reviews wording and technical accuracy against "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The behaviour is specified by `server-runtime` and `project-toolchain`, so this change sets `skip_specs: true`.

## Impact

Markdown files only. `CHANGELOG.md` history and archived changes stay as they are.

## Batch:

- depends-on: switch-core-runtime-to-bun

No file overlaps with `replace-deno-fmt-lint-with-biome` except `AGENTS.md` and `docs/contributing/overview.md`; that change goes second.
