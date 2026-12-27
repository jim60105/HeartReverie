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
export function test(name: string, fn: TestFn): void;
export function test(name: string, options: Omit<TestDefinition, "name" | "fn">, fn: TestFn): void;
export function test(definition: Omit<TestDefinition, "fn">, fn: TestFn): void;
export function test(definition: TestDefinition): void;

export function makeTempDir(options?: { prefix?: string }): Promise<string>;
export function makeTempDirSync(options?: { prefix?: string }): string;

export interface ScriptResult { readonly code: number; readonly stdout: string; readonly stderr: string }
export function runScript(
  file: string,
  options?: { cwd?: string; env?: Record<string, string> },
): Promise<ScriptResult>;
```

- On Deno, `test` forwards to `Deno.test` unchanged, so sanitizers, filtering and coverage work as they do now.
- Without a `Deno` global, `test` registers with `bun:test`, loaded through a dynamic import whose specifier is built at run time so Deno never resolves it. Steps run in order. A failing step is recorded, `step` returns `false`, later steps still run, and the test then fails with an `AggregateError` whose message lists every failed step path. The sanitizer options are ignored. The timeout is 60 seconds.
- The file declares the parts of `Deno` it uses with a module-scoped `declare const Deno: { ... }`, so it also compiles without Deno's types. No test uses the object form of `t.step`, so the harness does not support it.
- `runScript` spawns `process.execPath` with `node:child_process`. Arguments are `["run", "-A", "--config=<root>/deno.json", file]` on Deno and `["--no-env-file", file]` on Bun. The child inherits the parent environment plus `env`.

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

`Deno.symlink` becomes `fs.symlink`, `Deno.chdir` becomes `process.chdir`, and `Deno.env.toObject()` becomes `{ ...process.env }`.

Strings such as `{{ Deno.env.toObject() |> JSON.stringify }}` in `template_test.ts` are attack payloads for the SSTI checks. Leave them.

### Configuration suites

`config_test.ts` and `config_coverage_test.ts` write their script body to a file from `makeTempDir`, import `writer/lib/config.ts` by absolute `file://` URL and call `runScript`. Delete the `DENO_COVERAGE_DIR` handling; the parent process coverage does not depend on it.

### Bench

`hooks_bench.ts` keeps its two dispatcher factories and, under `if (import.meta.main)`, runs each case 10 times with `performance.now()` and prints the mean.

## Risks / Trade-offs

- [Coverage falls because subprocess coverage is no longer collected] → task 3.2 runs the 85% gate. If it fails, add in-process tests for the uncovered branches; do not lower the gate.
- [A codemod drops a step] → task 3.1 compares counts with the base commit.
