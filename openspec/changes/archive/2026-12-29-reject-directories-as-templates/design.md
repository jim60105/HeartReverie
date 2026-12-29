# Design

## Context

- `PUT /api/templates` calls `atomicWriteWithBackup()` in `writer/lib/path-safety.ts`. For a directory, the function renames an existing `<name>.bak` to `<name>.bak.<timestamp>` and then fails in `fs.copyFile()` with `ENOTSUP`. The route answers 500. No temporary file is written.
- `GET /api/templates/source` answers 500, because `fs.readFile()` fails with `EISDIR`.
- `POST /api/templates/preview` and `POST /api/templates/lint` take the text from the request, `GET /api/templates` lists files only, and `GET /api/templates/variables` reads no template. All answer 200.
- The pages "Quick add" and "Import character card" take 404 as "the name is free". This stays, and "Non-Goals" says why.

## Goals / Non-Goals

**Goals:** precise answers for a directory, and no change on disk after a refused save.

**Non-Goals:**

- The check of the pages "Quick add" and "Import character card" before they save. A directory with such a name only arises when somebody stores a passage under a nested path like `x.md/y.md`. The save then fails with 409, and the page shows the text of the server, "A directory with this name exists". The user picks another name and saves again. A second kind of answer for the check would add code for a case that already ends with a clear message.
- The template editor page. It shows the detail text of an error already.
- `isDirectoryError()` for the write path. It does not know `ENOTSUP`, and the backup would already be renamed.

## Decisions

**Check before the backup.** `atomicWriteWithBackup()` already calls `lstat()` on the target to refuse symbolic links. The new check uses the same result.

**409 for writing, 404 for reading.** The lore routes answer the same way after `fix-foreign-file-and-directory-errors`.

**`dirname()` for creating the parent.** The route created the parent with `parentDir()`, which takes `\` as a separator. For a directory `a\folder.md`, a refused save therefore left a new directory `a`. The route now uses `dirname()` from `node:path`, as `atomicWriteWithBackup()` does.

### Code

The committed code differs from the patch in these points: the `dirname()` call above with its own test step, the 409 answer after the common log line of refused writes, and more assertions on the bodies and on the content of the backup.

Apply the patch in two steps with these commands, where `$D` is this file and `$T` an empty directory outside the repository. It is made on top of `fix-foreign-file-and-directory-errors`. If a hunk does not apply because that change was adapted, insert its lines at the same place by hand.

```bash
sed -n '/^```diff$/,/^```$/p' "$D" | sed '/^```/d' > "$T/templates.patch"
git apply --include='tests/*' "$T/templates.patch"
git apply --include='writer/*' "$T/templates.patch"
```

```diff
diff --git a/tests/writer/routes/templates_test.ts b/tests/writer/routes/templates_test.ts
index 9f9bfbd..40a3778 100644
--- a/tests/writer/routes/templates_test.ts
+++ b/tests/writer/routes/templates_test.ts
@@ -270,6 +270,29 @@ test({
         assertEquals(res.status, 400);
       });
 
