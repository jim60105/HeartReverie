# Design

## Context

65 files are in scope: every file matched by `git grep -lE '\bDeno\.|@std/path' -- tests/writer/lib tests/writer/vendor`. `@std/assert` and `@std/testing/mock` stay; both ran under Bun in a trial. In that trial the core suite passed 440 of 489 tests under Bun with a temporary `Deno` shim; 47 of the 49 failures were configuration tests that spawn `deno eval`.

## Goals / Non-Goals

**Goals:** the files in scope contain no `Deno.` reference except the template payload strings noted below; the test and step counts reported by Deno do not drop.

**Non-Goals:** production code, `tests/writer/routes/`, `tests/plugins/`, `tests/themes/`, `scripts/__tests__/`, rewriting steps into `describe` blocks, and running Bun in CI.

## Decisions

### Harness contract

`tests/_support/harness.ts` exports exactly:

```ts
export interface TestContext {
  readonly name: string;
  step(name: string, fn: (t: TestContext) => void | Promise<void>): Promise<boolean>;
}
export type TestFn = (t: TestContext) => void | Promise<void>;
export interface TestDefinition {
  readonly name: string;
  readonly fn: TestFn;
  readonly ignore?: boolean;
  readonly sanitizeOps?: boolean;
  readonly sanitizeResources?: boolean;
}
export const test: {
  (name: string, fn: TestFn): void;
  (name: string, options: Omit<TestDefinition, "name" | "fn">, fn: TestFn): void;
  (definition: Omit<TestDefinition, "fn">, fn: TestFn): void;
  (definition: TestDefinition): void;
};

export function makeTempDir(options?: { prefix?: string }): Promise<string>;
export function makeTempDirSync(options?: { prefix?: string }): string;

export interface ScriptResult { readonly code: number; readonly stdout: string; readonly stderr: string }
export function runScript(
  file: string,
  options?: { cwd?: string; env?: Record<string, string> },
): Promise<ScriptResult>;
```

- On Deno, `test` is `Deno.test` itself, so sanitizers, filtering and coverage work as they do now. It is a constant, not a wrapper function: Deno would report every failing test at the wrapper's line.
- Without a `Deno` global, `test` registers with `bun:test`, loaded through a dynamic import whose specifier is built at run time so Deno never resolves it. Steps run in order. A failing step is recorded, `step` returns `false`, later steps still run, and the test then fails with an `AggregateError` whose message lists every failed step path. Bun prints the inner errors but not that message, so the harness also writes it to stderr. A step that the test does not await still runs in order and still counts. The sanitizer options are ignored. The timeout is 60 seconds.
- The file declares the parts of `Deno` it uses with a module-scoped `declare const Deno: { ... }`, so it also compiles without Deno's types. No test uses the object form of `t.step`, so the harness does not support it.
- `runScript` spawns `process.execPath` with `node:child_process`. Arguments are `["run", "-A", "--config=<root>/deno.json", file]` on Deno and `["--no-env-file", file]` on Bun. The child inherits the parent environment plus `env`. That includes the `DENO_COVERAGE_DIR` that `deno test --coverage` sets. The configuration suites rely on it; the harness tests, whose scripts are temporary, point it at their own directory.

### Conversion rules

Use a throwaway codemod for the mechanical part and do not commit it. `Deno.test` becomes `test`; `Deno.TestContext` becomes `TestContext`; `Deno.makeTempDir` and `Deno.makeTempDirSync` become the harness functions. For the rest:

