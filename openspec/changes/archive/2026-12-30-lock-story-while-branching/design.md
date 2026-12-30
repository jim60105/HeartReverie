# Design

## Context

- `writer/routes/chapters.ts` acquires the lock with `tryMarkGenerationActive()` after it has read the request body, answers `problemJson("Conflict", 409, "Generation in progress for this story")` when that fails, and releases it with `clearGenerationActive()` in a `finally`.
- Chat, resend, continue and plugin actions acquire the same lock before they read the story.
- `ChapterContent.vue` shows the `detail` of a failed branch request.

## Goals / Non-Goals

**Goals:** a new story contains the chapters as they were at one moment outside of a generation.

**Non-Goals:**

- A lock for the new story. Its directory does not exist before, and the reader opens it only after the answer.
- A lock for lore, settings and images of the source story. No route takes the lock for them.
- Waiting until the generation ends. The other routes answer 409 at once.

## Decisions

**Take the lock after the request is checked and before the chapters are listed.** A slow client cannot hold the lock while it sends the body, and no chapter can change between the list and the copy. To keep everything that needs the lock together, the check of `newName` moves in front of the check of `fromChapter` against the existing chapters. A request with both errors now reports the name first.

**No early check before the body is read.** The route for edits has one only as a shortcut. The lock alone decides.

The largest part of the patch only indents the copy by one more level. `git diff -w` shows the edit.

## Risks / Trade-offs

- [A long copy refuses a generation of the same story for that time] → The copy of a story takes much less than a second, and the message says that another generation is in progress. An own message would need a second kind of lock.
- [Edits, rewinds, deletions of the last chapter and a second branch of the same story are refused during the copy too, although nothing is generated] → They use the same lock. The changelog names it.

The tests in the repository go further than the patch below. The test of the lock also records the reads of the chapter list and of the chapters, because `copyChapterFile()` does not use `fs.copyFile`. `branch_coverage_test.ts` checks that the lock is free after a chapter number out of range, a destination that cannot be created and a failed copy.

### Patch: tests

````diff
diff --git a/tests/writer/routes/branch_test.ts b/tests/writer/routes/branch_test.ts
index 7ed0b8a..16963c0 100644
--- a/tests/writer/routes/branch_test.ts
+++ b/tests/writer/routes/branch_test.ts
@@ -17,10 +17,16 @@ import fs from "node:fs/promises";
 import { join } from "node:path";
 import process from "node:process";
 import { assertEquals } from "@std/assert";
+import { stub } from "@std/testing/mock";
 import { makeTempDir, test } from "../../_support/harness.ts";
 import { createApp } from "../../../writer/app.ts";
 import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
 import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import {
+  clearGenerationActive,
+  isGenerationActive,
+  tryMarkGenerationActive,
+} from "../../../writer/lib/generation-registry.ts";
 import type { Hono } from "@hono/hono";
 import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
 import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
@@ -282,6 +288,48 @@ test({
         assertEquals(res.status, 201);
         assertEquals(res.body.copiedChapters, [1]);
       });
+
+      await t.step("a generation in the source story refuses the branch", async () => {
+        const branch = () =>
+          makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
+            fromChapter: 1,
+            newName: "fork-locked",
+          });
+        assertEquals(tryMarkGenerationActive("series1", "story1"), true);
+        try {
+          const res = await branch();
+          assertEquals(res.status, 409);
+          assertEquals(res.body.detail, "Generation in progress for this story");
+          assertEquals((await fs.readdir(join(tmpDir, "series1"))).includes("fork-locked"), false);
+        } finally {
+          clearGenerationActive("series1", "story1");
+        }
+        assertEquals((await branch()).status, 201);
+      });
+
+      await t.step("the copy holds the generation lock of the source story", async () => {
+        const locked: boolean[] = [];
+        const copyFile = fs.copyFile;
+        const copyStub = stub(fs, "copyFile", (...args) => {
+          locked.push(isGenerationActive("series1", "story1"));
+          return copyFile(...args);
+        });
+        try {
+          const branch = (newName: string) =>
+            makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
+              fromChapter: 1,
+              newName,
+            });
+          assertEquals((await branch("fork-lock")).status, 201);
+          assertEquals(locked.length > 0 && locked.every(Boolean), true);
+          assertEquals(isGenerationActive("series1", "story1"), false);
+          // The destination exists now: an error releases the lock too.
+          assertEquals((await branch("fork-lock")).status, 409);
+          assertEquals(isGenerationActive("series1", "story1"), false);
+        } finally {
+          copyStub.restore();
+        }
+      });
     } finally {
       await fs.rm(tmpDir, { recursive: true });
     }
