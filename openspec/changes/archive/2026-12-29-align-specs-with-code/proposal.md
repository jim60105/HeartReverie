# Proposal

## Why

Several specs, comments and pages of the documentation describe behaviour that the code does not have. Whoever plans a change or writes a plugin with them starts from a wrong premise. The most harmful one is `hooks.register()`: spec and documentation promise that its options `parallel` and `readOnly` override the manifest, but a plugin that relies on them runs serially without a hint.

It was decided for these cases that the behaviour is right and the texts change.

## What Changes

- **Options of `hooks.register()`:** only `priority` and `dependsOn` count. Specs, two comments and `docs/plugin-dev/hooks.md` say so, and a test holds it.
- **`frontendModule`:** the reader always loads `frontend.js`. The specs, the table of the manifest and the skill name this fixed name; examples no longer use `ui.js`.
- **Passphrase:** without `PASSPHRASE`, the server answers 503; three specs spoke of open access. Themes and the WebSocket upgrade pass without the header.
- **Other specs:** the text of the error of an action button, the limit of 200 chapters, the fragments of a disabled plugin, dependencies between plugins, the missing route `/api/config`, plain module variables in the reader, and the place of `ERROR_TITLES`.
- **Found while comparing each statement:** requests of the reader without a passphrase and `useAuth()`; the dispatch sites of `chapter:change` and the context of other frontend stages; the checks of the plugin file route; the transport of the mid-stream errors; `LLM_API_URL`.
- **Comments:** `hooks` in `writer/types/plugin.ts` said that an unknown stage logs a warning.
- **`docs/self-host/helm.md`:** `scripts/serve.sh` does not take part in loading the configuration of the container.

The behaviour of the program does not change. The changed sentences in `docs/` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-core`, `hook-parallel-dispatch`, `hook-observability`: options of `register()`; dependencies; an example.
- `plugin-hooks`: the error notification of an action button; when frontend stages fire and what they pass.
- `writer-backend`, `passphrase-gate`, `unified-server`: passphrase; chapter limit.
- `plugin-settings`: fragments of a disabled plugin.
- `per-story-llm-config`, `theme-system`: the route `/api/config` does not exist.
- `vue-component-architecture`: which module state must be reactive.
- `plugin-asset-allowlist`: examples with `frontend.js`; order of the checks; path traversal.
- `streaming-cancellation`: the place of `ERROR_TITLES`; transport; `latencyMs`.

## Impact

Comments in `writer/types/plugin.ts` and `writer/lib/plugin-loader-staging.ts`, three pages of the documentation, one file of the skill, one new test file and the specs.

## Batch:

- depends-on: none

Other changes modify other requirements of `plugin-core`, `plugin-settings`, `writer-backend`, `vue-component-architecture` and `streaming-cancellation`, and other sections of `references/manifest-schema.md`. The order of the archives does not matter. No changelog entry is needed.
