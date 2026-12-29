# Design

## Context

- The plugins `state`, `status`, `options` and `threshold-lord` live in the plugin repository. This repository contains `_shared`, `context-compaction`, `dialogue-colorize`, `polish`, `reading-progress`, `response-notify`, `start-hints`, `thinking` and `user-message`.
- `writer/lib/config.ts` calls `effortEnv("LLM_REASONING_EFFORT", "medium")`.
- `renderSystemPrompt()` in `writer/lib/template.ts` passes `plugin_fragments` as an array of strings. No code knows `plugin_prompts`.
- `buildVentoError()` receives the prompt variables of the plugins and the names of the lore and dynamic variables. It does not read the `parameters` of the manifests.
- An undefined variable renders as empty text in Vento and raises no error. `buildVentoError()` only sees such an error from elsewhere, so the requirement starts at that function.
- `prompt-assembly` handlers receive `previousContext`, `rawChapters`, `storyDir`, `series`, `name` and `correlationId` (`writer/lib/story-prompt-builder.ts` and `docs/plugin-dev/hooks.md`). No code reads `templateVariables` or `promptFragments` from this context, and the manifest check refuses `strip-tags`.
- `writer/app.ts` serves `/js/utils.js` for third-party plugins and answers 404 for other paths below `/js/`.
- The root README links to the published Helm guide only.
- `system.md` contains `{{ start_hints }}`, `{{ think_before_reply }}` and the four core sections in their XML containers. It also contains `{{ context_compaction }}`. It contains no `{{ content_freedom }}`, no `status_data` and no `<status_current_variable>`.
- `plugins/dialogue-colorize/styles.css` is the only stylesheet of a built-in plugin.
- `VentoCodeEditor.vue` sets `--vc-min-lines` and `--vc-max-lines` on its host element. They are the only component-local properties of the reader, and the old text denied that there are any.

## Goals / Non-Goals

**Goals:** a path, plugin or default that a main spec states as part of this repository exists in this repository.

**Non-Goals:**

- Plugin names as examples of an external plugin, such as `/plugins/status/frontend.js` in `unified-server` or the `recompute-state` button in `plugin-hooks`.
- Statements that something does not exist, such as `entrypoint.sh`, `StatusBar.vue` in `vue-component-architecture`, or `after_user_message.md`.
- The old documentation paths in "Internal repo references to the legacy doc paths SHALL be updated" (`docs-site`). They name what must not appear.
- Places where spec and code differ in behaviour and it is not clear which is right: the manifest format `plugin.yaml` in `plugin-core` and `plugin-css-injection`, the response fields in `prompt-preview`, the flags of a regex in `displayStripTags` (the frontend ignores them and always uses `gi`), the missing hint for a misspelt variable, and the event `plugin:settingsSaved` in `settings-page`.
- Class names of a dropdown in two other requirements of `theme-system`.
- Undeclared custom properties in the code of the reader: `--bg-*`, `--border-*` and `--text-*` for `warning`, `info` and `error` in `PluginSettingsPage.vue`, and `--font-monospace` in `TemplateEditorPage.vue` and `VentoCodeEditor.vue`. The rules of `theme-system` forbid them, and the rules stay; only a change of code can meet them.
- Any code, test or page of the documentation.

## Decisions

**A requirement with a scenario about a moved plugin gets a new name.** OpenSpec refuses a delta that changes a requirement and drops one of its scenarios. Such requirements are therefore removed and added under a new name with the scenarios that still apply.

**One edit outside a requirement.** A delta can only change requirements. The implementer edits this line in the section "Implementation Notes" of `openspec/specs/lore-editor-ui/spec.md`.

Before:

```markdown
- Core Vue components integrated into `reader-src/src/views/` and `reader-src/src/components/lore/`
```

After:

```markdown
- Core Vue components in `reader-src/src/components/lore/`
```

## Risks / Trade-offs

- [Another change archives a delta for the same file first] → the deltas name different requirements, and a trial archive of the whole batch passed.
