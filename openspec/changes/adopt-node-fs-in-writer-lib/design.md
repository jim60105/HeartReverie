# Design

## Context

Files in scope, with the number of matching lines each:

- `writer/lib/chat-chapter-finalize.ts` (5)
- `writer/lib/chat-chapter-io.ts` (9)
- `writer/lib/chat-llm-fetch.ts` (1)
- `writer/lib/chat-shared.ts` (2)
- `writer/lib/chat-stream-and-persist.ts` (1)
- `writer/lib/chat-stream.ts` (1)
- `writer/lib/config.ts` (17)
- `writer/lib/errors.ts` (1)
- `writer/lib/hooks-runner-view.ts` (1)
- `writer/lib/hooks.ts` (1)
- `writer/lib/logger-console.ts` (2)
- `writer/lib/logger-file-sink.ts` (5)
- `writer/lib/logger.ts` (8)
- `writer/lib/lore-collect.ts` (8)
- `writer/lib/middleware.ts` (3)
- `writer/lib/path-allowlist.ts` (4)
- `writer/lib/path-safety.ts` (18)
- `writer/lib/plugin-loader-manifest.ts` (2)
- `writer/lib/plugin-loader.ts` (4)
- `writer/lib/plugin-manager.ts` (2)
- `writer/lib/plugin-prompt-vars.ts` (3)
- `writer/lib/plugin-settings.ts` (5)
- `writer/lib/plugin-validators-frontend-imports.ts` (4)
- `writer/lib/plugin-validators-frontend-styles.ts` (4)
- `writer/lib/prompt-file.ts` (4)
- `writer/lib/story-chapter-io.ts` (14)
- `writer/lib/story-config.ts` (9)
- `writer/lib/story-prompt-builder.ts` (2)
- `writer/lib/template-preview.ts` (3)
- `writer/lib/template.ts` (2)
- `writer/lib/themes.ts` (4)
- `writer/lib/usage.ts` (12)

`logger-file-sink.ts`, `logger.ts`, `chat-chapter-io.ts` and `chat-stream.ts` hold open file handles. The rest use one-shot calls.

## Goals / Non-Goals

**Goals:** no `Deno.` reference and no `@std/path` or `@std/crypto` import remains in `writer/lib/`; tests pass on Deno.

**Non-Goals:** `writer/routes/` (except the three conditions under "Library errors reaching routes"), `writer/app.ts`, `writer/server.ts`, `plugins/`, `scripts/`, test files beyond the stubs listed below, `@std/yaml` and `@std/toml` (they install from the JSR npm registry and stay), and any Bun file.

## Decisions

### Error helpers

Add to `writer/lib/errors.ts`:

```ts
export function errorCode(err: unknown): string | undefined {
  return err instanceof Error && "code" in err && typeof err.code === "string"
    ? err.code
    : undefined;
}
export function isNotFound(err: unknown): boolean {
  return errorCode(err) === "ENOENT" || (err instanceof Error && err.name === "NotFound");
}
export function isAlreadyExists(err: unknown): boolean {
  return errorCode(err) === "EEXIST" || (err instanceof Error && err.name === "AlreadyExists");
}
```

The `name` checks keep `writer/routes/` working while it still throws Deno errors into library helpers. `switch-core-runtime-to-bun` removes them.

### API mapping

Import style is fixed: `import fs from "node:fs/promises"`, `import process from "node:process"`, and named imports from `node:path`. Production code always calls `fs.<fn>(...)` through the default import. Tests then replace a member with `stub(fs, "<fn>", ...)`; this was checked on Deno 2.9 and Bun 1.4.4. A named import such as `import { readFile } from "node:fs/promises"` cannot be stubbed and is not allowed here.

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

Two traps deserve a grep after the edit. `entry.isFile` without parentheses is a function and always truthy, so a missed call silently changes directory filtering. A `FileHandle` whose `close()` is not awaited can be garbage collected while open, which Bun reports as an error.

### Library errors reaching routes

Library calls now reject with Node errors, which are not instances of `Deno.errors.*`. Three route `catch` blocks classify an error that a library call can throw, so their condition becomes `isNotFound(err)` in this change. Without it a 404 (or the default-template fallback) would turn into a 500:

