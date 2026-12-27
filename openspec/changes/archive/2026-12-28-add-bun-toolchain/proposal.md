# Proposal

## Why

The backend and its tests no longer depend on Deno outside `writer/runtime/http-deno.ts` and the test harness. Before the container switches, the repository needs a Bun manifest, a Bun HTTP adapter and a CI job proving that the whole suite passes on Bun. Deno stays the shipped runtime in this change, so a problem found here does not affect users.

## What Changes

- Add `package.json`, `bun.lock`, `.npmrc`, `bunfig.toml` and a root `tsconfig.json`. Versions are the ones `deno.lock` resolves today; a trial with newer versions broke 12 frontend tests.
- Add `writer/runtime/http-bun.ts`. `http.ts` picks the adapter at start-up.
- Add `writer/runtime/legacy-specifiers.ts`, which lets external plugins keep `jsr:` and `npm:` import specifiers under Bun.
- Add a CI job that type-checks, builds and tests with Bun, next to the existing Deno jobs.
- Fix the type errors `tsc` reports and `deno check` does not.
- Turn off the five-minute idle limit of Bun's `fetch` for model requests.
- Copy `package.json` and `.npmrc` into the container image, so that Deno accepts the refreshed `deno.lock`.

## Capabilities

### New Capabilities

- `project-toolchain`: dependency manifest, lockfile, package scripts and static type checking for the core repository.

### Modified Capabilities

- `server-runtime`: add requirements for slow responses, silent models and external plugin import specifiers.
- `containerization`: the image contains `package.json` and `.npmrc`.
- `vento-prompt-template`: the types of the template engine come from the `ventojs` package.
- `backend-tests`, `typescript-type-system`, `typescript-security`: type checking runs through the package script.
- `deno-migration`: remove the rule that forbids `package.json` and `node_modules`.
- `docs-site`: scope the "no `package.json`" rule to documentation tooling.

## Impact

New root configuration files, two runtime modules, `.github/workflows/ci.yaml`, small type fixes, and a refreshed `deno.lock`, since Deno also reads `package.json`. The container image still runs Deno with the same package versions; two manifest files are added to it.

## Batch:

- depends-on: port-route-and-plugin-tests
- depends-on: add-bun-toolchain-to-plugins (repository `HeartReverie_Plugins`; one core test loads the sibling plugin checkout, which needs its installed packages under Bun)

`switch-core-runtime-to-bun` depends on this change.
