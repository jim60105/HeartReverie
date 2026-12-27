# Proposal

## Why

The backend suite registers tests with `Deno.test` and `t.step` and prepares fixtures with `Deno.*`. Bun's runner has no equivalent of nested steps. Rewriting about 1,350 steps by hand would risk losing coverage at the moment it matters most. A small harness lets the same test bodies run under either runner.

## What Changes

- Add `tests/_support/harness.ts` with `test`, `makeTempDir`, `makeTempDirSync` and `runScript`.
- Convert 65 files under `tests/writer/lib/` and `tests/writer/vendor/` to the harness and `node:` modules.
- Replace `deno eval` in the two configuration suites with temporary scripts run by `runScript`.
- Turn `hooks_bench.ts` into a script that prints timings, since `Deno.bench` has no portable form.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `test-infrastructure`: add the requirements that a failing step fails its test without skipping later steps, and that the script helper returns the result of its child process.
- `deno-migration`: remove the requirement that all tests use `Deno.test()`.

## Impact

Test files only. No production file changes.

## Batch:

- depends-on: isolate-http-runtime-adapter

`port-route-and-plugin-tests` uses the harness added here.
