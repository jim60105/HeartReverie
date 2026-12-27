# Proposal

## Why

`add-portable-test-harness` converted the library tests. The route, runtime, plugin, theme and script tests still need Deno to run.

## What Changes

- Convert the 45 remaining test files under `tests/writer/routes/`, `tests/writer/runtime/`, `tests/plugins/`, `tests/themes/` and `scripts/__tests__/` to `tests/_support/harness.ts` and `node:` modules.
- Let `runScript` pass script arguments and Deno permission flags.
- Fix a race in the WebSocket tests that lost messages and made `ws_test.ts` fail at random.
- No assertion is removed or weakened, and no production file or specification changes.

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
