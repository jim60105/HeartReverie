// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
//
// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import fs from "node:fs/promises";
import { join } from "node:path";
import { validateParams } from "../lib/middleware.ts";
import { errorMessage, isAlreadyExists, isNotFound, problemJson } from "../lib/errors.ts";
import { createLogger } from "../lib/logger.ts";
import { ensureSharedFileMode } from "../lib/shared-file-mode.ts";
import { atomicWriteChapter, listChapterFiles, readStateDiff } from "../lib/story.ts";
import { chapterReason } from "../lib/chapter-incomplete.ts";
import {
  deleteLastChapter,
  readChapterContent,
  resolveChapterName,
} from "../lib/story-chapter-io.ts";
import { mutateStory } from "../lib/story-mutation.ts";
import { RecoveryConflict } from "../lib/resend-journal.ts";
import { isGenerationActive } from "../lib/generation-registry.ts";
import { checkChapterFiles, checkedFile } from "../lib/story-files.ts";
import { pruneUsage } from "../lib/usage.ts";
import type { Hono } from "@hono/hono";
import type { AppDeps } from "../types.ts";

const log = createLogger("file");

export function registerChapterRoutes(app: Hono, deps: Pick<AppDeps, "safePath">): void {
  const { safePath } = deps;

  // GET /api/stories/:series/:name/chapters — list chapters
  // Query params: ?include=content — returns [{number, content}] instead of [number]
  app.get("/api/stories/:series/:name/chapters", validateParams, async (c) => {
    const dirPath = safePath(c.req.param("series")!, c.req.param("name")!);
    if (!dirPath) {
      return c.json(problemJson("Bad Request", 400, "Invalid path"), 400);
    }

    const includeContent = c.req.query("include") === "content";

    try {
      await fs.stat(dirPath);
      const chapterFiles = await listChapterFiles(dirPath);

      if (!includeContent) {
        return c.json(chapterFiles.map((f) => parseInt(f, 10)));
      }

      // Batch mode: read all chapter contents in one response
      const results = [];
      for (const file of chapterFiles) {
        const chapter = await readChapterContent(dirPath, file);
        const stateDiff = await readStateDiff(dirPath, chapter.number, log);
        results.push({ ...chapter, stateDiff });
      }
      return c.json(results);
    } catch (err: unknown) {
      if (isNotFound(err)) {
        return c.json(problemJson("Not Found", 404, "Story not found"), 404);
      }
      const message = errorMessage(err);
      log.error(`[GET /api/stories/:series/:name/chapters] ${message}`);
      return c.json(problemJson("Internal Server Error", 500, "Failed to list chapters"), 500);
    }
  });

  // GET /api/stories/:series/:name/chapters/:number — read chapter
  app.get("/api/stories/:series/:name/chapters/:number", validateParams, async (c) => {
    const num = parseInt(c.req.param("number")!, 10);
    if (isNaN(num) || num < 0) {
      return c.json(problemJson("Bad Request", 400, "Invalid chapter number"), 400);
    }

    const dirPath = safePath(c.req.param("series")!, c.req.param("name")!);
    if (!dirPath) {
      return c.json(problemJson("Bad Request", 400, "Invalid path"), 400);
    }

    try {
      const chapter = await readChapterContent(dirPath, await resolveChapterName(dirPath, num));
      const stateDiff = await readStateDiff(dirPath, num, log);
      return c.json({ ...chapter, stateDiff });
    } catch (err: unknown) {
      if (isNotFound(err)) {
        return c.json(problemJson("Not Found", 404, "Chapter not found"), 404);
      }
      const message = errorMessage(err);
      log.error(`[GET /api/stories/:series/:name/chapters/:number] ${message}`);
      return c.json(problemJson("Internal Server Error", 500, "Failed to read chapter"), 500);
    }
  });

  // DELETE /api/stories/:series/:name/chapters/last — delete last chapter
  app.delete("/api/stories/:series/:name/chapters/last", validateParams, async (c) => {
    const series = c.req.param("series")!;
    const name = c.req.param("name")!;

    // Validate the path before applying the business guard so an invalid or
    // traversal-shaped identifier always resolves to 400, never 409.
    const dirPath = safePath(series, name);
    if (!dirPath) {
      return c.json(problemJson("Bad Request", 400, "Invalid path"), 400);
    }

    return await mutateStory(c, safePath, series, name, async () => {
      try {
        await fs.stat(dirPath);
        await checkChapterFiles(dirPath);
        const result = await deleteLastChapter(dirPath);
        if (!result.ok) {
          return c.json(problemJson("Not Found", 404, "No chapters to delete"), 404);
        }
        return c.json({ deleted: result.deleted });
      } catch (err: unknown) {
        if (err instanceof RecoveryConflict) throw err;
        if (isNotFound(err)) {
          return c.json(problemJson("Not Found", 404, "Story not found"), 404);
        }
        const message = errorMessage(err);
        log.error(`[DELETE /api/stories/:series/:name/chapters/last] ${message}`);
        return c.json(problemJson("Internal Server Error", 500, "Failed to delete chapter"), 500);
      }
    });
  });

  // PUT /api/stories/:series/:name/chapters/:number — edit chapter in place
  app.put("/api/stories/:series/:name/chapters/:number", validateParams, async (c) => {
    const series = c.req.param("series")!;
    const name = c.req.param("name")!;
    const numRaw = c.req.param("number")!;
    const num = parseInt(numRaw, 10);
    if (!/^\d+$/.test(numRaw) || isNaN(num) || num < 1) {
      return c.json(problemJson("Bad Request", 400, "Invalid chapter number"), 400);
    }

    if (isGenerationActive(series, name)) {
      return c.json(problemJson("Conflict", 409, "Generation in progress for this story"), 409);
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(problemJson("Bad Request", 400, "Malformed JSON body"), 400);
    }
    if (typeof body !== "object" || body === null) {
      return c.json(problemJson("Bad Request", 400, "Request body must be an object"), 400);
    }
    const content = (body as Record<string, unknown>).content;
    if (typeof content !== "string") {
      return c.json(problemJson("Bad Request", 400, "Field 'content' must be a string"), 400);
    }

    const dirPath = safePath(series, name);
    if (!dirPath) {
      return c.json(problemJson("Bad Request", 400, "Invalid path"), 400);
    }

    return await mutateStory(c, safePath, series, name, async () => {
      let chapterFile: string;
      let filePath: string;
      try {
        chapterFile = await resolveChapterName(dirPath, num);
        filePath = join(dirPath, chapterFile);
        if (!(await checkedFile(filePath)))
          return c.json(problemJson("Not Found", 404, "Chapter not found"), 404);
      } catch (err: unknown) {
        if (err instanceof RecoveryConflict) throw err;
        const message = errorMessage(err);
        log.error(`[PUT /api/stories/:series/:name/chapters/:number] ${message}`);
        return c.json(problemJson("Internal Server Error", 500, "Failed to stat chapter"), 500);
      }

      await checkChapterFiles(dirPath);
      try {
        await atomicWriteChapter(dirPath, chapterFile, content);
        log.info("Chapter edited", {
          op: "write",
          path: filePath,
          chapter: num,
          bytes: content.length,
        });

        // Cache invalidation: delete state/diff from edited chapter onward
        const stateFiles: Promise<unknown>[] = [];
        for (const entry of await fs.readdir(dirPath, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const stateMatch = entry.name.match(/^(\d+)-state(?:-diff)?\.yaml$/);
          if (stateMatch && parseInt(stateMatch[1]!, 10) >= num) {
            stateFiles.push(fs.rm(join(dirPath, entry.name)).catch(() => {}));
          }
        }
        stateFiles.push(fs.rm(join(dirPath, "current-status.yaml")).catch(() => {}));
        await Promise.allSettled(stateFiles);

        return c.json({ number: num, content });
      } catch (err: unknown) {
        if (err instanceof RecoveryConflict) throw err;
        const errMsg = errorMessage(err);
        log.warn("Failed to edit chapter", { op: "write", path: filePath, error: errMsg });
        return c.json(problemJson("Internal Server Error", 500, "Failed to write chapter"), 500);
      }
    });
  });

  // DELETE /api/stories/:series/:name/chapters/after/:number — rewind story
  // Deletes every chapter with number strictly greater than `:number`.
  // `:number` of 0 clears all chapters.
  app.delete("/api/stories/:series/:name/chapters/after/:number", validateParams, async (c) => {
    const series = c.req.param("series")!;
    const name = c.req.param("name")!;
    const numRaw = c.req.param("number")!;
    const num = parseInt(numRaw, 10);
    if (!/^\d+$/.test(numRaw) || isNaN(num) || num < 0) {
      return c.json(problemJson("Bad Request", 400, "Invalid chapter number"), 400);
    }

    if (isGenerationActive(series, name)) {
      return c.json(problemJson("Conflict", 409, "Generation in progress for this story"), 409);
    }

    const dirPath = safePath(series, name);
    if (!dirPath) {
      return c.json(problemJson("Bad Request", 400, "Invalid path"), 400);
    }

    return await mutateStory(c, safePath, series, name, async () => {
      try {
        await fs.stat(dirPath);
      } catch (err: unknown) {
        if (isNotFound(err)) {
          return c.json(problemJson("Not Found", 404, "Story not found"), 404);
        }
        const message = errorMessage(err);
        log.error(`[DELETE /api/stories/:series/:name/chapters/after/:number] ${message}`);
        return c.json(problemJson("Internal Server Error", 500, "Failed to access story"), 500);
      }

      await checkChapterFiles(dirPath);
      const chapterFiles = await listChapterFiles(dirPath);
      const deleted: number[] = [];
      for (const file of chapterFiles.reverse()) {
        const n = parseInt(file, 10);
        if (n <= num) break;
        const path = join(dirPath, file);
        try {
          await fs.rm(path);
          await chapterReason(dirPath, n, null, true);
          deleted.push(n);
          log.info("Chapter deleted", { op: "delete", path, chapter: n });
        } catch (err: unknown) {
          if (isNotFound(err)) continue;
          const errMsg = errorMessage(err);
          log.warn("Failed to delete chapter", { op: "delete", path, error: errMsg });
          return c.json(
            problemJson("Internal Server Error", 500, "Failed to delete chapters"),
            500,
          );
        }
      }

      // Clean up state/diff files for rewound chapters
      const stateCleanup: Promise<unknown>[] = [];
      for (const entry of await fs.readdir(dirPath, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const stateMatch = entry.name.match(/^(\d+)-state(?:-diff)?\.yaml$/);
        if (stateMatch && parseInt(stateMatch[1]!, 10) > num) {
          stateCleanup.push(fs.rm(join(dirPath, entry.name)).catch(() => {}));
        }
      }
      stateCleanup.push(fs.rm(join(dirPath, "current-status.yaml")).catch(() => {}));
      await Promise.allSettled(stateCleanup);

      // Keep usage records aligned with remaining chapters.
      await pruneUsage(dirPath, num);

      deleted.sort((a, b) => a - b);
      return c.json({ deleted });
    });
  });

  // POST /api/stories/:series/:name/init — initialize story
  app.post("/api/stories/:series/:name/init", validateParams, async (c) => {
    const series = c.req.param("series")!;
    const name = c.req.param("name")!;
    const dirPath = safePath(series, name);
    if (!dirPath) {
      return c.json(problemJson("Bad Request", 400, "Invalid path"), 400);
    }

    return await mutateStory(c, safePath, series, name, async () => {
      try {
        await checkChapterFiles(dirPath, 1);
        const filePath = join(dirPath, await resolveChapterName(dirPath, 1));
        await checkedFile(filePath);
        await fs.mkdir(dirPath, { recursive: true, mode: 0o775 });
        try {
          // `wx` never truncates: a resend may put chapter 1 back at this very moment.
          await fs.writeFile(filePath, "", { mode: 0o664, flag: "wx" });
        } catch (err: unknown) {
          if (!isAlreadyExists(err)) throw err;
          return c.json({ message: "Story already exists" }, 200);
        }
        await ensureSharedFileMode(filePath);
        log.info("Story initialized", { op: "write", path: filePath, bytes: 0 });
        return c.json({ message: "Story initialized" }, 201);
      } catch (err: unknown) {
        const message = errorMessage(err);
        if (err instanceof RecoveryConflict) throw err;
        log.error(`[POST /api/stories/:series/:name/init] ${message}`);
        return c.json(problemJson("Internal Server Error", 500, "Failed to initialize story"), 500);
      }
    });
  });
}
