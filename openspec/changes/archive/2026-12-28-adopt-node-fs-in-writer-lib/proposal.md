# Proposal

## Why

The backend is moving from Deno to Bun. `writer/lib/` calls `Deno.*` directly, and Bun has no `Deno` global. Node's built-in modules run on both, so the library layer can move first while Deno stays the runtime and the existing suite guards every step.

## What Changes

- Replace every `Deno.*` call and the `@std/path` / `@std/crypto` imports in 32 `writer/lib/` files with `node:` modules.
- Classify filesystem failures by error code through two helpers in `writer/lib/errors.ts`.
- Fix template lint positions. `positionFromError` trusts `line`/`column` on the thrown error. Bun's engine sets those on every `Error` to a JavaScript source location, so nested-message diagnostics were dropped in a Bun trial run. The template offset now decides the position.
- No change to HTTP behaviour, on-disk layout, file modes or configuration.

## Capabilities

### New Capabilities

- `server-runtime`: guarantees the backend keeps regardless of the JavaScript runtime that executes it.

### Modified Capabilities

- `deno-migration`: remove the requirements that mandate Deno filesystem, path and environment APIs.
- `error-handling-conventions`, `batch-chapter-loading`, `chapter-paragraph-insertion`, `continue-last-chapter`, `container-file-permissions`, `file-based-prompt-storage`, `lore-storage`, `plugin-core`: restate existing behaviour without Deno API names.
- `typescript-type-system`: the moved prompt-file helper imports `join` from `node:path`.
- `template-editor`: add the template-offset rule for lint positions.

## Impact

`writer/lib/*.ts`, three `catch` conditions in `writer/routes/` that classify errors thrown by the library, and the tests that stub `Deno` members for it. No dependency is added.

## Batch:

First core change of the Bun migration. No prerequisite. `adopt-node-fs-in-writer-routes` depends on it. The changes in `HeartReverie_Plugins` touch another repository and do not conflict.
