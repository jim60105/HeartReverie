# TypeScript Type System

## Purpose

TypeScript compiler configuration and shared type definitions for the writer backend, ensuring type safety across all modules.

## Requirements

### Requirement: TypeScript compiler configuration

The project SHALL enable strict mode in the root `tsconfig.json` with `strict: true`, `noImplicitAny: true`, `strictNullChecks: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, `noUnusedParameters: true`. These settings SHALL apply to all TypeScript files under `writer/`.

#### Scenario: Strict compiler options are enforced
- **WHEN** a developer runs `bun run typecheck` on any file under `writer/`
- **THEN** the TypeScript compiler SHALL use the strict settings defined in the root `tsconfig.json`, and any violation of strict rules SHALL produce a compile-time error

#### Scenario: Unused variables are rejected
- **WHEN** a TypeScript file under `writer/` contains an unused local variable or unused parameter
- **THEN** `bun run typecheck` SHALL report a compile-time error for the unused binding

#### Scenario: Unchecked indexed access prevented
- **WHEN** code indexes an array or object without a subsequent null/undefined guard
- **THEN** `bun run typecheck` SHALL report a type error because `noUncheckedIndexedAccess` causes indexed access to return `T | undefined`

### Requirement: Shared type definitions

A `writer/types.ts` file SHALL contain all shared interfaces and types used across the writer backend. This file SHALL be the single source of truth for cross-module type contracts, and SHALL define the configuration, dependency-injection, plugin-manifest, hook, engine, build-prompt, streaming, and error-shape contracts enumerated in the scenarios below.

#### Scenario: Shared type definitions enumerate the required contracts

- **WHEN** `writer/types.ts` is inspected
- **THEN** it SHALL define:
- `AppConfig` interface for readonly configuration from environment variables
- `AppDeps` interface for the dependency injection bag, including properties: `config`, `safePath`, `pluginManager`, `hookDispatcher`, `buildPromptFromStory`, `verifyPassphrase`
- `SafePathFn` type alias for the safe path resolution function
- `PluginManifest` interface for plugin.json schema, including properties: `name`, `version`, `description`, `type`, `tags`, `backendModule`, `frontendModule`, `promptStripTags`, `displayStripTags`, `promptFragments`, `parameters`
- `PluginParameter` interface for parameter entries in plugin manifests
- `PromptFragment` interface for prompt fragment entries in plugin manifests
- `PluginModule` interface for dynamically imported backend modules, with optional members: `register?: function`, `default?: function`
- `HookHandler` type: `(context: Record<string, unknown>) => Promise<void>`
- `HookStage` union type: `"prompt-assembly" | "response-stream" | "post-response" | "strip-tags"`
- `HookContext` union of stage-specific context interfaces for each lifecycle stage
- `StoryEngine` interface for `createStoryEngine` return type, with members: `stripPromptTags`, `loadStatus`, `buildPromptFromStory`
- `TemplateEngine` interface for `createTemplateEngine` return type, with members: `renderSystemPrompt`, `validateTemplate`, `ventoEnv`
- `BuildPromptResult` interface for `buildPromptFromStory` return, with members: `prompt`, `previousContext`, `statusContent`, `isFirstRound`, `ventoError`, `chapterFiles`, `chapters`
- `BuildPromptFn` type alias for the `buildPromptFromStory` function signature
- `RenderResult` discriminated union for `renderSystemPrompt` return: `{ content: string; error: null } | { content: null; error: object }`
- `OpenRouterStreamChunk` interface for SSE streaming response shapes
- `ProblemDetail` interface for RFC 9457 error response shape
- `VentoError` interface for template rendering error shape

#### Scenario: AppDeps interface is importable
- **WHEN** a route module imports `AppDeps` from `writer/types.ts`
- **THEN** the imported interface SHALL provide type information for all dependency injection properties and `bun run typecheck` SHALL pass

#### Scenario: HookStage restricts to valid stages
- **WHEN** a developer attempts to use a string not in the `HookStage` union as a hook stage parameter
- **THEN** the TypeScript compiler SHALL report a type error at compile time

#### Scenario: RenderResult discriminated union
- **WHEN** code checks `result.error === null` on a `RenderResult` value
- **THEN** TypeScript SHALL narrow the type so that `result.content` is known to be `string` within that branch

#### Scenario: PluginManifest covers plugin.json schema
- **WHEN** a plugin.json file is loaded and typed as `PluginManifest`
- **THEN** all declared properties (`name`, `version`, `description`, `type`, `tags`, `backendModule`, `frontendModule`, `promptStripTags`, `displayStripTags`, `promptFragments`, `parameters`) SHALL be accessible with their correct types

### Requirement: readTemplate signature and import convention preserved across the move

The moved `readTemplate` function in `writer/lib/prompt-file.ts` SHALL retain its exact signature `(config: { PROMPT_FILE: string; ROOT_DIR: string }) => Promise<{ content: string; source: "custom" | "default" }>`, including its explicit return type annotation and JSDoc. The new module SHALL use the project's internal import convention (`.ts`-suffixed local import specifiers) for its `node:path` `join` dependency, and SHALL carry the AGPL-3.0-or-later header required of every source file.

#### Scenario: Explicit return type retained

- **WHEN** `writer/lib/prompt-file.ts` is inspected
- **THEN** the exported `readTemplate` function SHALL declare the explicit return type `Promise<{ content: string; source: "custom" | "default" }>`

#### Scenario: Type check passes for the new module

- **WHEN** the backend type check is run after the move
- **THEN** it SHALL exit 0 with no type errors introduced by `writer/lib/prompt-file.ts` or the updated import in `writer/lib/chat-shared.ts`

#### Scenario: New library file carries the license header

- **WHEN** `writer/lib/prompt-file.ts` is created
- **THEN** it SHALL begin with the AGPL-3.0-or-later license header used across the backend source tree

### Requirement: No unsafe casts for pending plugin-init tracking in app.ts

`writer/app.ts` SHALL NOT use `as unknown as` casts or a smuggled `_pendingPluginInits` property to track pending async plugin route registrations. The pending registrations SHALL be stored in a statically-typed module-level `WeakMap<Hono, Promise<unknown>[]>`, so the compiler is not overruled at any touch point and no non-null assertion (`!`) is required to access the pending array.

#### Scenario: No as-unknown-as casts in app.ts

- **WHEN** `writer/app.ts` is searched with `grep -c "as unknown as"`
- **THEN** the count SHALL be 0

#### Scenario: No _pendingPluginInits property reference anywhere

- **WHEN** the codebase is searched with `grep -rn "_pendingPluginInits" writer/ tests/`
- **THEN** no matches SHALL be returned

#### Scenario: Type check passes after the change

- **WHEN** `bun run typecheck` is run after the change
- **THEN** it SHALL exit 0 with the WeakMap-based tracking fully type-checked and no suppressed type errors

### Requirement: No implicit any

No `any` type SHALL appear in production source code under `writer/`. The `unknown` type SHALL be used for values whose type is genuinely not known at compile time, with explicit type narrowing before use.

#### Scenario: Source code contains no any type
- **WHEN** a developer searches for the `any` type annotation in production files under `writer/` (excluding test files)
- **THEN** no occurrences SHALL be found

#### Scenario: Unknown values are narrowed before use
- **WHEN** a value is typed as `unknown`
- **THEN** the code SHALL narrow its type via type guards, `instanceof` checks, or conditional checks before accessing properties or methods on it

### Requirement: Functions declare explicit return types

All exported functions SHALL have explicit return type annotations. Functions SHALL NOT rely on TypeScript return type inference for their public API surface.

#### Scenario: Exported function has explicit return type
- **WHEN** a developer inspects any exported function in the `writer/` directory
- **THEN** the function declaration SHALL include an explicit return type annotation after the parameter list

#### Scenario: Type check validates return types
- **WHEN** `bun run typecheck` is run on the writer backend
- **THEN** it SHALL verify that all exported functions have return types consistent with their implementations

### Requirement: Relative import specifiers

All internal imports within the `writer/` directory SHALL use `.ts` file extensions in their import specifiers. Bare specifiers without extensions SHALL NOT be used for local module imports.

#### Scenario: Internal imports use .ts extension
- **WHEN** a TypeScript file under `writer/` imports another local module
- **THEN** the import path SHALL end with `.ts` (e.g., `import { safePath } from "./lib/utils.ts"`)

#### Scenario: Bun resolves .ts imports
- **WHEN** the Bun runtime loads a module with a `.ts` import specifier
- **THEN** the module SHALL resolve and load without errors
