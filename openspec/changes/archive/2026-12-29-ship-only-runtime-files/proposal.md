# Proposal

## Why

The container image contains all of `scripts/`: tests, helpers for development, and scripts that build or start the container itself. At run time only `introspect-hooks.ts` is used.

Three smaller gaps are closed with it. `scripts/podman-build-run.sh` passes the whole `.env` to the container, so `PORT` and the host paths in it reach the server: a host path in `PLUGIN_DIR` hides the external plugins, and one in `PLAYGROUND_DIR` stops the server at startup. Changes are developed in `.worktrees/`, which Git reports as untracked. And no test checks the mode of the directories that the routes create, although group-writable directories are what lets the image run under any user ID; the code that copies the images of a branched story does not request this mode.

## What Changes

- The image contains `scripts/introspect-hooks.ts` and no other file of `scripts/`.
- `scripts/podman-build-run.sh` sets `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` to the values of the container after `--env-file`.
- `.gitignore` contains `.worktrees/`.
- Branching a story requests the mode `775` for the image directory like for the others.
- A test creates directories through five routes and checks that each has the mode `775`.
- `CHANGELOG.md` describes the effects of the whole batch for users.

The changelog and the changed row of `docs/contributing/cli-scripts.md` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `containerization`: scripts in the image, and the environment that the helper script passes.
- `container-file-permissions`: `serve.sh` is not part of the image; directories that the routes create.
- `gitignore-config`: `.worktrees/`.

## Impact

`Containerfile`, `scripts/podman-build-run.sh`, `writer/routes/branch.ts`, `.gitignore`, two test files (one new), one row of the documentation and `CHANGELOG.md`. Whoever calls another script inside the container has to run it from a checkout.

## Batch:

- depends-on: keep-active-websockets-open
- depends-on: honor-strip-tag-flags
- depends-on: hint-at-misspelled-variables
- depends-on: tidy-plugin-settings-page
- depends-on: correct-stale-specs

The dependencies exist only for the changelog, which describes the other changes. This is the only change of the batch that edits `CHANGELOG.md`.
