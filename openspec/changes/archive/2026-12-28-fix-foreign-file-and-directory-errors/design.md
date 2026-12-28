# Design

## Context

Files are written with `{ mode: 0o664 }` and then get an unconditional `fs.chmod(path, 0o664)`, because the umask narrows the first mode. `chmod` is reserved for the owner, even if the mode is already right. In a container with UID 1234 and group 0 and files of UID 1000, `PUT /api/lore/...` and `PUT /api/template` answered 500 with `EPERM` in the log for modes 0664 and 0666, and the new content was on disk.

All ten `fs.chmod` calls in `writer/`:

| Place | Target | Can the file belong to someone else? |
| --- | --- | --- |
| `routes/lore.ts` | passage, in place | yes, answers 500 today |
| `routes/prompt.ts` | prompt template, in place | yes, answers 500 today |
| `routes/chapters.ts` | new `001.md` | no, unless it appears between check and write |
| `routes/branch.ts` | copied lore file in a new story | no |
| `lib/path-safety.ts`, `lib/story-chapter-io.ts`, `lib/usage.ts` (three) | temporary file before `rename` | no |
| `lib/story-config.ts` | `_config.json` after `rename` | no; the error is swallowed without a log |

`plugins/` contains no `chmod`.

`fs.rm` on a directory rejects with `ERR_FS_EISDIR` in Bun, `readFile` and `writeFile` with `EISDIR`, for empty and non-empty directories alike. `PUT /api/lore/global/x.md/y.md` creates the directory `x.md`, so clients can reach this state.

## Goals / Non-Goals

**Goals:** one behaviour for every place that sets the shared mode; client errors for lore paths that name a directory.

**Non-Goals:**

- Staging the lore and prompt writes and renaming over the target. That would give the file to the server's UID, but it breaks a prompt file that is mounted as a single file and replaces symbolic links.
- `mkdir` modes, and `chat-chapter-io.ts`, which opens files with a mode and never calls `chmod`.
- Other `DELETE` routes. `DELETE /api/template` acts on a configured path, the chapter routes choose the file themselves, and the reading-progress route deletes `<series>/<story>.json`, which no API call can create as a directory. A directory there is a broken installation, and 500 is right.
- A lore path below a file, such as `a.md/b.md` when `a.md` is a passage.

## Decisions

### Helper `writer/lib/shared-file-mode.ts`

After the full license header that `writer/lib/errors.ts` has:

```ts
import fs from "node:fs/promises";
import { errorMessage } from "./errors.ts";
import { createLogger } from "./logger.ts";

const log = createLogger("file");

/** Mode of the story data files: the container's shared group may write them. */
const SHARED_FILE_MODE = 0o664;

/**
 * Give a file that was just written the mode `0o664`, which the umask may have
 * narrowed when the file was created.
 *
 * Only the owner of a file may change its mode, but the shared group lets
 * another UID write it. The content is saved by then, so a failure is logged
 * and never thrown.
 */
export async function ensureSharedFileMode(path: string): Promise<void> {
  try {
    const { mode } = await fs.stat(path);
    if ((mode & 0o777) === SHARED_FILE_MODE) return;
    await fs.chmod(path, SHARED_FILE_MODE);
  } catch (err: unknown) {
    log.warn("Could not make the file group-writable", {
      op: "chmod",
      path,
      error: errorMessage(err),
    });
  }
}
```

It tolerates every error, not only `EPERM`: file systems without modes report other codes, and the content is written in any case. A failing write itself still throws, because the helper runs after it.

### Callers

Replace each of the ten calls, including the comment `// the umask filters the mode above`, with `await ensureSharedFileMode(<same path>);` and import the helper (`./shared-file-mode.ts` in `lib/`, `../lib/shared-file-mode.ts` in `routes/`). Keep `{ mode: 0o664 }` in the writes. In `lib/story-config.ts` the call also replaces the surrounding `try`/`catch` and the comment above it.

### Directories in the lore routes

`writer/lib/errors.ts`, after `isAlreadyExists`:

