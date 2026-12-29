## MODIFIED Requirements

### Requirement: Shared type definitions

The central contracts of the writer backend, which the first scenario lists, SHALL be declared in the files under `writer/types/` and re-exported by `writer/types.ts`, the single source of truth for them within the backend. Modules SHALL import them from `writer/types.ts` or from the declaring file. Types that belong to one library module, such as `ChatOptions` in `writer/lib/chat-types.ts`, MAY be exported by that module.

#### Scenario: Shared type definitions enumerate the required contracts

- **WHEN** `writer/types.ts` is inspected
- **THEN** it SHALL export at least:
- `AppConfig`, the readonly configuration from environment variables
- `AppDeps`, the dependency injection bag with `config`, `safePath`, `pluginManager`, `hookDispatcher`, `buildPromptFromStory`, `buildContinuePromptFromStory`, `verifyPassphrase`, and `templateEngine`
- `SafePathFn` for the safe path resolution function
- `PluginManifest`, `PluginParameter`, and `PromptFragment` for `plugin.json`
- `PluginModule` for dynamically imported backend modules, with the optional members `register`, `default`, `getDynamicVariables`, and `registerRoutes`
- `HookHandler`: `(context: Record<string, unknown>) => Promise<void>`
- `HookStage`, the union of the backend hook stages and `strip-tags`
- `StoryEngine` for the result of `createStoryEngine`, with `stripPromptTags`, `buildPromptFromStory`, and `buildContinuePromptFromStory`
- `TemplateEngine` for the result of `createTemplateEngine`, with `renderSystemPrompt`, `validateTemplate`, and `ventoEnv`
- `BuildPromptResult` for the result of `buildPromptFromStory`, with at least `messages`, `previousContext`, `isFirstRound`, `ventoError`, `chapterFiles`, and `chapters`
- `BuildPromptFn` for the signature of `buildPromptFromStory`
- `RenderResult`, a discriminated union for the result of `renderSystemPrompt`: `messages` with `error: null`, or empty `messages` with a `VentoError`
- `LLMStreamChunk` for the parts of a streamed response
- `ProblemDetail` for RFC 9457 error responses
- `VentoError` for template errors

#### Scenario: AppDeps interface is importable
- **WHEN** a route module imports `AppDeps` from `writer/types.ts`
- **THEN** the imported interface SHALL provide type information for all dependency injection properties and `bun run typecheck` SHALL pass

#### Scenario: HookStage restricts to valid stages
- **WHEN** a developer attempts to use a string not in the `HookStage` union as a hook stage parameter
- **THEN** the TypeScript compiler SHALL report a type error at compile time

#### Scenario: RenderResult discriminated union
- **WHEN** code checks `result.error === null` on a `RenderResult` value
- **THEN** TypeScript SHALL narrow the type, so that `result.error` is a `VentoError` in the other branch

#### Scenario: PluginManifest covers plugin.json schema
- **WHEN** a `plugin.json` file is loaded and typed as `PluginManifest`
- **THEN** every field that `plugin-core` describes SHALL be accessible with its type
