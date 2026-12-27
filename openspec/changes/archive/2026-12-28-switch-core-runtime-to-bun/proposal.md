# Proposal

## Why

The suite passes on Bun in CI and every Deno dependency is behind one adapter. This change makes Bun the runtime that is shipped, and removes the second toolchain so there is one way to install, run and test.

## What Changes

- **BREAKING**: the container image runs Bun 1.4.4. Backend plugins that use the `Deno` global stop loading. `jsr:` and `npm:` imports keep working for packages that are installed; packages are no longer provided by the engine's import map or downloaded at run time.
- **BREAKING**: contributors use `bun install` and `bun run <script>` in place of `deno task <task>`.
- `scripts/serve.sh`, `scripts/podman-build-run.sh` and the CI, release, publish and Copilot workflows use Bun.
- Remove `writer/runtime/http-deno.ts`, `deno.lock`, and everything in `deno.json` except formatter and linter settings.
- Keep `deno fmt` and `deno lint` for now, called through package scripts, so the switch contains no reformatting.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime`, `project-toolchain`: Bun is the runtime, and package scripts are the entry points.
- `containerization`, `container-file-permissions`, `unified-server`, `writer-backend`, `gitignore-config`: image, start-up and ignore rules name Bun.
- `ci-coverage-codecov-upload`, `ci-latest-publish-webhook-dispatch`, `coverage-quality-gate`, `test-infrastructure`, `frontend-tests`, `vue-frontend-tests`, `vue-component-architecture`, `security-headers`, `hook-inspector`, `template-editor`, `typescript-type-system`, `code-style-tooling`: commands become package scripts.
- `plugin-core`, `md-renderer`, `optional-llm-api-key`, `hook-observability`, `hook-parallel-dispatch`, `plugin-hooks`: drop the runtime name from otherwise unchanged requirements.
- `deno-migration`, `deno-frontend-toolchain`: retired.

## Impact

Image size and base layer, local development commands, all workflows, and third-party backend plugins. Story data, configuration variables, HTTP and WebSocket APIs and the plugin manifest do not change. Rolling back means deploying the previous image tag.

## Batch:

- depends-on: add-bun-toolchain
- depends-on: add-bun-toolchain-to-plugins (repository `HeartReverie_Plugins`; it must be on GitGud `master` before this change is pushed, because the publish workflow clones that branch and runs its package scripts)

`remove-deno-runtime-from-plugins` in the plugin repository and `refresh-docs-for-bun` here follow this change.
