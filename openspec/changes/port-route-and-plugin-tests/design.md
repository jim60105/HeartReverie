# Design

## Context

Existing files in scope, with the number of `Deno.` references when the change was proposed. Later changes added files and calls, so the scope is every file outside `tests/_support/` and `tests/writer/lib/` that matches `git grep -lE '\bDeno\.|@std/path' -- tests scripts/__tests__`: 45 files.

- `scripts/__tests__/coverage_test.ts`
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
- `tests/writer/runtime/http_test.ts`
- `tests/writer/runtime/load_env_test.ts`

The harness exports `test`, `TestContext`, `makeTempDir`, `makeTempDirSync` and `runScript`.

## Goals / Non-Goals

**Goals:** no `Deno.` reference remains in the scope except SSTI payload strings; test and step counts do not drop.

**Non-Goals:** production code, Bun in CI.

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

`Deno.symlink` becomes `fs.symlink` and `Deno.umask` becomes `process.umask`. `Deno.env.set(k, v)` with a variable name becomes `process.env[k] = v`. `Deno.makeTempFile` becomes `makeTempDir` plus `fs.writeFile`, and the directory is removed afterwards.

An `isFile` or `isDirectory` that stays a property still compiles and is always truthy. Search for these names without parentheses after the conversion.

Some tests stub functions of the `node:fs/promises` default export, which converted code now uses too. The steps that stub `fs.rm` to delete a chapter early call the saved original function.

Restore an unset environment variable with `delete process.env.K`; assigning `undefined` stores the string `"undefined"`.

- `runScript` gets two options. `args` holds the script's arguments. `denoFlags` replaces `-A` on Deno and is ignored on Bun, so `introspect-hooks_test.ts` and `coverage_test.ts` still run their scripts with the permissions of the `deno.json` tasks. The flags must include an `--allow-*` flag, because Deno's `node:child_process` adds `-A` when there is none. A new harness test checks the restriction and goes away with the option.
- `load_env_test.ts` uses `runScript` instead of `execFile`. On Bun the helper passes `--no-env-file`; otherwise Bun would load the test's `.env` file itself.
- `lore_test.ts` contains `Deno.env.toObject()` inside two template payloads. Leave them.
- `scripts/__tests__/` imports the harness as `../../tests/_support/harness.ts`.
- WebSocket tests already use `serveHttp`. Keep their real-time waits.

Two fixture handlers under `tests/fixtures/plugins/` are loaded by the plugin manager and contain no Deno call, so they need no edit.

### Lost WebSocket messages

The step "subscribe: polling pushes chapter count and content/stateDiff updates" in `ws_test.ts` failed in 16 of 54 runs of that file on the base commit with "Timeout waiting for message". The cause was the test's client. `readMessage` attached its listener only while it waited. The server sends `chapters:updated` and `chapters:content` back to back. A probe showed them 2 ms apart in passing runs and 0.05 ms apart in a failing run, where the second one arrived before the next listener was attached. The server never repeats unchanged content, so the test then waited in vain.

`tests/_support/ws-client.ts` replaces the clients of `ws_test.ts`, `ws_coverage_test.ts` and `ws_chat_error_test.ts`. It records every message and the close event from the moment the socket is created; `ws_coverage_test.ts` already did this for messages. The close event had the same race, because the server closes right after `auth:error`. Time limits are unchanged. Steps that expect no message at all now also fail on one that arrived before they started to wait.

The same step also rewrote the chapter in place, so a poll could have read and pushed the truncated file. This was never observed. The step now writes a temporary file and renames it.

## Risks / Trade-offs

- [A converted file runs on Deno but not on Bun] → a scratch copy with a minimal Bun version of `writer/runtime/http-deno.ts` passed all 127 tests in scope under Bun 1.4.4.
- [`deno task test:backend:coverage` excludes every path that contains `tests/`, including a worktree directory whose name ends in `-tests`; it then stops with "No covered files included in the report"] → run the gate in a clone whose path does not contain `tests/`.
