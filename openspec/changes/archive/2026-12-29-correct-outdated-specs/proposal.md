# Proposal

## Why

Several main specs describe a state that no longer exists. They require a Rust builder for a plugin that left the repository, a README that announces its binary, 113 test cases ported from Deno, and status 426 where the server answers 404. Whoever follows them builds the wrong thing.

## What Changes

- `containerization` and `gitignore-config`: remove everything about the Rust CLI of the former `state` plugin, and add `themes/` and `scripts/` to the files of the image. The requirement for the wording of the root README goes; people review that text.
- `websocket-connection`: a plain `GET /api/ws` answers 404, as the server does.
- `frontend-tests` and `vue-frontend-tests`: remove the test counts of the Deno migration, the parsers that moved to plugins, and example components that do not exist.
- `test-infrastructure`: the tests of the frontend are in `reader-src/src/`, and those of the scripts in `scripts/__tests__/`.
- `.containerignore`: remove the entry for `plugins/state/rust/`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `containerization`: one Containerfile, no Rust; the requirement about the README quick start is removed.
- `gitignore-config`: no Rust project.
- `websocket-connection`: status of a request without upgrade headers.
- `frontend-tests`, `vue-frontend-tests`, `test-infrastructure`: requirements name what exists.

## Impact

Specs and two lines of `.containerignore`. No code, test or image content changes.

## Batch:

- depends-on: none

No implementation file overlaps with another change of the batch. `count-only-open-websockets` changes another requirement of `websocket-connection`. Paths and plugins that moved are in `correct-moved-names-in-specs`. The delta for `container-file-permissions` is part of `fix-foreign-file-and-directory-errors`.
