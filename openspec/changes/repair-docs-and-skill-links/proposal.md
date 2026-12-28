# Proposal

## Why

The plugin skill sends agents to documentation files that do not exist, `docs/contributing/openspec.md` links to a missing file, and `AGENTS.md` names the wrong default for `reasoningEffort`. The plugin overview shows files that were renamed or moved. The pages also mix three words for a container image. The installation pages tell users of Docker and of Podman as root to drop `--userns`. The server then cannot start if `playground/` does not belong to UID 1000.

## What Changes

- The skill `heartreverie-create-plugin` and one code comment point to the present pages under `docs/plugin-dev/`. Two headings that the tables of contents of the skill link to are restored.
- `docs/contributing/openspec.md` describes the present files in `openspec/`.
- `AGENTS.md` gives `"medium"` as the default for `reasoningEffort`.
- The plugin tree in `docs/plugin-dev/overview.md` matches the repository.
- `README.md`, `AGENTS.md` and three pages name `--user "$(id -u):0"` as the replacement for `--userns` with Docker and with Podman as root.
- `docs/` and `README.md` call a container image 映像檔 throughout.
- `CHANGELOG.md` lists the user-visible fixes of this batch.

The Chinese wording and the changelog text are human-reviewed; see "Review" in `design.md`.

## Capabilities

No requirement changes, so `.openspec.yaml` sets `skip_specs: true`.

### New Capabilities

None.

### Modified Capabilities

None.

## Impact

Documentation, one agent skill, and one comment in `writer/routes/templates-path.ts`. No behaviour changes.

## Batch:

- depends-on: fix-local-run-commands
- depends-on: fix-foreign-file-and-directory-errors
- depends-on: cancel-stale-editor-requests
- depends-on: count-only-open-websockets
- depends-on: reject-directories-as-templates

The first one edits `README.md`, `AGENTS.md` and `docs/contributing/cli-scripts.md` too. The changelog entries describe all five, and no other change of the batch edits `CHANGELOG.md`. Independent of `raise-lint-severities`, `correct-outdated-specs` and `correct-moved-names-in-specs`.
