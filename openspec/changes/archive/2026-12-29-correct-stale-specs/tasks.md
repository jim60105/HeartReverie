# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

## 1. Check of the names

- [x] 1.1 The names that the new texts introduce exist. Every line of this command prints a number above 0:

  ```bash
  count() { printf '%s %s\n' "$(git grep -nF -e "$1" -- "$2" | wc -l)" "$1"; }
  count '__messageState' writer/lib
  count 'applyOnMount' reader-src/src/App.vue
  count 'export const frontendHooks' reader-src/src/lib/plugin-hooks.ts
  count 'interface HookHandler<' reader-src/src/types/index.ts
  count 'interface ChatInputProps' reader-src/src/types/index.ts
  count 'pluginsSettled' reader-src/src/composables/usePlugins.ts
  count 'getPluginSettingsSync' reader-src/src/composables/usePlugins.ts
  count 'fetchStories' reader-src/src/composables/useStorySelector.ts
  count 'interface LLMStreamChunk' writer/types
  count 'buildContinuePromptFromStory' writer/types
  count 'dispatchPhase' writer/lib/hooks-runner.ts
  count 'llmFilePath' writer/lib/logger.ts
  count 'insert-transform' writer/lib/hooks-stages.ts
  count 'Plugin override' writer/lib/plugin-loader.ts
  count "'hooks' may not declare 'strip-tags'" writer/lib/plugin-validators-hooks.ts
  count 'rawChapters' writer/lib/story-prompt-builder.ts
  count 'contentLength: fullContent.length' writer/lib/chat-stream-and-persist.ts
  count 'roleCounts' writer/lib/chat-llm-fetch.ts
  count 'export function useNotification(' reader-src/src/composables/useNotification.ts
  ```

- [x] 1.2 Each statement that a delta adds or changes agrees with the code. The names alone are not enough: read the function that a statement describes.

## 2. Acceptance

- [x] 2.1 Archive this change on trial in a scratch clone outside the repository: `openspec archive correct-stale-specs --yes`, then `openspec validate --all --strict` passes there, and `openspec/specs/multi-select-dropdown/` no longer exists.
- [x] 2.2 In that clone, this command prints nothing:

  ```bash
  git grep -nE '\(or `plugin\.yaml`\)|useAuth\(\)\.authenticate|isFirstChapter|jsdom|shallowMount|renderPromptFragments|applyBackground|__msgNonce|`__messages|FrontendHookHandler|OpenRouterStreamChunk|useNotifications|llmLogFile|latency_ms|data\.systemPrompt|registerRoutes\(app|templateContent|auth_failure|one-line remediation hint|ordered by handler priority|collected from the prompt-assembly hook|handler returns a fragment|`prompt-assembly` plugin fragments|assembled by the hook system|loading SHALL throw an `Error`|controlled `Response` object' -- openspec/specs
  ```

  Delete the clone.

## Workflow follow-up

- The archive applies the deltas and deletes the spec `multi-select-dropdown`.