```ts
/** Whether a filesystem call failed because the path is a directory. */
export function isDirectoryError(err: unknown): boolean {
  const code = errorCode(err);
  return code === "EISDIR" || code === "ERR_FS_EISDIR"; // the second one is from `fs.rm`
}
```

`writer/routes/lore.ts`: in `handleReadPassage` and `handleDeletePassage`, the condition for 404 becomes `isNotFound(err) || isDirectoryError(err)`. In `handleWritePassage`, the outer `catch` starts with:

```ts
      if (isDirectoryError(err)) {
        return c.json(problemJson("Conflict", 409, "A directory with this name exists"), 409);
      }
```

### Tests

New file `tests/writer/lib/shared-file-mode_test.ts`, after the license header:

```ts
import fs from "node:fs/promises";
import { join } from "node:path";
import { assertEquals } from "@std/assert";
import { assertSpyCalls, stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { ensureSharedFileMode } from "../../../writer/lib/shared-file-mode.ts";

test("ensureSharedFileMode", async (t) => {
  const dir = await makeTempDir();
  const path = join(dir, "file.md");
  const mode = async () => (await fs.stat(path)).mode & 0o777;
  const denied = () =>
    stub(fs, "chmod", () =>
      Promise.reject(Object.assign(new Error("not the owner"), { code: "EPERM" })),
    );
  try {
    await fs.writeFile(path, "text");

    await t.step("sets 0664 on a file with another mode", async () => {
      await fs.chmod(path, 0o600);
      await ensureSharedFileMode(path);
      assertEquals(await mode(), 0o664);
    });

    await t.step("leaves a file that already has 0664 alone", async () => {
      const chmod = denied();
      try {
        await ensureSharedFileMode(path);
        assertSpyCalls(chmod, 0);
      } finally {
        chmod.restore();
      }
    });

    await t.step("does not throw when the mode cannot be changed", async () => {
      await fs.chmod(path, 0o666);
      const chmod = denied();
      try {
        await ensureSharedFileMode(path);
        assertSpyCalls(chmod, 1);
      } finally {
        chmod.restore();
      }
      assertEquals(await mode(), 0o666);
    });

    await t.step("does not throw when the file is gone", async () => {
      await ensureSharedFileMode(join(dir, "missing.md"));
    });
  } finally {
    await fs.rm(dir, { recursive: true });
  }
});
```

`tests/writer/routes/lore_test.ts`: import `stub` from `@std/testing/mock` and add before the step "GET with invalid series param → 400":

```ts
      await t.step("a directory is not a passage", async () => {
        const url = "/api/lore/global/folder.md";
        await makeRequest(app, "PUT", `${url}/inner.md`, passageBody());
        for (const content of ["full", "empty"]) {
          assertEquals((await makeRequest(app, "GET", url)).status, 404, `GET ${content}`);
          assertEquals((await makeRequest(app, "DELETE", url)).status, 404, `DELETE ${content}`);
          assertEquals((await makeRequest(app, "PUT", url, passageBody())).status, 409);
          await makeRequest(app, "DELETE", `${url}/inner.md`);
        }
        assertEquals((await fs.stat(join(tmpDir, "_lore", "folder.md"))).isDirectory(), true);
      });

      await t.step("PUT succeeds on a file whose mode cannot be changed", async () => {
        const path = join(tmpDir, "_lore", "foreign.md");
        await fs.writeFile(path, "old");
        await fs.chmod(path, 0o666);
        const chmod = stub(fs, "chmod", () => Promise.reject(new Error("EPERM")));
        try {
          const res = await makeRequest(app, "PUT", "/api/lore/global/foreign.md", passageBody());
          assertEquals(res.status, 200);
        } finally {
          chmod.restore();
        }
        assertEquals((await fs.readFile(path, "utf8")).endsWith("Test content"), true);
        await fs.rm(path);
      });
```

`tests/writer/routes/lore_coverage_test.ts`: three steps use a directory to reach the 500 branches ("GET passage when path is a directory → 500", "PUT passage when target path is a directory → 500", "DELETE passage when path is a non-empty directory → 500"). Replace them, and import `stub`:

```ts
      const diskError = () => Promise.reject(new Error("disk error"));
      for (const [method, breakDisk, detail] of [
        ["GET", () => stub(fs, "readFile", diskError), "Failed to read passage"],
        ["PUT", () => stub(fs, "writeFile", diskError), "Failed to write passage"],
        ["DELETE", () => stub(fs, "rm", diskError), "Failed to delete passage"],
      ] as const) {
        await t.step(`${method} passage when the disk fails → 500`, async () => {
          const failing = breakDisk();
          try {
            const res = await makeRequest(
              app,
              method,
              "/api/lore/global/broken.md",
              method === "PUT" ? { frontmatter: {}, content: "x" } : undefined,
            );
            assertEquals(res.status, 500);
            assertEquals(res.body.detail, detail);
          } finally {
            failing.restore();
          }
        });
      }
```

The existing tests for `0664` under umask `0022` and "writeStoryLlmConfig ignores chmod failures after rename" stay unchanged and must pass.

### Container check

Save as a script outside the repository and run it with an image tag. It uses only its own container, volume and port.

```bash
set -u
IMG=$1; NAME=f1-uid; VOL=f1-uid-data; PORT=18932
podman volume create $VOL >/dev/null
podman run --rm --user 0:0 -v $VOL:/d --entrypoint sh $IMG -c 'umask 0002; mkdir -p /d/_lore /d/_prompts; for m in 664 666 644; do echo old > /d/_lore/m$m.md; chmod $m /d/_lore/m$m.md; done; echo old > /d/_prompts/system.md; chmod 666 /d/_prompts/system.md; chown -R 1000:0 /d; chmod 775 /d /d/_lore /d/_prompts'
podman run -d --name $NAME --user 1234:0 -p 127.0.0.1:$PORT:8080 -e PASSPHRASE=p -v $VOL:/app/playground $IMG >/dev/null
sleep 3
H='X-Passphrase: p'; J='Content-Type: application/json'; B=http://127.0.0.1:$PORT/api
for m in 664 666 644; do curl -s -o /dev/null -w "PUT lore mode $m: %{http_code}\n" -X PUT -H "$H" -H "$J" -d '{"frontmatter":{},"content":"new"}' $B/lore/global/m$m.md; done
curl -s -o /dev/null -w "PUT template: %{http_code}\n" -X PUT -H "$H" -H "$J" -d '{"content":"new"}' $B/template
curl -s -o /dev/null -w "POST init: %{http_code}\n" -X POST -H "$H" $B/stories/s/n/init
curl -s -o /dev/null -w "PUT nested: %{http_code}\n" -X PUT -H "$H" -H "$J" -d '{"frontmatter":{},"content":"new"}' $B/lore/global/dir.md/a.md
curl -s -o /dev/null -w "DELETE nested: %{http_code}\n" -X DELETE -H "$H" $B/lore/global/dir.md/a.md
curl -s -o /dev/null -w "DELETE directory: %{http_code}\n" -X DELETE -H "$H" $B/lore/global/dir.md
podman exec $NAME sh -c 'cd /app/playground; stat -c "%a %u:%g %n" _lore/* _prompts/* s s/n s/n/*; tail -n1 _lore/m666.md _lore/m644.md _prompts/system.md'
podman logs $NAME 2>&1 | grep -E "WARN|ERROR"
podman rm -f $NAME >/dev/null; podman volume rm $VOL >/dev/null
```

Expected with the changed image: `200`, `200`, `500`, `200`, `201`, `201`, `204`, `404`. `m664.md`, `m666.md` and `system.md` keep owner and mode, `001.md` has `664 1234:0` and `s/n` has `775 1234:0`, `m666.md` and `system.md` end with `new` and `m644.md`, which the server may not write, with `old`, and the log has exactly two warnings `Could not make the file group-writable`, for `m666.md` and `system.md`. The one `ERROR` concerns `m644.md`; other warnings concern `LLM_API_KEY` and the failed requests. With the unchanged image, the first four and the last request answer `500`.

## Risks / Trade-offs

- [A foreign file with a narrow mode stays narrow] → only its owner can change that; the warning names the file.
- [One more `stat` per write] → it replaces the `chmod` in the usual case.