+      await t.step("a directory is no template", async () => {
+        const dir = join(tmpDir, "_lore", "folder.md");
+        await fs.mkdir(dir, { recursive: true });
+        await fs.writeFile(`${dir}.bak`, "earlier version");
+        const before = (await fs.readdir(join(tmpDir, "_lore"))).sort();
+        const templatePath = "lore:global:folder.md";
+
+        const read = await makeRequest(
+          app,
+          "GET",
+          `/api/templates/source?templatePath=${templatePath}`,
+        );
+        assertEquals(read.status, 404);
+        const saved = await makeRequest(app, "PUT", "/api/templates", {
+          templatePath,
+          source: "x",
+        });
+        assertEquals(saved.status, 409);
+
+        assertEquals((await fs.readdir(join(tmpDir, "_lore"))).sort(), before);
+        assertEquals(await fs.readdir(dir), []);
+      });
+
       await t.step("GET /api/templates/variables honors kind=lore", async () => {
         const res = await makeRequest(app, "GET", "/api/templates/variables?kind=lore");
         assertEquals(res.status, 200);
diff --git a/writer/lib/path-safety.ts b/writer/lib/path-safety.ts
index 5e06201..949c2dc 100644
--- a/writer/lib/path-safety.ts
+++ b/writer/lib/path-safety.ts
@@ -35,7 +35,7 @@ export function isPathContained(base: string, resolved: string): boolean {
  * Steps:
  *   1. `base = await fs.realpath(allowedBase)` (must exist).
  *   2. `parent = await fs.realpath(dirname(target))` — assert containment.
- *   3. If `target` exists, `lstat()` and refuse symlinks.
+ *   3. If `target` exists, `lstat()` and refuse symlinks and directories.
  *   4. Copy existing target to `<target>.bak`, rotating to
  *      `<target>.bak.<timestamp>` when `.bak` already exists.
  *   5. Write to `<parent>/.<basename>.tmp.<uuid>`.
@@ -51,12 +51,12 @@ export interface AtomicWriteResult {
   readonly backupPath: string | null;
 }
 
+type PathSafetyCode =
+  "symlink-rejected" | "directory-target" | "containment-violation" | "parent-missing";
+
 export class PathSafetyError extends Error {
-  readonly code: "symlink-rejected" | "containment-violation" | "parent-missing";
-  constructor(
-    code: "symlink-rejected" | "containment-violation" | "parent-missing",
-    message: string,
-  ) {
+  readonly code: PathSafetyCode;
+  constructor(code: PathSafetyCode, message: string) {
     super(message);
     this.code = code;
     this.name = "PathSafetyError";
@@ -107,6 +107,10 @@ export async function atomicWriteWithBackup(
         `refusing to write through symlink: ${finalPath}`,
       );
     }
+    // Checked before the rotation below, which would move an existing `.bak`.
+    if (targetStat.isDirectory()) {
+      throw new PathSafetyError("directory-target", `target is a directory: ${finalPath}`);
+    }
   } catch (err: unknown) {
     if (!isNotFound(err)) {
       if (err instanceof PathSafetyError) throw err;
diff --git a/writer/routes/templates-read.ts b/writer/routes/templates-read.ts
index 2acff50..910d728 100644
--- a/writer/routes/templates-read.ts
+++ b/writer/routes/templates-read.ts
@@ -16,7 +16,7 @@
 import fs from "node:fs/promises";
 import type { Hono } from "@hono/hono";
 import type { AppDeps } from "../types.ts";
-import { errorMessage, isNotFound, problemJson } from "../lib/errors.ts";
+import { errorMessage, isDirectoryError, isNotFound, problemJson } from "../lib/errors.ts";
 import { createLogger } from "../lib/logger.ts";
 import { buildVariableCatalog, type TemplateKind } from "../lib/template-lint.ts";
 import { parseTemplatePath, resolveTemplatePath } from "./templates-path.ts";
@@ -184,6 +184,9 @@ export function registerTemplateReadRoutes(app: Hono, deps: AppDeps): void {
         }
         return c.json({ templatePath, source: "" });
       }
+      if (isDirectoryError(err)) {
+        return c.json(problemJson("Not Found", 404, "The path is a directory"), 404);
+      }
       log.error("GET /api/templates/source failed", {
         templatePath,
         error: errorMessage(err),
diff --git a/writer/routes/templates-write.ts b/writer/routes/templates-write.ts
index 5f0706f..8afd013 100644
--- a/writer/routes/templates-write.ts
+++ b/writer/routes/templates-write.ts
@@ -140,6 +140,9 @@ export function registerTemplateWriteRoutes(app: Hono, deps: AppDeps): void {
           });
           return c.json(problemJson("Bad Request", 400, err.message), 400);
         }
+        if (err.code === "directory-target") {
+          return c.json(problemJson("Conflict", 409, "A directory with this name exists"), 409);
+        }
         log.warn("Template write rejected — path safety", { templatePath, error: err.message });
         return c.json(problemJson("Bad Request", 400, err.message), 400);
       }
```

### Container check

`$T` is an empty directory outside the repository, `$IMG` the image to check.

```bash
mkdir -p "$T/pg/_lore/folder.md"; echo earlier > "$T/pg/_lore/folder.md.bak"
podman run -d --name f1-tpl --userns=keep-id:uid=1000,gid=1000 -p 127.0.0.1:18952:8080 -e PASSPHRASE=p -v "$T/pg:/app/playground:z" "$IMG" >/dev/null; sleep 3
B=http://127.0.0.1:18952/api/templates; H='X-Passphrase: p'
curl -s -w ' %{http_code}\n' -H "$H" "$B/source?templatePath=lore:global:folder.md"
curl -s -w ' %{http_code}\n' -X PUT -H "$H" -H 'Content-Type: application/json' -d '{"templatePath":"lore:global:folder.md","source":"x"}' "$B"
ls -A "$T/pg/_lore"
podman rm -f f1-tpl >/dev/null
```

Expected: the status codes `404` and `409`, then exactly `folder.md` and `folder.md.bak`. Before the change the codes are `500` and `500`, and the backup is called `folder.md.bak.<timestamp>`.

## Risks / Trade-offs

- [Another caller of `atomicWriteWithBackup()` meets the new error code] → the template route is the only caller.