````

### Patch: code

````diff
diff --git a/writer/routes/branch.ts b/writer/routes/branch.ts
index 76786e7..4e68194 100644
--- a/writer/routes/branch.ts
+++ b/writer/routes/branch.ts
@@ -17,6 +17,7 @@ import fs from "node:fs/promises";
 import { join } from "node:path";
 import { isValidParam, validateParams } from "../lib/middleware.ts";
 import { errorMessage, isAlreadyExists, isNotFound, problemJson } from "../lib/errors.ts";
+import { clearGenerationActive, tryMarkGenerationActive } from "../lib/generation-registry.ts";
 import { createLogger } from "../lib/logger.ts";
 import { ensureSharedFileMode } from "../lib/shared-file-mode.ts";
 import { copyChapterFile, listChapterFiles } from "../lib/story.ts";
@@ -114,20 +115,6 @@ export function registerBranchRoutes(app: Hono, deps: Pick<AppDeps, "safePath">)
     }
     const fromChapter = fromChapterRaw;
 
-    const chapterFiles = await listChapterFiles(srcDir);
-    const maxChapter =
-      chapterFiles.length > 0 ? Math.max(...chapterFiles.map((f) => parseInt(f, 10))) : 0;
-    if (fromChapter > maxChapter) {
-      return c.json(
-        problemJson(
-          "Bad Request",
-          400,
-          `Field 'fromChapter' exceeds highest existing chapter (${maxChapter})`,
-        ),
-        400,
-      );
-    }
-
     let newName: string;
     if (newNameRaw === undefined) {
       newName = `${name}-branch-${Date.now()}`;
@@ -144,157 +131,180 @@ export function registerBranchRoutes(app: Hono, deps: Pick<AppDeps, "safePath">)
       return c.json(problemJson("Bad Request", 400, "Invalid destination path"), 400);
     }
 
