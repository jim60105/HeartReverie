# Proposal

## Why

Commands that a reader copies from the documentation fail. The quick start in `README.md` stops because `./playground` does not exist, and with that directory the server exits with `EACCES` under rootless Podman. `scripts/serve.sh` starts whatever checkout is in `~/repos/HeartReverie` and overrides the plugin, story and reader directories that the caller set.

## What Changes

- `README.md`: the quick start creates `playground/` and maps the user ID, as `docs/self-host/installation.md` already does.
- `scripts/serve.sh`: derive the project from the location of the script. `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from the caller win over the defaults. The default plugin directory stays `HeartReverie_Plugins` beside the checkout.
- `scripts/podman-build-run.sh`: the startup summary shows the line with the loaded plugins again.
- `scripts/serve-docs.sh` and `scripts/sync-playground.sh` become executable, because `README.md` and `docs/contributing/cli-scripts.md` call them directly.
- `AGENTS.md` and `docs/contributing/cli-scripts.md` no longer describe the fixed paths.

The Chinese wording is human-reviewed; see "Review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `unified-server`: add the requirement that the start script follows its own checkout and respects the caller's directories.

## Impact

Three shell scripts, two file modes, one new test file, `README.md`, `AGENTS.md` and one contributor page. The server and the container image do not change.

## Batch:

- depends-on: none

`repair-docs-and-skill-links` edits `README.md`, `AGENTS.md` and `docs/contributing/cli-scripts.md` too and goes after this change. No file overlaps with the other changes of the batch.
