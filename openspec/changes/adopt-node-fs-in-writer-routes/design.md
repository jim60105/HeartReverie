# Design

## Context

Files in scope, with the number of matching lines each:

- `plugins/context-compaction/config.ts` (4)
- `plugins/context-compaction/handler.ts` (1)
- `plugins/reading-progress/backend.ts` (14)
- `plugins/thinking/handler.ts` (2)
- `scripts/__tests__/introspect-hooks_test.ts` (3)
- `scripts/check-vento-helpers.ts` (1)
- `scripts/coverage.ts` (14)
- `scripts/introspect-hooks.ts` (2)
- `writer/routes/branch.ts` (22)
- `writer/routes/chapters.ts` (24)
- `writer/routes/export.ts` (4)
- `writer/routes/images.ts` (4)
- `writer/routes/lore.ts` (11)
- `writer/routes/plugin-actions-execute.ts` (3)
- `writer/routes/plugin-actions-preflight.ts` (2)
- `writer/routes/plugin-actions-validation.ts` (8)
- `writer/routes/plugin-settings.ts` (1)
- `writer/routes/plugins.ts` (13)
- `writer/routes/prompt.ts` (6)
- `writer/routes/stories.ts` (3)
- `writer/routes/story-config.ts` (4)
- `writer/routes/templates-lore-enum.ts` (9)
- `writer/routes/templates-path.ts` (2)
- `writer/routes/templates-read.ts` (5)
- `writer/routes/templates-write.ts` (2)
- `writer/routes/ws-auth.ts` (4)
- `writer/routes/ws-chat.ts` (2)
- `writer/routes/ws-subscribe.ts` (2)

The helpers `isNotFound` and `isAlreadyExists` already exist in `writer/lib/errors.ts`.

## Goals / Non-Goals

**Goals:** `Deno.` remains only in `writer/app.ts`, `writer/server.ts` and the `@std/dotenv` import path of `scripts/introspect-hooks.ts`; tests pass on Deno.

**Non-Goals:** the HTTP server, WebSocket upgrade and static file serving; test files beyond the stubs listed below; CLI arguments and output of the scripts.

## Decisions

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

Built-in plugins under `plugins/` import nothing from `writer/`. `plugins/reading-progress/backend.ts` therefore checks `(err as { code?: string }).code === "ENOENT"` in a local function named `isNotFound`.

### Route specifics

- `images.ts`: `const file = await fs.readFile(imagePath)` and pass it to `new Response(file, ...)`. Headers stay the same.
- `branch.ts`: `fs.mkdir(destDir, { recursive: false, mode: 0o775 })` with `isAlreadyExists(err)` for the 409 response.
- `ws-auth.ts`: `timingSafeEqual` from `node:crypto`. It throws on unequal lengths; `verifyWsPassphrase` already pads to equal length first, so only the import changes.
- `plugin-actions-validation.ts` and `templates-lore-enum.ts`: type annotations become `Stats` and `Dirent`.

### Scripts

`scripts/coverage.ts` and `scripts/check-vento-helpers.ts` use `process.argv.slice(2)` and `process.exit`. Usage text names `scripts/coverage.ts <command>` without a runtime prefix. `scripts/introspect-hooks.ts` keeps `import "@std/dotenv/load"`; the next change replaces it.

### Tests that patch Deno

- `tests/writer/routes/prompt_test.ts:349`: `stub(fs, "rm", ...)`
- `tests/writer/routes/stories_test.ts:155,170`: `stub(fs, "readdir", ...)`, returning a rejected promise or an array of `Dirent`-shaped objects

## Risks / Trade-offs

- [Symlink containment regresses] → the existing plugin asset, CSS and prompt-path tests cover `realpath`; they must pass unmodified.
- [Rollback] → revert the commits.
