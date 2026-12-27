# Proposal

## Why

`add-portable-test-harness` converted the library tests. The route, runtime, plugin, theme and script tests still need Deno to run.

## What Changes

- Convert 42 existing test files under `tests/writer/routes/`, `tests/plugins/`, `tests/themes/` and `scripts/__tests__/`, plus the two files `isolate-http-runtime-adapter` adds under `tests/writer/runtime/`, to `tests/_support/harness.ts` and `node:` modules.
- No assertion, production file or specification changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The harness requirement in `test-infrastructure` already covers these files, so this change sets `skip_specs: true`.

## Impact

Test files only.

## Batch:

- depends-on: add-portable-test-harness

`add-bun-toolchain` needs every backend test on the harness.
