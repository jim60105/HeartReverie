# Proposal

## Why

`bun run test:backend` works on the story data of the checkout that it runs in. `tests/writer/lib/template_test.ts` writes lore passages such as `setting.md`, `plain.md`, `a.md` and `b.md` into `playground/_lore/` and deletes them again. A passage of the user with one of these names is lost. `scripts/__tests__/introspect-hooks_test.ts` starts a child process in the checkout, which creates files below `playground/_logs/` and `playground/_plugins/` and reads `.env`.

`tests/writer/lib/logger_test.ts`, which was suspected first, writes only into temporary directories.

## What Changes

- A module that Bun loads before every backend test file moves the data directory to a temporary one and turns the log files off.
- The module refuses every call through the default import of `node:fs/promises` that names a path below `playground/` of the checkout, and fails the test file, even when the code under test catches the error.
- The test of `introspect-hooks` runs its child process in a temporary directory.
- `AGENTS.md` names the rule. It also says that commits need `git commit -s`, which every commit of the project uses but no text mentions.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `test-infrastructure`: backend tests stay out of the story data.

## Impact

`bunfig.toml`, `tests/_support/playground-guard.ts` (new), three test files and `AGENTS.md`. The server and the reader do not change. The wording in `AGENTS.md` is documentation that a person reviews; no requirement covers it.

## Batch:

- depends-on: none

Apply this change first: until it is merged, the backend suite must not run in the original checkout. `refuse-writes-in-reader-only-mode` edits another part of `AGENTS.md`. This change has no changelog entry, because nothing changes for users.
