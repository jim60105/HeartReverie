# Design

## Context

- `plugins/state/` left this repository in commit `0f8786b` (2026-04-15). The `state` plugin in the plugin repository is TypeScript.
- Hono's `upgradeWebSocket()` passes a request without upgrade headers on, and the fallback for `/api/*` answers `404 Not Found`. The frontend never sends such a request, so the spec changes and not the server.
- `extractStatusBlocks()`, `parseStatus()`, `renderStatusPanel()`, `extractOptionsBlocks()`, `parseOptions()`, `extractVariableBlocks()`, `renderVariableBlock()` and `renderVentoError()` do not exist in this repository. `escapeHtml()` and `reinjectPlaceholders()` do, with tests in `reader-src/src/lib/__tests__/`.
- `bun run test` runs the tests in `tests/writer`, `tests/plugins`, `tests/themes`, `scripts/__tests__` and `reader-src/src/**/__tests__/`. There is no `tests/reader/`. `reader-src/vite.config.ts` sets the environment `happy-dom`.
- `StatusBar.vue` does not exist. The scenarios use `VentoErrorCard.vue` and `ChatInput.vue` as examples. `ChatInput` emits `send`.
- The Vitest configuration collects `src/**/__tests__/**/*.test.ts` only. Some components and composables have no test of their own, so the statement that every source module has a test file goes. Seven backend test files end in `.test.ts` and the others in `_test.ts`; `bun test` runs both.

## Goals / Non-Goals

**Goals:** the six specs match the repository.

**Non-Goals:**

- Text inside a requirement. The archive step applies the deltas; the implementer does not edit it.
- Specs outside the six. `correct-moved-names-in-specs` covers paths and plugins that moved.
- Changes to code or tests.

## Decisions

A delta can only change requirements. The implementer therefore edits the text outside them in `openspec/specs/`, as earlier changes did.

### `openspec/specs/containerization/spec.md`

The introduction under the title:

> Defines requirements for containerizing the application with one multi-stage `Containerfile` that runs on Bun.

The Purpose:

> This specification covers the container image of HeartReverie. One root `Containerfile` installs the packages, builds the frontend and assembles a runtime image without development packages. The design follows OCI best practices including non-root execution, proper signal handling, BuildKit cache optimization, and OpenShift compatibility.

The section "Acceptance Criteria" at the end of the file:

```markdown
## Acceptance Criteria

1. `podman build -t heartreverie:latest .` completes successfully
2. The built image starts and the server listens on port 8080
3. The container runs as non-root (UID 1000 by default, GID 0)
4. `dumb-init` is PID 1 inside the running container
5. `LABEL` is the last instruction in the root Containerfile
6. The image does not contain playground data, `.env`, `.certs/`, or development-only files
```

### `openspec/specs/gitignore-config/spec.md`

The Purpose:

> Ensures that the root `.gitignore` covers the project's own artifacts and the standard Bun, editor and operating system patterns.

### `.containerignore`

Remove the comment `# Rust source (binary is at plugins/state/state-patches)`, the entry `plugins/state/rust/` and the blank line after it.

## Risks / Trade-offs

- [The archive replaces the edited files] → it changes only the requirement blocks and keeps other text; a trial archive of the whole batch confirmed this.
