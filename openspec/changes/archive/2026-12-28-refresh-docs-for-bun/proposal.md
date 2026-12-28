# Proposal

## Why

After the runtime switch the documentation still tells readers to install Deno, run `deno task`, and write plugins with `Deno.*`. Following it now fails.

## What Changes

- Update the documentation, skill and agent-guide files that mention Deno to Bun commands and `node:` modules.
- Add the package installation step to the pages that load the external plugins, and replace start commands that work only in one fixed directory.
- Add a migration section for authors of third-party backend plugins to the plugin development docs.
- The implementing agent reviews wording and technical accuracy against "Review" in `design.md`. The maintainer's own read-through follows before the push and is not part of this change.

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
