# Proposal

## Why

The container image contains all of `scripts/`: tests, helpers for development, and scripts that build or start the container itself. At run time only `introspect-hooks.ts` is used.

Two smaller gaps are closed with it. Changes are developed in `.worktrees/`, which Git reports as untracked. And no test checks the mode of the directories that the routes create, although group-writable directories are what lets the image run under any user ID.

## What Changes

- The image contains `scripts/introspect-hooks.ts` and no other file of `scripts/`.
- `.gitignore` contains `.worktrees/`.
- A test creates directories through five routes and checks that each has the mode `775`.
- `CHANGELOG.md` describes the effects of the whole batch for users.

The changelog text is human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `containerization`: scripts in the image.
- `container-file-permissions`: `serve.sh` is not part of the image; directories that the routes create.
- `gitignore-config`: `.worktrees/`.

## Impact

`Containerfile`, `.gitignore`, a new test file and `CHANGELOG.md`. Whoever calls another script inside the container has to run it from a checkout.

## Batch:

- depends-on: keep-active-websockets-open
- depends-on: honor-strip-tag-flags
- depends-on: hint-at-misspelled-variables
- depends-on: tidy-plugin-settings-page
- depends-on: correct-stale-specs

The dependencies exist only for the changelog, which describes the other changes. This is the only change of the batch that edits `CHANGELOG.md`.
