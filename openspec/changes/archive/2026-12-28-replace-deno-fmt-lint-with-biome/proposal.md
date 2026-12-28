# Proposal

## Why

`deno fmt` and `deno lint` are the only reason contributors and CI still install Deno. Bun ships no formatter or linter. Biome covers the same file types and installs from the lockfile.

## What Changes

- **BREAKING** for contributors: `bun run fmt`, `fmt:check` and `lint` run Biome 2.6.12.
- Add `biome.json` and delete `deno.json`.
- Reformat the tree once, in a commit of its own. It changes 330 of 462 files.
- Fix or individually suppress the lint errors Biome reports, and convert `deno-lint-ignore` comments.
- Remove the Deno setup from the CI, publish and Copilot setup workflows.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `code-style-tooling`: the configuration, commands and CI job describe Biome.
- `docs-site`: `docs/index.html` stays out of formatter scope through `biome.json`.

## Impact

Most source files change in formatting only. A few rules that failed under `deno lint` are warnings in Biome, see `design.md`. Open branches conflict, so land this when no other change is in flight.

## Batch:

- depends-on: refresh-docs-for-bun
- depends-on: stabilize-frontend-tests-on-bun
- depends-on: replace-plugin-deno-fmt-lint-with-biome (repository `HeartReverie_Plugins`; the publish workflow can drop Deno only after the plugin scripts stop calling it)
