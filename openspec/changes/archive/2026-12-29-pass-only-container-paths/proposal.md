# Proposal

## Why

`scripts/podman-build-run.sh` passes `.env` to the container. Since the last batch it replaces the port and the main directories, but `THEME_DIR`, `PROMPT_FILE`, `LOG_FILE` and `LLM_LOG_FILE` still arrive unchanged. An absolute path of the host does not exist in the container: the themes are missing, or the prompt and the logs are written to a place that is lost with the container, if they can be written at all.

Two gaps of the tests are closed with it. The test of `useAuth().verify()` accepts any request, whatever its address and headers. And the backend tests leave more than two hundred directories in the temporary directory of the system with every run.

## What Changes

- The script replaces absolute host paths of these four variables with the default paths of the container and prints a notice. A relative path, for example below `playground/`, works in both places and stays.
- `makeTempDir()` of the test harness removes its directories after the last test of a file, and nothing else, even when a test has changed `TMPDIR`, the working directory or a link.
- The test of `verify()` checks the address, the method and the header.
- `CHANGELOG.md` describes the effects of the whole batch for users.

The changelog and the changed row of `docs/contributing/cli-scripts.md` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `containerization`: the environment that the helper script passes.

## Impact

`scripts/podman-build-run.sh`, `tests/_support/harness.ts`, three test files, one row of the documentation and `CHANGELOG.md`.

## Batch:

- depends-on: show-template-errors-in-chat
- depends-on: tighten-plugin-loading
- depends-on: quiet-template-lint
- depends-on: report-settings-load-failures

The dependencies exist only for the changelog, which describes the other changes. The changes `abort-generations-with-reused-ids`, `remove-unused-template-code` and `align-specs-with-code` have no entry in it. This is the only change of the batch that edits `CHANGELOG.md`.
