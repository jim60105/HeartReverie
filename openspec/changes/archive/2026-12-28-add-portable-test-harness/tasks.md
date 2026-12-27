# Tasks

Follow the contract and rules in `design.md`. Run commands from the core repository root. Before editing, save the last summary line of `deno task test:backend` on the base commit; it has the form `ok | N passed (M steps)`.

## 1. Harness

- [x] 1.1 Add `tests/_support/harness.ts` and `tests/writer/lib/harness_test.ts`. The test file covers a passing nested step, `runScript` returning a non-zero code with captured output, environment passing, every call form of `test`, and the temporary directories. Verify with `deno test -A tests/writer/lib/harness_test.ts` and `bun test --no-env-file ./tests/writer/lib/harness_test.ts` (Bun 1.4.4).
- [x] 1.2 In the same test file, write a fixture into a temporary directory that registers a test with a failing first step and a second step that writes a marker file. Run it with `node:child_process` and `process.execPath`: `["test", "-A", "--config=<root>/deno.json", file]` on Deno, `["test", "--no-env-file", file]` on Bun. `runScript` starts scripts, not test runners, so it is not used here. Assert a non-zero exit and that the marker exists. Nothing in the repository fails on purpose. Verify with the two commands from 1.1.

## 2. Conversion

- [x] 2.1 Convert the files in scope whose names start with `chat`, `hook`, `llm`, `logger`, `plugin` or `path`. Verify with `deno test -A tests/writer/lib/`.
- [x] 2.2 Convert the remaining files in scope, including the two configuration suites and `hooks_bench.ts`. Verify with `deno test -A tests/writer/lib/ tests/writer/vendor/`, and `deno run -A tests/writer/lib/hooks_bench.ts` prints two means.

## 3. Integration

- [x] 3.1 `git grep -nE '\bDeno\.' -- tests/writer/lib tests/writer/vendor` lists only the SSTI payload strings, and `git grep -nE '@std/(path|fs)' -- tests/writer/lib tests/writer/vendor` prints nothing. `deno task test:backend` reports the saved N and M plus the tests and steps of `harness_test.ts`.
- [x] 3.2 Run `deno task fmt:check && deno task lint && deno task test:coverage`. The gate passes at 85.
