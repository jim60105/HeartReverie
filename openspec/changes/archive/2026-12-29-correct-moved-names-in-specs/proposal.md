# Proposal

## Why

The main specs still describe plugins that moved to the plugin repository, files and pages that have other paths today, and a default that has changed. A reader who follows them looks for files that do not exist or builds a rule for a plugin that is not here.

## What Changes

- Paths: `docs/deployment/helm.md`, `docs/plugin-system/overview.md`, `docs/prompt-template/overview.md`, `getting-started/installation.md`, `reader/`, `server.js`, `plugin-loader.js`, `TemplateEditor.vue`, `reader-src/src/styles/plugins/` and `reader-src/src/views/` give way to the paths that exist.
- Plugins: requirements that fix the content of `state`, `status`, `options` and `threshold-lord` go. What they say about the core stays, under names that do not mention those plugins.
- `writer-backend`: the default of `LLM_REASONING_EFFORT` is `medium`, as in the code and in `env-example`.
- `vento-prompt-template`: the variable is `plugin_fragments` and holds strings. The spec names it `plugin_prompts` today.
- `plugin-hooks`, `plugin-core`, `helm-chart` and `theme-system`: statements in the same requirements that contradict the code and the documentation follow them, such as the context of `prompt-assembly` handlers and the route `/js/utils.js`.
- `docs-site`: the requirement for the wording of the README goes. People review that text.

Behaviour stays as it is. Plugin names that only serve as an example of an external plugin stay.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `backend-refactor`, `display-strip-tags`, `docs-site`, `helm-chart`, `plugin-core`, `plugin-hooks`, `template-editor`, `theme-system`, `unified-server`, `vento-prompt-template`, `writer-backend`: the requirements name what is in this repository.

## Impact

Eleven delta specs and one line outside the requirements of `lore-editor-ui`. No code, test, configuration or documentation page changes, and no changelog entry.

## Batch:

- depends-on: none

No implementation file overlaps with another change of the batch. The deltas for `template-editor` and `vento-prompt-template` touch other requirements than those of `reject-directories-as-templates` and `fix-foreign-file-and-directory-errors`. Runtime remains (Rust, Deno, test suites) are in `correct-outdated-specs`.
