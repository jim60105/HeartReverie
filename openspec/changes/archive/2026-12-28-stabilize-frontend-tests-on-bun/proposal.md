# Proposal

## Why

`bun run test:frontend` exits 1 in about one run out of four to six although all 1019 tests pass. The failure turns the CI jobs `test` and `coverage` and the workflow `release.yaml` red at random, so it can block a release. Some tests send real HTTP requests to `localhost:3000` and end before the answer arrives; the late error message then collides with the shutdown of the vitest worker.

## What Changes

- Keep seven frontend test files from sending requests by accident, and hold the polling timer in five more.
- Add a guard to the frontend suite: a `fetch` that no test mocks is answered locally, never leaves the process, and fails the test file with the method and URL.
- Unmount every component after its test.
- Stop the plugin settings page from sending a pending live validation after the user has left the page.
- Correct the comments that say Bun's `fetch` gives up after five minutes of silence. Measurements gave about 360 seconds.
- Name this `fetch` limit in the Unreleased section of `CHANGELOG.md`, for plugin authors.

vitest, its settings for pool and isolation, and the runtime stay as they are. No error is ignored, no command is repeated and no exit code is changed.

The wording of the changelog entry is human-reviewed; see "Review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vue-frontend-tests`: add the requirement that unmocked requests stay local and fail the test file.

## Impact

- Frontend tests, `reader-src/vite.config.ts`, and one lifecycle hook in `reader-src/src/components/PluginSettingsPage.vue`.
- Two comments in `writer/` and `tests/`, one changelog entry, one line in `AGENTS.md`.
- Authors of frontend tests have to mock every request from now on.
- No dependency, workflow or package script changes.

## Batch:

- depends-on: refresh-docs-for-bun (archived)

`replace-deno-fmt-lint-with-biome` reformats almost every file and has to land after this change. Both edit `AGENTS.md`.
