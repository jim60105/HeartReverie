# Proposal

## Why

Many main specs name things that do not exist: a manifest `plugin.yaml`, methods such as `useAuth().authenticate()`, a test DOM that was replaced, a dropdown that was replaced, log fields that no entry contains. Some describe a wrong behaviour of the plugin loader, such as refusing the second plugin of a name. A reader who builds or tests against them looks for code that is not there.

A mechanical check looked up every path, exported name, route, event and environment variable of the main specs in the code. This change corrects what is stale; the code wins.

## What Changes

- `plugin-core` and `plugin-css-injection`: `plugin.json` is the only manifest, with the fields that the loader reads. The described API for switching plugins on and off does not exist; the setting `enabled` only switches off a part of a plugin. An external plugin replaces a built-in one of the same name, and one wrong entry in `hooks[]` refuses the whole plugin, as does the stage `strip-tags`; `hook-parallel-dispatch` says the same. An empty `hooks` array counts as a declaration. `registerRoutes()` takes one context, also in `plugin-settings`.
- `writer-backend`, `vento-message-tag` and `vento-template-docs`: prompt fragments come from the files in `promptFragments`, not from handlers of the hook `prompt-assembly`.
- `writer-backend`, `backend-refactor`, `typescript-type-system`, `vento-message-tag`, `plugin-hooks`: names of types, internal variables, routes and hook stages. The two scenarios about the continue endpoint move from the theme routes to the requirement about that endpoint. The route modules are described by a rule instead of an incomplete list. The theme routes are public because the passphrase check lets them pass, not because of the order of registration.
- `audit-logging-integration`, `llm-interaction-log`, and the log entries for API requests in `writer-backend`: the fields that the entries contain.
- `vue-component-architecture`, `chapter-navigation`, `vue-frontend-tests`, `frontend-tests`, `plugin-action-buttons`: members of the composables, the tools that the tests use, and the dispatcher as the place that reports errors of action buttons.
- `vento-prompt-template` and `vento-template-docs`: one function name, and an example from a plugin of another repository.
- `multi-select-dropdown` is retired. `settings-form-widget-registry` describes the widgets that replaced the dropdown.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `audit-logging-integration`, `backend-refactor`, `chapter-navigation`, `frontend-tests`, `hook-parallel-dispatch`, `llm-interaction-log`, `plugin-action-buttons`, `plugin-core`, `plugin-css-injection`, `plugin-hooks`, `plugin-settings`, `typescript-type-system`, `vento-message-tag`, `vento-prompt-template`, `vento-template-docs`, `vue-component-architecture`, `vue-frontend-tests`, `writer-backend`: requirements name what exists.
- `multi-select-dropdown`: all requirements are removed, and the capability with them.

## Impact

Only specs. No code, test or documentation changes.

## Batch:

- depends-on: none

No file overlaps with another change of the batch outside the specs. Other changes modify other requirements of these specs: `honor-strip-tag-flags` in `plugin-core`; `hint-at-misspelled-variables` in `writer-backend` and `vento-prompt-template`, and all of `prompt-preview` and `vento-error-handling`. The order of the archives does not matter.
