# Design

## Context

Files in scope, with the number of matching lines each:

- `plugins/context-compaction/config.ts` (4)
- `plugins/context-compaction/handler.ts` (1)
- `plugins/reading-progress/backend.ts` (14)
- `plugins/thinking/handler.ts` (2)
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

`scripts/__tests__/introspect-hooks_test.ts` also uses `Deno`, but it is a test file and belongs to `port-route-and-plugin-tests`.

The helpers `isNotFound` and `isAlreadyExists` already exist in `writer/lib/errors.ts`. `chapters.ts` (delete last chapter), `ws-chat.ts` (resend) and `prompt.ts` (preview) already use `isNotFound` for errors thrown by library calls.

## Goals / Non-Goals

**Goals:** in production code, `Deno.` remains only in `writer/app.ts` and `writer/server.ts`, and `scripts/introspect-hooks.ts` still imports `@std/dotenv/load`; tests pass on Deno.

**Non-Goals:** the HTTP server, WebSocket upgrade and static file serving; porting test files, beyond the stubs and new tests listed below; CLI arguments and output of the scripts, except the usage text of `coverage.ts`.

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

`context-compaction`, `reading-progress` and `thinking` already import `errorMessage` from `writer/lib/errors.ts`. The first two import `isNotFound` from the same module; no plugin defines its own copy.

The comment on `isNotFound` says that routes still throw Deno errors. That stops being true here, so the comment changes; the name check itself stays until `switch-core-runtime-to-bun` removes it.

### File modes

`Deno.writeTextFile(p, s, { mode })` sets the mode with `chmod`, regardless of the umask, also on a file that already exists. `fs.writeFile` passes the mode to `open`, so the umask filters it and an existing file keeps its mode, on Deno and on Bun. Each write that carries a mode is therefore followed by `await fs.chmod(p, 0o664)`, as the library writes already are:

- `branch.ts`, `copyDirRecursive`
- `chapters.ts`, story init
- `lore.ts`, passage create and update
- `prompt.ts`, `PUT /api/template`

These four write in place, without a staged file, as before. `mkdir` was umask-filtered before and stays so. `fs.copyFile` copies the mode of the source, as `Deno.copyFile` does. The new requirement in `container-file-permissions` records this behaviour.

### Route specifics

- `images.ts`: `const file = await fs.readFile(imagePath)` and pass it to `new Response(file, ...)`. Headers stay the same.
- `branch.ts`: `fs.mkdir(destDir, { recursive: false, mode: 0o775 })` with `isAlreadyExists(err)` for the 409 response.
- `ws-auth.ts`: `timingSafeEqual` from `node:crypto`. It throws on unequal lengths; `verifyWsPassphrase` already pads to equal length first, so the comparison code stays as it is. The three environment reads follow the table.
- `plugin-actions-validation.ts` and `templates-lore-enum.ts`: type annotations become `Stats` and `Dirent`.

### Scripts

`scripts/coverage.ts` and `scripts/check-vento-helpers.ts` use `process.argv.slice(2)` and `process.exit`. Usage text names `scripts/coverage.ts <command>` without a runtime prefix. `scripts/introspect-hooks.ts` keeps `import "@std/dotenv/load"`; the next change replaces it.

### Tests that patch Deno

- `tests/writer/routes/prompt_test.ts:349`: `stub(fs, "rm", ...)`
- `tests/writer/routes/stories_test.ts:155,170`: `stub(fs, "readdir", ...)`
- `tests/writer/routes/story-config_test.ts:232,248`: `stub(fs, "stat", ...)`

Each stub returns a rejected promise, as the real function does.

### New tests

- Route writes under umask `0022`, on a new file and on an existing `0600` file, give mode `0664`.
- A plugin asset that is a symlink to a file outside its directory returns 404 on the `_shared`, `.js` and CSS routes. Only the prompt-path route has such a test today.
- `scripts/coverage.ts` runs as a subprocess: `merge`, `summary`, and `gate` with exit codes 0, 1 and 2.

The asset tests also request a declared file inside the directory and expect 200, because these routes answer 404 for undeclared files too. The `coverage.ts` test uses the permission flags of the `deno.json` tasks.

### Specifications left to later changes

`websocket-connection` names `@std/crypto/timing-safe-equal`; `isolate-http-runtime-adapter` replaces that text. `container-file-permissions` and `containerization` describe runtime directories with `Deno.mkdir`; `switch-core-runtime-to-bun` replaces it. The behaviour they require does not change here.

## Risks / Trade-offs

- [Symlink containment regresses] → the prompt-path test covers `realpath` and must pass unmodified; new tests cover the plugin asset routes.
- [Listing order] `Deno.readDir` returns raw filesystem order. `fs.readdir` returns the same order on Deno 2.9.0 and Bun 1.4.4 but sorts by name on Deno 2.9.10, the version in the current base image. The order of `GET /api/stories`, `GET /api/stories/:series`, `GET /api/templates` and the reading-progress list follows it. No specification defines these orders, so no code sorts explicitly.
- [Directories in place of files] `Deno.remove(p)` also deletes an empty directory; `fs.rm(p)` rejects. `DELETE` of a lore passage, a template or a progress entry whose path is an empty directory now answers 500 and leaves the directory. The application lists only files, so this needs a lore directory whose own name ends in `.md`, emptied before it is deleted by name.
- [Prompt or lore file owned by another uid] The save answers 500 in both versions, because only the owner may `chmod`. `Deno.writeTextFile` had by then emptied the file; now it holds the new content.
- [Rollback] → revert the commits.
