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
import { dirname } from "node:path";
import type { Hono } from "@hono/hono";
import { mutateStory } from "../lib/story-mutation.ts";
import { RecoveryConflict } from "../lib/resend-journal.ts";
import { checkStoryPath } from "../lib/story-files.ts";
import type { AppDeps } from "../types.ts";
import { errorMessage, problemJson } from "../lib/errors.ts";
import { createLogger } from "../lib/logger.ts";
import { isPublicLorePath } from "../lib/middleware.ts";
import { validateTemplate } from "../lib/template.ts";
import { atomicWriteWithBackup, PathSafetyError } from "../lib/path-safety.ts";
import { parseTemplatePath, resolveTemplatePath } from "./templates-path.ts";

const log = createLogger("template");

// Per-target promise-chain mutex used to serialize concurrent writes to
// the same resolved absolute filesystem path. Keyed by the resolved final
// path so distinct files proceed in parallel while same-file writes queue.
// Entries delete themselves once their queue drains.
const WRITE_MUTEX = new Map<string, Promise<void>>();

async function withWriteMutex<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = WRITE_MUTEX.get(key) ?? Promise.resolve();
  let release: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  const chained = prev.then(() => next);
  WRITE_MUTEX.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release!();
    if (WRITE_MUTEX.get(key) === chained) {
      WRITE_MUTEX.delete(key);
    }
  }
}

export function registerTemplateWriteRoutes(app: Hono, deps: AppDeps): void {
  // ── PUT /api/templates ────────────────────────────────────────
  app.put("/api/templates", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json(problemJson("Bad Request", 400, "Invalid JSON"), 400);
    }
    const templatePath = body.templatePath;
    const source = body.source;
    if (typeof source !== "string") {
      return c.json(problemJson("Bad Request", 400, "source must be a string"), 400);
    }
    // 403 BEFORE any validation when targeting plugin: paths
    if (typeof templatePath === "string" && templatePath.startsWith("plugin:")) {
      return c.json(
        problemJson(
          "Forbidden",
          403,
          "Plugin fragments are read-only; edit them in the plugin source repository",
        ),
        403,
      );
    }
    const parsed = parseTemplatePath(templatePath);
    if (!parsed.ok) {
      return c.json(
        problemJson("Bad Request", parsed.err.status, parsed.err.detail),
        parsed.err.status as 400,
      );
    }

    if (source.length > 500_000) {
      return c.json(problemJson("Bad Request", 400, "Template exceeds maximum length"), 400);
    }
    const sstiErrors = validateTemplate(source);
    if (sstiErrors.length > 0) {
      return c.json(
        {
          type: "https://heartreverie.invalid/template-validation",
          title: "Template Validation Error",
          status: 422,
          detail: "Template contains unsafe expressions that cannot be executed",
          expressions: sstiErrors,
        },
        422,
      );
    }

    const resolved = resolveTemplatePath(parsed.value, deps);
    if (!resolved.ok) {
      return c.json(
        problemJson("Bad Request", resolved.err.status, resolved.err.detail),
        resolved.err.status as 400,
      );
    }

    const save = async () => {
      try {
        if (
          parsed.value.kind === "lore" &&
          !(await isPublicLorePath(deps.config.PLAYGROUND_DIR, resolved.value.absolute, "write"))
        )
          return c.json(problemJson("Bad Request", 400, "Invalid path"), 400);
        // Ensure parent directory exists before realpath checks. `dirname()` is
        // what `atomicWriteWithBackup()` uses, so a `\` in a name is no separator.
        await fs.mkdir(dirname(resolved.value.absolute), { recursive: true, mode: 0o775 });
        // Ensure allowedBase exists too
        await fs.mkdir(resolved.value.allowedBase, { recursive: true, mode: 0o775 });

        const result = await withWriteMutex(resolved.value.absolute, async () => {
          return await atomicWriteWithBackup(
            resolved.value.absolute,
            source,
            resolved.value.allowedBase,
          );
        });
        log.info("Template saved", {
          templatePath,
          path: result.path,
          backupPath: result.backupPath,
          bytes: new TextEncoder().encode(source).length,
        });
        return c.json({
          ok: true,
          path: result.path,
          backupPath: result.backupPath,
        });
      } catch (err: unknown) {
        if (err instanceof RecoveryConflict) {
          if (parsed.value.loreScope === "story") throw err;
          return c.json(problemJson("Conflict", 409, "Unsafe template or backup path"), 409);
        }
        if (err instanceof PathSafetyError) {
          if (err.code === "symlink-rejected") {
            log.warn("Template write rejected — symlink target", {
              templatePath,
              error: err.message,
            });
            return c.json(problemJson("Bad Request", 400, err.message), 400);
          }
          log.warn("Template write rejected — path safety", { templatePath, error: err.message });
          if (err.code === "directory-target") {
            return c.json(problemJson("Conflict", 409, "A directory with this name exists"), 409);
          }
          return c.json(problemJson("Bad Request", 400, err.message), 400);
        }
        log.error("PUT /api/templates failed", {
          templatePath,
          error: errorMessage(err),
        });
        return c.json(problemJson("Internal Server Error", 500, "Failed to save template"), 500);
      }
    };
    const { loreScope, series, story } = parsed.value;
    if (loreScope !== "story") return await save();
    return await mutateStory(c, deps.safePath, series!, story!, async () => {
      await checkStoryPath(dirname(resolved.value.allowedBase), resolved.value.absolute);
      return await save();
    });
  });
}
