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
| `frontend-build` | same | copy `node_modules` from `deps`, then `package.json`, `scripts/vue-tsc.ts` and `reader-src/`; `bun run build:reader` |
| `final` | same | copy `node_modules` from `prod-deps`, application files, `package.json` and `bun.lock` |

Both installs use `--mount=type=cache,id=bun-$TARGETARCH$TARGETVARIANT,target=/root/.bun/install/cache`.

The upstream image has a user and a group `bun` with ID 1000, which would collide with `useradd -u $UID`. The final stage therefore runs `userdel -r bun` before the existing `useradd` line.

Final command: `["sh", "-c", "umask 0002 && exec bun --no-install --no-env-file writer/server.ts"]`. Bun has no permission flags. The Deno command granted unrestricted network, file, environment, subprocess and FFI access, so the process had no effective sandbox to lose. The container and the non-root user remain the boundary.

Copy `package.json` because `podman exec heartreverie bun run introspect:hooks` needs it. Remove `DENO_DIR` and `/deno-dir`. The `LABEL` description says Bun instead of Deno.

### Type check of the reader

`vue-tsc` adds its support for `.vue` files by patching `fs.readFileSync` while it requires the TypeScript compiler. Bun's `require` does not use that function. The plain compiler then runs, sees no `.vue` file and reports success. The base image contains no Node.js: its `node` is a link to Bun.

`scripts/vue-tsc.ts` replaces Bun's loader for the one file `typescript/lib/tsc.js`, so that the compiler is read through the patched function, and then calls `vue-tsc`. If the patch did not arrive, for example after an update of Bun or TypeScript, the script exits with 1. `build:reader` calls it everywhere, so CI, the release and the image build do the same check with and without Node.js. For a planted type error it prints the same messages as `vue-tsc` on Node.js.

Rejected: a Node.js image or package only for this step, because it brings a second runtime back; and a program of our own on the Volar API, because it would reimplement the command line and pin two more packages.

### Runtime module

`writer/runtime/http.ts` becomes a static re-export of `./http-bun.ts`. Delete `http-deno.ts`, the `HttpRuntime` interface, and the hand-written declarations of the `Bun` global, which only existed for Deno's type checker. Remove the `"Bun" in globalThis` guard in `legacy-specifiers.ts` and the `err.name` alternatives in `isNotFound` and `isAlreadyExists`. In `tests/_support/harness.ts` remove the Deno branch, `denoFlags` and the sanitizer options, which only had an effect on Deno, and import `bun:test` directly.

### Scripts

- `serve.sh`: check for `bun`; fail with `run "bun install" first` when `node_modules` is missing; warn when the plugin checkout has a `package.json` but no `node_modules`; keep `umask 0002`; end with `exec bun --no-install --no-env-file writer/server.ts`. The variables it exports do not change.
- `podman-build-run.sh`: before `podman run`, execute `bun install --frozen-lockfile` in `$PLUGINS_DIR`, so that the bind mount contains the plugin packages. `sharp` is a native package, so the script needs a Linux host like the container.

### deno.json

Keep only `fmt`, `lint` and the tasks `fmt`, `fmt:check` and `lint`. The package scripts of the same names already call `deno fmt`, `deno fmt --check` and `deno lint`. The version now lives in `package.json`.

### Workflows

Use `oven-sh/setup-bun@v2` with `bun-version: "1.4.4"` and `bun install --frozen-lockfile`.

- `ci.yaml`: `fmt-lint` keeps `denoland/setup-deno@v2` and its two `deno task` commands. `test` runs `bun run typecheck`, `bun run check:vento-helpers`, `bun run build:reader`, `bun run test`. The specification has always said that CI runs the helper check, but no workflow did. `coverage` runs `bun run test:coverage` and uploads to Codecov. Delete the `bun` job added earlier.
- `release.yaml`: `bun run typecheck`, `bun run build:reader`, `bun run test`.
- `copilot-setup-steps.yaml`: `bun install --frozen-lockfile`. Deno stays installed, because the agent has to run the formatter and the linter.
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

`.gitignore` keeps `node_modules/`, and `.containerignore` gets `**/node_modules/`, because its patterns match only at the root otherwise. In both, replace the `# Deno` heading with `# Bun`, and remove `writer/node_modules/`.

### Main spec texts outside the requirements

`openspec archive` only changes requirements, so this change edits these texts in `openspec/specs/` directly:

- `containerization` (introduction, Purpose, Acceptance Criteria), `writer-backend`, `coverage-quality-gate`, `gitignore-config`, `vue-component-architecture` and `plugin-asset-allowlist` say Bun, name the package scripts, or drop the runtime name. The Acceptance Criteria also said UID 1001, while the image has always used 1000.
- `deno-frontend-toolchain` loses its quoted introduction and its Acceptance Criteria. The archive refuses to retire a capability that holds text outside Purpose and the requirements, and nothing in the two parts outlives the capability.

## Risks / Trade-offs

- [Third-party plugins that use `Deno.*` stop loading] → the loader already isolates a failing plugin and logs it; the changelog names the replacement APIs.
- [Plugins that relied on the engine's import map or on downloads stop loading] → bare names resolve only from the plugin's location, and `jsr:` and `npm:` specifiers only to installed packages; the changelog says that a plugin needs its own packages.
- [Native `sharp` binary on the new base] → task 3.2 converts an image in the container.
- [arm64] → the publish workflow builds it natively. Local acceptance covers only the host architecture; check the first `latest` run by hand.
- [Publish order] → pushing this before the plugin repository has package scripts makes the `plugins` job fail after the core image is published.

## Migration Plan

1. Confirm that `add-bun-toolchain-to-plugins` is on GitGud `master`.
2. Push this change and watch one `latest` run, including the `plugins` job and the arm64 build.
3. To roll back, deploy the previous image tag and revert the commits. Data needs no conversion.
