# Proposal

## Why

One wrong `plugin.json` can keep the whole server from starting. `"backendModule": 5` and `"promptFragments": [null]` throw while the plugins are loaded, `"parameters": [null]` breaks every request that lists the variables, and an error in `registerRoutes()` ends the start as well, although the documentation promises the opposite.

## What Changes

- A plugin whose manifest has a wrong type in `backendModule`, `frontendModule`, `promptFragments` or `parameters` is refused. The log names the plugin, its directory and the field. A built-in plugin of the same name stays loaded, and every other plugin starts.
- When `registerRoutes()` of a plugin throws or rejects, the server logs the plugin, its directory and the error, disables all routes that the plugin has added, and starts.
- The errors about wrong entries in `hooks` name the directory of the plugin, too.
- The page about loading plugins lists the new rules and no longer says that `draft` is a protected variable name. The server does not protect it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-core`: wrong types in a manifest; failure while routes are registered.

## Impact

`writer/lib/plugin-validators-manifest.ts` (new), `plugin-validators.ts`, `plugin-validators-hooks.ts`, `plugin-loader.ts`, `writer/app.ts`, two pages in `docs/plugin-dev/`, two new test files, `CHANGELOG.md`. All manifests in this repository and in HeartReverie_Plugins have the right types.

## Batch:

- depends-on: none

`refuse-writes-in-reader-only-mode` depends on this change, because both edit `createApp()` in `writer/app.ts` and `docs/plugin-dev/api-routes.md`. Every change of the batch except `keep-tests-out-of-playground` adds an entry to `CHANGELOG.md`; keep both sides when they conflict.
