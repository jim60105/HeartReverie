# Design

## Context

Each correction was checked in the code. The less obvious facts:

- `parseManifestFile()` in `writer/lib/plugin-loader-manifest.ts` reads only `plugin.json`. A directory without it is skipped without a log entry. Anything wrong in the file causes a warning, and wrong entries in `hooks[]` an error in the log. `name` and `displayName` are required; nothing checks or defaults `version` and `type`.
- `GET /api/plugins` returns no field `enabled`, and no API enables or disables a plugin. The setting `enabled` switches off the prompt fragments, the dynamic variables and the action buttons of a plugin; its hook handlers, routes, styles, strip tags and frontend module stay active. When `register()` of a backend module throws, `writer/lib/plugin-loader.ts` removes the plugin from the registry.
- No code decides anything by the manifest field `type`.
- `strip-tags` is in the type `HookStage`, but no code dispatches it, and a manifest that declares it as a hook is refused.
- `validateHookDeclarations()` in `writer/lib/plugin-validators-hooks.ts` returns `false` at the first wrong entry, and `writer/lib/plugin-loader.ts` then skips the plugin. Only `parallel` and `concurrency` are corrected with a log entry instead.
- `verifyHookDeclarationsMatch()` in `writer/lib/plugin-loader-staging.ts` skips a manifest without `hooks`, but it checks an empty array. Its error contains no advice. `loadBackendModule()` catches and logs it.
- `ctx.hooks.register()` of a plugin takes `parallel`, `readOnly` and `concurrency` only from the manifest. Options of the same name in the call only work for `HookDispatcher.register()` itself.
- `writer/lib/plugin-manager.ts` scans the built-in plugins and then `PLUGIN_DIR`. The registry is a map by name, so the later plugin replaces the earlier one with the warning "Plugin override". An external plugin with refused entries in `hooks[]` never reaches the map, so the built-in one stays. Later, `validatePluginFragments()` removes plugins with unsafe or unreadable prompt fragments, and `loadBackendModule()` those whose backend module fails; a built-in plugin that was replaced does not come back. `writer/app.ts` calls `registerRoutes(context)`.
- `getPromptVariables()` in `writer/lib/plugin-prompt-vars.ts` reads the prompt fragments from files. The hook `prompt-assembly` can change the array `previousContext`, but it supplies no fragment.
- `writer/lib/chat-stream-and-persist.ts` and `logLlmRequest()` in `writer/lib/chat-llm-fetch.ts` write two logs: the main log (`reqLog`) with a summary, and the LLM log (`llmLog`) with the messages, parameters and tokens.
- `writer/types.ts` re-exports the files in `writer/types/`. Two modules import from `writer/types/llm.ts` directly, and types such as `ChatOptions` stay in a module of `writer/lib/`.
- `writer/app.ts` registers `/api/ws` before the rate limiters and limits five routes besides `/api/*`: 30 per minute for `/api/auth/verify`, for `/chat`, for `/chat/continue` and for `/run-prompt`, and 60 for `/preview-prompt`. The key is the address of the client.
- The middleware for the HTTP log runs before the rate limiter, so a refused request is logged as a warning with the status 429. No entry contains a client address or a type such as `auth_failure`.
- `registerThemeRoutes()` runs after the passphrase middleware, which lets `/api/themes` and the paths below it pass.
- `initPlugins()` imports `/plugins/<name>/frontend.js` whatever path `frontendModule` names, and passes a proxy of `frontendHooks` to `register()`.
- `FrontendHookDispatcher.dispatch()` reports every error of an `action-button:click` handler, also when the handler has shown a notification.
- `App.vue` awaits `applyOnMount()` from `useTheme()`. `applyBackground()` does not exist.
- `usePromptEditor()` keeps the template on the server through `/api/template` and stores nothing in localStorage.
- No test uses `shallowMount()` or a clipboard.
- Array fields in plugin settings use `MultiSelectWidget.vue` (checkboxes), `TagsWidget.vue` or `ComboboxWidget.vue`.

## Goals / Non-Goals

**Goals:** a path, name, route, event or variable that a main spec states as part of this repository exists in it.

**Non-Goals:**

- A review of all behaviour that the specs describe. Only the statements that a delta adds or changes were compared with the code; requirements without a delta may still be wrong.
- Statements that something does not exist, such as `entrypoint.sh`, and names in examples, such as `/plugins/status/frontend.js`.
- The preview and the errors of templates (`hint-at-misspelled-variables`), strip tags (`honor-strip-tag-flags`), custom properties and the event of the settings page (`tidy-plugin-settings-page`).
- Any code, test or page of the documentation.

## Decisions

**A requirement that loses a scenario gets a new name.** OpenSpec refuses a delta that modifies a requirement and drops one of its scenarios. Such requirements are removed and added under a new name.

**`retire_capabilities: true` in `.openspec.yaml`.** OpenSpec only deletes a spec without requirements when the change allows it.

**No list of route modules.** Both lists were incomplete. The rule "one domain per module" cannot become stale.

## Risks / Trade-offs

- [Another change archives a delta for the same file first] → the deltas name different requirements, and trial archives of the whole batch passed in two different orders.