-    try {
-      await fs.mkdir(destDir, { recursive: false, mode: 0o775 });
-    } catch (err: unknown) {
-      if (isAlreadyExists(err)) {
-        return c.json(problemJson("Conflict", 409, "Destination story already exists"), 409);
-      }
-      const errMsg = errorMessage(err);
-      log.warn("Failed to create branch destination", {
-        op: "mkdir",
-        path: destDir,
-        error: errMsg,
-      });
-      return c.json(
-        problemJson("Internal Server Error", 500, "Failed to create destination story"),
-        500,
-      );
+    // The copy reads many files, so it holds the lock of the source story like the routes that
+    // change its chapters. A generation that starts during the copy is refused.
+    if (!tryMarkGenerationActive(series, name)) {
+      return c.json(problemJson("Conflict", 409, "Generation in progress for this story"), 409);
     }
-
-    const copiedChapters: number[] = [];
     try {
-      // Copy chapters 001.md..fromChapter (only those that exist).
-      const existingNums = new Set(chapterFiles.map((f) => parseInt(f, 10)));
-      for (let n = 1; n <= fromChapter; n++) {
-        if (!existingNums.has(n)) continue;
-        const padded = String(n).padStart(3, "0");
-        const fileName = `${padded}.md`;
-        await copyChapterFile(srcDir, destDir, fileName);
-        copiedChapters.push(n);
+      const chapterFiles = await listChapterFiles(srcDir);
+      const maxChapter =
+        chapterFiles.length > 0 ? Math.max(...chapterFiles.map((f) => parseInt(f, 10))) : 0;
+      if (fromChapter > maxChapter) {
+        return c.json(
+          problemJson(
+            "Bad Request",
+            400,
+            `Field 'fromChapter' exceeds highest existing chapter (${maxChapter})`,
+          ),
+          400,
+        );
       }
 
-      // Copy state/diff files for chapters ≤ fromChapter (best-effort; may not exist).
-      for (let n = 1; n <= fromChapter; n++) {
-        const pad = String(n).padStart(3, "0");
-        for (const suffix of ["-state.yaml", "-state-diff.yaml"]) {
-          const fileName = `${pad}${suffix}`;
-          try {
-            await fs.copyFile(join(srcDir, fileName), join(destDir, fileName));
-          } catch {
-            // State/diff files may not exist for all chapters — that's fine
-          }
+      try {
+        await fs.mkdir(destDir, { recursive: false, mode: 0o775 });
+      } catch (err: unknown) {
+        if (isAlreadyExists(err)) {
+          return c.json(problemJson("Conflict", 409, "Destination story already exists"), 409);
         }
+        const errMsg = errorMessage(err);
+        log.warn("Failed to create branch destination", {
+          op: "mkdir",
+          path: destDir,
+          error: errMsg,
+        });
+        return c.json(
+          problemJson("Internal Server Error", 500, "Failed to create destination story"),
+          500,
+        );
       }
-      // Intentionally do NOT copy current-status.yaml (D9)
 
-      // Copy story-scoped _lore/ when present.
-      const loreSrc = join(srcDir, "_lore");
+      const copiedChapters: number[] = [];
       try {
-        const loreStat = await fs.stat(loreSrc);
-        if (loreStat.isDirectory()) {
-          await copyDirRecursive(loreSrc, join(destDir, "_lore"));
+        // Copy chapters 001.md..fromChapter (only those that exist).
+        const existingNums = new Set(chapterFiles.map((f) => parseInt(f, 10)));
+        for (let n = 1; n <= fromChapter; n++) {
+          if (!existingNums.has(n)) continue;
+          const padded = String(n).padStart(3, "0");
+          const fileName = `${padded}.md`;
+          await copyChapterFile(srcDir, destDir, fileName);
+          copiedChapters.push(n);
         }
-      } catch (err: unknown) {
-        if (!isNotFound(err)) throw err;
-      }
 
-      // Copy usage records filtered to `chapter <= fromChapter`.
-      await copyUsage(srcDir, destDir, fromChapter);
-
-      // Copy story config (best-effort)
-      try {
-        await fs.copyFile(join(srcDir, "_config.json"), join(destDir, "_config.json"));
-      } catch (err: unknown) {
-        if (!isNotFound(err)) {
-          log.warn(`[branch] Failed to copy _config.json: ${errorMessage(err)}`);
+        // Copy state/diff files for chapters ≤ fromChapter (best-effort; may not exist).
+        for (let n = 1; n <= fromChapter; n++) {
+          const pad = String(n).padStart(3, "0");
+          for (const suffix of ["-state.yaml", "-state-diff.yaml"]) {
+            const fileName = `${pad}${suffix}`;
+            try {
+              await fs.copyFile(join(srcDir, fileName), join(destDir, fileName));
+            } catch {
+              // State/diff files may not exist for all chapters — that's fine
+            }
+          }
         }
-      }
+        // Intentionally do NOT copy current-status.yaml (D9)
 
-      // Copy image metadata filtered to branched chapters (excluding "generating" entries)
-      let filteredEntries: Array<{ filename: string; chapter: number; [key: string]: unknown }> =
-        [];
-      try {
-        const metaRaw = await fs.readFile(join(srcDir, "_images", "_metadata.json"), "utf8");
-        const metadata = JSON.parse(metaRaw) as {
-          images: Array<{
-            filename: string;
-            chapter: number;
-            status: string;
-            [key: string]: unknown;
-          }>;
-        };
-        filteredEntries = metadata.images.filter(
-          (entry) =>
-            entry.chapter <= fromChapter &&
-            entry.status !== "generating" &&
-            typeof entry.filename === "string" &&
-            SAFE_FILENAME_RE.test(entry.filename) &&
-            !entry.filename.includes(".."),
-        );
-        if (filteredEntries.length > 0) {
-          await fs.mkdir(join(destDir, "_images"), { recursive: true, mode: 0o775 });
-          await fs.writeFile(
-            join(destDir, "_images", "_metadata.json"),
-            JSON.stringify({ images: filteredEntries }, null, 2),
-          );
+        // Copy story-scoped _lore/ when present.
+        const loreSrc = join(srcDir, "_lore");
+        try {
+          const loreStat = await fs.stat(loreSrc);
+          if (loreStat.isDirectory()) {
+            await copyDirRecursive(loreSrc, join(destDir, "_lore"));
+          }
+        } catch (err: unknown) {
+          if (!isNotFound(err)) throw err;
         }
-      } catch (err: unknown) {
-        if (!isNotFound(err)) {
-          log.warn(`[branch] Failed to copy image metadata: ${errorMessage(err)}`);
+
+        // Copy usage records filtered to `chapter <= fromChapter`.
+        await copyUsage(srcDir, destDir, fromChapter);
+
+        // Copy story config (best-effort)
+        try {
+          await fs.copyFile(join(srcDir, "_config.json"), join(destDir, "_config.json"));
+        } catch (err: unknown) {
+          if (!isNotFound(err)) {
+            log.warn(`[branch] Failed to copy _config.json: ${errorMessage(err)}`);
+          }
         }
-      }
 
-      // Copy image files referenced by filtered metadata entries
-      if (filteredEntries.length > 0) {
-        await fs.mkdir(join(destDir, "_images"), { recursive: true, mode: 0o775 });
-        for (const entry of filteredEntries) {
-          if (!entry.filename) continue;
-          try {
-            await fs.copyFile(
-              join(srcDir, "_images", entry.filename),
-              join(destDir, "_images", entry.filename),
+        // Copy image metadata filtered to branched chapters (excluding "generating" entries)
+        let filteredEntries: Array<{ filename: string; chapter: number; [key: string]: unknown }> =
+          [];
+        try {
+          const metaRaw = await fs.readFile(join(srcDir, "_images", "_metadata.json"), "utf8");
+          const metadata = JSON.parse(metaRaw) as {
+            images: Array<{
+              filename: string;
+              chapter: number;
+              status: string;
+              [key: string]: unknown;
+            }>;
+          };
+          filteredEntries = metadata.images.filter(
+            (entry) =>
+              entry.chapter <= fromChapter &&
+              entry.status !== "generating" &&
+              typeof entry.filename === "string" &&
+              SAFE_FILENAME_RE.test(entry.filename) &&
+              !entry.filename.includes(".."),
+          );
+          if (filteredEntries.length > 0) {
+            await fs.mkdir(join(destDir, "_images"), { recursive: true, mode: 0o775 });
+            await fs.writeFile(
+              join(destDir, "_images", "_metadata.json"),
+              JSON.stringify({ images: filteredEntries }, null, 2),
             );
-          } catch (err: unknown) {
-            if (!isNotFound(err)) {
-              log.warn(
-                `[branch] Failed to copy image file ${entry.filename}: ${errorMessage(err)}`,
+          }
+        } catch (err: unknown) {
+          if (!isNotFound(err)) {
+            log.warn(`[branch] Failed to copy image metadata: ${errorMessage(err)}`);
+          }
+        }
+
+        // Copy image files referenced by filtered metadata entries
+        if (filteredEntries.length > 0) {
+          await fs.mkdir(join(destDir, "_images"), { recursive: true, mode: 0o775 });
+          for (const entry of filteredEntries) {
+            if (!entry.filename) continue;
+            try {
+              await fs.copyFile(
+                join(srcDir, "_images", entry.filename),
+                join(destDir, "_images", entry.filename),
               );
+            } catch (err: unknown) {
+              if (!isNotFound(err)) {
+                log.warn(
+                  `[branch] Failed to copy image file ${entry.filename}: ${errorMessage(err)}`,
+                );
+              }
             }
           }
         }
-      }
 
-      log.info("Story branched", {
-        op: "branch",
-        series,
-        source: name,
-        dest: newName,
-        fromChapter,
-        copiedChapters: copiedChapters.length,
-      });
-
-      return c.json(
-        {
+        log.info("Story branched", {
+          op: "branch",
           series,
-          name: newName,
-          copiedChapters,
-        },
-        201,
-      );
-    } catch (err: unknown) {
-      const errMsg = errorMessage(err);
-      log.warn("Branch copy failed; cleaning up destination", {
-        op: "branch",
-        dest: destDir,
-        error: errMsg,
-      });
-      try {
-        await fs.rm(destDir, { recursive: true });
-      } catch {
-        // Best-effort cleanup
+          source: name,
+          dest: newName,
+          fromChapter,
+          copiedChapters: copiedChapters.length,
+        });
+
+        return c.json(
+          {
+            series,
+            name: newName,
+            copiedChapters,
+          },
+          201,
+        );
+      } catch (err: unknown) {
+        const errMsg = errorMessage(err);
+        log.warn("Branch copy failed; cleaning up destination", {
+          op: "branch",
+          dest: destDir,
+          error: errMsg,
+        });
+        try {
+          await fs.rm(destDir, { recursive: true });
+        } catch {
+          // Best-effort cleanup
+        }
+        return c.json(problemJson("Internal Server Error", 500, "Failed to branch story"), 500);
       }
-      return c.json(problemJson("Internal Server Error", 500, "Failed to branch story"), 500);
+    } finally {
+      clearGenerationActive(series, name);
     }
   });
 }
````
