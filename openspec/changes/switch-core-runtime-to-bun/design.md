# Design

## Context

- `Containerfile` has the stages `download`, `deno-cache`, `frontend-build` and `final`.
- `docker-publish-latest.yaml` job `plugins` clones the plugin repository's `master` and runs five Deno commands.
- `scripts/podman-build-run.sh` bind-mounts the host plugin checkout over `/app/external-plugins`, which hides the `node_modules` baked into the plugin image.
- `deno.json` holds the version, tasks, imports and compiler options, plus the formatter and linter settings.

## Goals / Non-Goals

**Goals:** no shipped or CI code path runs Deno except `deno fmt` and `deno lint`.

**Non-Goals:** prose documentation, skills and `AGENTS.md` (`refresh-docs-for-bun`); replacing the formatter and linter (`replace-deno-fmt-lint-with-biome`); the version bump and release; a `Deno` global shim.

## Decisions

### Containerfile

Keep the `download` stage, the labels, the UID, port and volume settings and the `dumb-init` entrypoint. Replace the rest:

| Stage | Base | Work |
| --- | --- | --- |
| `deps` | `docker.io/oven/bun:1.4.4-debian` | copy `package.json`, `bun.lock`, `.npmrc`; `bun install --frozen-lockfile` |
| `prod-deps` | same | same files; `bun install --frozen-lockfile --production` |
| `frontend-build` | same | copy `node_modules` from `deps`, then `package.json` and `reader-src/`; `bun run build:reader` |
| `final` | same | copy `node_modules` from `prod-deps`, application files, `package.json` and `bun.lock` |

Both installs use `--mount=type=cache,id=bun-$TARGETARCH$TARGETVARIANT,target=/root/.bun/install/cache`.

The upstream image is documented to ship a `bun` user with UID 1000, which would collide with `useradd -u $UID`. This could not be checked while planning because the registry was unreachable. Task 1.1 checks it. If the user exists, the final stage runs `userdel -r bun` before the existing `useradd` line.

Final command: `["sh", "-c", "umask 0002 && exec bun --no-install --no-env-file writer/server.ts"]`. Bun has no permission flags. The Deno command granted unrestricted network, file, environment, subprocess and FFI access, so the process had no effective sandbox to lose. The container and the non-root user remain the boundary.

Copy `package.json` because `podman exec heartreverie bun run introspect:hooks` needs it. Remove `DENO_DIR` and `/deno-dir`. The `LABEL` description says Bun instead of Deno.

### Runtime module

`writer/runtime/http.ts` becomes a static re-export of `./http-bun.ts`. Delete `http-deno.ts`. Remove the `"Bun" in globalThis` guard in `legacy-specifiers.ts` and the `err.name` alternatives in `isNotFound` and `isAlreadyExists`. In `tests/_support/harness.ts` remove the Deno branch and import `bun:test` directly.

### Scripts

- `serve.sh`: check for `bun`; fail with `run "bun install" first` when `node_modules` is missing; keep `umask 0002`; end with `exec bun --no-install --no-env-file writer/server.ts`. The variables it exports do not change.
- `podman-build-run.sh`: before `podman run`, execute `bun install --frozen-lockfile` in `$PLUGINS_DIR`, so that the bind mount contains the plugin packages.

### deno.json

Keep only `fmt`, `lint` and the tasks `fmt`, `fmt:check` and `lint`. The package scripts of the same names already call `deno fmt`, `deno fmt --check` and `deno lint`. The version now lives in `package.json`.

### Workflows

Use `oven-sh/setup-bun@v2` with `bun-version: "1.4.4"` and `bun install --frozen-lockfile`.

- `ci.yaml`: `fmt-lint` keeps `denoland/setup-deno@v2` and its two `deno task` commands. `test` runs `bun run typecheck`, `bun run build:reader`, `bun run test`. `coverage` runs `bun run test:coverage` and uploads to Codecov. Delete the `bun` job added earlier.
- `release.yaml`: `bun run typecheck`, `bun run build:reader`, `bun run test`.
- `copilot-setup-steps.yaml`: `bun install --frozen-lockfile`.
- `docker-publish-latest.yaml`, job `plugins`: set up Bun, and keep Deno `2.8.0` for the formatter and linter. `check_plugins` runs these lines in order:

  ```text
  bun install --frozen-lockfile
  bun run test
  bun run test:coverage
  bun run coverage:gate
  bun run fmt:check
  bun run lint
  ```

  The step that exports the checked commit uses `git archive`, so `node_modules` never enters the build context.

### Ignore files

`.gitignore` and `.containerignore` keep `node_modules/`; replace the `# Deno` heading with `# Bun`, and remove `writer/node_modules/`.

### Archive-time wording review

The archive maintainer edits these Purpose or introduction texts by hand and reviews the wording: `containerization`, `writer-backend`, `coverage-quality-gate`, `gitignore-config`, `vue-component-architecture`. Each says Bun, or drops the runtime name. The free-text "Acceptance Criteria" section at the end of `containerization` gets the same review.

## Risks / Trade-offs

- [Third-party plugins that use `Deno.*` stop loading] → the loader already isolates a failing plugin and logs it; the changelog names the replacement APIs.
- [Native `sharp` binary on the new base] → task 3.2 converts an image in the container.
- [arm64] → the publish workflow builds it natively. Local acceptance covers only the host architecture; check the first `latest` run by hand.
- [Publish order] → pushing this before the plugin repository has package scripts makes the `plugins` job fail after the core image is published.

## Migration Plan

1. Confirm that `add-bun-toolchain-to-plugins` is on GitGud `master`.
2. Push this change and watch one `latest` run, including the `plugins` job and the arm64 build.
3. To roll back, deploy the previous image tag and revert the commits. Data needs no conversion.