- `writer/routes/chapters.ts`, `DELETE .../chapters/last`, around `deleteLastChapter`
- `writer/routes/ws-chat.ts`, the resend path, around `deleteLastChapter`
- `writer/routes/prompt.ts`, `preview-prompt`, around `readTemplate`

Every other `Deno.errors` check in `writer/routes/` guards a direct `Deno.*` call and stays for the next change.

### File modes

`Deno.writeTextFile(p, s, { mode })` sets the mode with `chmod`, regardless of the umask. `fs.writeFile` passes the mode to `open`, so the umask filters it, on Deno and on Bun. The writes that stage a temporary file and rename it over the target (`path-safety.ts`, `story-chapter-io.ts`, `usage.ts`) therefore call `fs.chmod(tmpPath, 0o664)` before the rename. `story-config.ts` already sets the mode after its rename. `open` and `mkdir` were umask-filtered before and stay so.

### File handles

- `openChapterForStream` returns `{ file: FileHandle | null; preContent: string }`. Its `continue-last-chapter` branch opens without `O_CREAT`, so a deleted chapter still yields `ChatError("no-chapter", ..., 400)`.
- `chat-stream.ts` writes with `file.appendFile(...)` and awaits `file.close()` at the existing close site. A failed close is logged there, so it cannot replace the stream's own result or error.
- `initLogger` closes a handle it opened when a later step of the same setup fails.
- `resetFileSink` stays synchronous. `_resetLogger()` calls it, and more than 80 test call sites call that without `await`. It detaches the handle from the state first, then runs `void handle.close().catch((err) => console.error("[logger] failed to close log file", err))`. `closeFileSink` awaits its close.
- `rotate` awaits `state.file.close()` before renaming.

### Terminal, colour and constant-time comparison

`shouldUseAnsiColors` returns `false` when `process.env.NO_COLOR` is a non-empty string, otherwise whether the requested stream's `isTTY` is `true`. `middleware.ts` imports `timingSafeEqual` from `node:crypto`. That version throws on unequal lengths; the existing code already pads to equal length first, so keep that code as it is.

### Lint positions

In `positionFromError` (`writer/lib/template-lint-check.ts`) delete the branch that reads `line` and `column`. Use `position` when it is a number, otherwise return `{ line: 1, column: 1 }`. Verified on both runtimes: a nested message at offset 21 gives line 2, column 1. Replace the test `positionFromError: line+column path` in `tests/writer/lib/template-lint-branches_test.ts` with one that passes an `Error` carrying `line: 116, column: 17, position: 21` and expects the position computed from the offset.

### Tests that patch Deno

Change these to patch `fs` (or `process.stdout` / `process.stderr` through `Object.defineProperty(..., "isTTY", { value: false, configurable: true })`, restored in `finally`):

- `tests/writer/lib/logger_test.ts:148,167,454,472`
- `tests/writer/lib/llm_logger_test.ts:287`
- `tests/writer/lib/story-config_test.ts:312,326,342,364`
- `tests/writer/lib/usage_test.ts:219`

Simulated failures throw `Object.assign(new Error("denied"), { code: "EACCES" })`. Route tests that patch `Deno` for library calls (`tests/writer/routes/story-config_test.ts:266,285`) change here too, because `story-config.ts` is a library file. Route tests that patch calls made by route files stay for the next change, including `tests/writer/routes/story-config_test.ts:232,248`, which patch the route's own `Deno.stat`.

## Risks / Trade-offs

- [A `Dirent` method used as a property] → grep in task 2.3, plus the directory-listing tests.
- [Partial writes] → `FileHandle.appendFile` writes the whole buffer; `FileHandle.write` may not, so do not use it.
- [Directory listing order] `Deno.readDir` returns raw filesystem order. `fs.readdir` returns the same order on Deno 2.9.0 and Bun 1.4.4 but sorts by name on Deno 2.9.10, the version in the current base image. Plugin discovery there becomes alphabetical, which decides ties between equal hook or fragment priorities, collisions between plugin variables of the same name, and the order in which plugin stylesheets load. The order of `lore_tags`, and of lore passages with equal priority and filename, follows the listing too. No specification defines a discovery order, so no code sorts explicitly.
- [Rollback] → revert the single commit range; no data format changes.
