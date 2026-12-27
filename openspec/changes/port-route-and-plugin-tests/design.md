# Design

## Context

Existing files in scope:

- `scripts/__tests__/introspect-hooks_test.ts` (3)
- `tests/plugins/context-compaction/compactor_test.ts` (1)
- `tests/plugins/context-compaction/config_test.ts` (37)
- `tests/plugins/context-compaction/extractor_test.ts` (1)
- `tests/plugins/context-compaction/handler_test.ts` (11)
- `tests/plugins/reading-progress/backend_coverage_test.ts` (42)
- `tests/plugins/reading-progress/backend_test.ts` (13)
- `tests/plugins/user-message/handler.extra_test.ts` (1)
- `tests/plugins/user-message/handler_test.ts` (1)
- `tests/themes/default_parity_test.ts` (3)
- `tests/writer/routes/_debug-hooks_test.ts` (2)
- `tests/writer/routes/auth_test.ts` (2)
- `tests/writer/routes/branch_coverage_test.ts` (41)
- `tests/writer/routes/branch_test.ts` (31)
- `tests/writer/routes/chapters_coverage_test.ts` (54)
- `tests/writer/routes/chapters_test.ts` (90)
- `tests/writer/routes/chat_continue_test.ts` (39)
- `tests/writer/routes/chat_test.ts` (114)
- `tests/writer/routes/export_test.ts` (12)
- `tests/writer/routes/images_test.ts` (34)
- `tests/writer/routes/llm-defaults_test.ts` (9)
- `tests/writer/routes/lore_coverage_test.ts` (28)
- `tests/writer/routes/lore_test.ts` (37)
- `tests/writer/routes/plugin-introspect_test.ts` (2)
- `tests/writer/routes/plugin-settings-coverage.test.ts` (27)
- `tests/writer/routes/plugin-settings-routes.test.ts` (18)
- `tests/writer/routes/plugin_actions_coverage_test.ts` (32)
- `tests/writer/routes/plugin_actions_insert_test.ts` (38)
- `tests/writer/routes/plugin_actions_replace_test.ts` (45)
- `tests/writer/routes/plugin_actions_test.ts` (27)
- `tests/writer/routes/plugins_test.ts` (38)
- `tests/writer/routes/prompt_test.ts` (16)
- `tests/writer/routes/spa_fallback_test.ts` (8)
- `tests/writer/routes/stories_test.ts` (21)
- `tests/writer/routes/story-config_test.ts` (14)
- `tests/writer/routes/templates-coverage.test.ts` (52)
- `tests/writer/routes/templates_test.ts` (20)
- `tests/writer/routes/themes_test.ts` (8)
- `tests/writer/routes/usage_test.ts` (7)
- `tests/writer/routes/ws_chat_error_test.ts` (9)
- `tests/writer/routes/ws_coverage_test.ts` (35)
- `tests/writer/routes/ws_test.ts` (49)

The harness exports `test`, `TestContext`, `makeTempDir`, `makeTempDirSync` and `runScript`.

## Goals / Non-Goals

**Goals:** no `Deno.` reference remains in the scope except SSTI payload strings; test and step counts do not drop.

**Non-Goals:** production code, new assertions, Bun in CI.

## Decisions

Apply the same rules as the library tests. `Deno.test` becomes `test`, `Deno.TestContext` becomes `TestContext`, temporary directories come from the harness, and the rest follows this table:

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

Restore an unset environment variable with `delete process.env.K`; assigning `undefined` stores the string `"undefined"`.

- `scripts/__tests__/introspect-hooks_test.ts` uses `runScript` instead of `Deno.Command`, with the same environment and assertions.
- `lore_test.ts:474,516` contain `Deno.env.toObject()` inside template payloads. Leave them.
- `scripts/__tests__/` imports the harness as `../../tests/_support/harness.ts`.
- WebSocket tests already use `serveHttp`. Keep their real-time waits.

Two fixture handlers under `tests/fixtures/plugins/` are loaded by the plugin manager and contain no Deno call, so they need no edit.

## Risks / Trade-offs

- [`ws_test.ts` "subscribe: polling pushes chapter count" is timing sensitive] → it failed once in a full sequential run and passed when the file was rerun. If it fails, rerun the file before treating it as a regression, and record both results.