| Deno | Replacement |
| --- | --- |
| `Deno.readTextFile(p)` | `fs.readFile(p, "utf8")` |
| `Deno.readFile(p)` / `Deno.readFileSync(p)` | `await fs.readFile(p)` (returns `Buffer`, a `Uint8Array`) |
| `Deno.writeTextFile(p, s, { mode })` / `Deno.writeFile` | `fs.writeFile(p, s, { mode })`; `createNew: true` becomes `flag: "wx"`, `append: true` becomes `flag: "a"` |
| `for await (const e of Deno.readDir(p))` | `for (const e of await fs.readdir(p, { withFileTypes: true }))` |
| `entry.isFile`, `entry.isDirectory`, `entry.isSymlink`, `stat.isFile`, `stat.isDirectory`, `stat.isSymlink` | method calls: `isFile()`, `isDirectory()`, `isSymbolicLink()` |
| `Deno.stat` / `Deno.lstat` / `Deno.rename` / `Deno.copyFile` / `Deno.chmod` | same name on `fs` |
| `Deno.realPath(p)` | `fs.realpath(p)` |
| `Deno.mkdir(p, opts)` | `fs.mkdir(p, opts)`, options unchanged |
| `Deno.remove(p)` on a file | `fs.rm(p)`; a missing path still rejects with `ENOENT` |
| `Deno.remove(p)` on an empty directory | `fs.rmdir(p)`; `fs.rm(p)` rejects directories |
| `Deno.remove(p, { recursive: true })` | `fs.rm(p, { recursive: true })` |
| `Deno.open(p, { write, create, truncate, mode })` | `fs.open(p, "w", mode)` |
| `Deno.open(p, { write, create, append, mode })` | `fs.open(p, "a", mode)` |
| `Deno.open(p, { write, append })` without `create` | `fs.open(p, constants.O_WRONLY \| constants.O_APPEND)`, `constants` from `node:fs` |
| `file.write(bytes)` / `file.close()` | `await handle.appendFile(bytes)` / `await handle.close()` |
| `Deno.FsFile`, `Deno.FileInfo`, `Deno.DirEntry` | `FileHandle` from `node:fs/promises`; `Stats`, `Dirent` from `node:fs` |
| `err instanceof Deno.errors.NotFound` | `isNotFound(err)` |
| `err instanceof Deno.errors.AlreadyExists` | `isAlreadyExists(err)` |
| `Deno.env.set("K", v)` / `Deno.env.delete("K")` / `Deno.build.os` | `process.env.K = v` / `delete process.env.K` / `process.platform` (`"windows"` becomes `"win32"`) |
| `Deno.env.get("K")` / `Deno.cwd()` / `Deno.exit(n)` / `Deno.args` | `process.env.K` / `process.cwd()` / `process.exit(n)` / `process.argv.slice(2)` |
| `@std/path` `SEPARATOR`, `fromFileUrl` | `sep` from `node:path`, `fileURLToPath` from `node:url`; other helpers keep their names in `node:path` |

Setting the environment uses `process.env.K = value`, and restoring an unset variable uses `delete process.env.K`. Assigning `undefined` stores the string `"undefined"`.

`Deno.symlink` becomes `fs.symlink`, `Deno.chdir` becomes `process.chdir`, `Deno.umask` becomes `process.umask`, `Deno.readDirSync` becomes `await fs.readdir`, and `Deno.env.toObject()` becomes `{ ...process.env }`.

`Deno.makeTempDir({ dir, prefix })` in `plugin-manager-schema-load.test.ts` becomes `fs.mkdtemp(join(dir, prefix))`; the harness has no `dir` option.

An `isFile` or `isDirectory` that stays a property still compiles, and `assert(stat.isFile)` then always passes. Search for these names without parentheses after the conversion.

Some tests stub functions of the `node:fs/promises` default export, which the converted fixture code now uses too. A fixture call must not run while a stub of the same function is active, so `llm_logger_test.ts` writes its oversized file before it stubs `open`.

`isNotFound` and `isAlreadyExists` recognize the Deno error classes by name. The step in `errors_test.ts` that covers this uses plain errors with those names.

Strings such as `{{ Deno.env.toObject() |> JSON.stringify }}` in `template_test.ts` are attack payloads for the SSTI checks. Leave them.

### Configuration suites

`config_test.ts` and `config_coverage_test.ts` write their script body to a file from `makeTempDir`, import `writer/lib/config.ts` by absolute `file://` URL and call `runScript`. Delete the `DENO_COVERAGE_DIR` handling: the child inherits the variable and Deno acts on it, so the report still includes these processes.

### Bench

`hooks_bench.ts` keeps its two dispatcher factories and, under `if (import.meta.main)`, runs each case 10 times with `performance.now()` and prints the mean.

## Risks / Trade-offs

- [Coverage falls because a child process no longer reports it] → task 3.2 runs the 85% gate, and the entry of `writer/lib/config.ts` is compared with the base commit. If it fails, add in-process tests for the uncovered branches; do not lower the gate.
- [A codemod drops a step] → task 3.1 compares counts with the base commit. The harness tests add their own tests and steps, so the increase has to equal exactly those; tests and steps are also counted per file.
