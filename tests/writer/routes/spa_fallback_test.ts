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
import process from "node:process";
import { assert, assertEquals } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp, registerSpaFallback } from "../../../writer/app.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import type { Hono } from "@hono/hono";
import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";

async function makeRequest(
  app: Hono,
  method: string,
  urlPath: string,
  headers?: Record<string, string>,
) {
  const init: RequestInit = {
    method,
    headers: { "x-passphrase": "test-pass", ...headers },
  };
  const res = await app.fetch(new Request(`http://localhost${urlPath}`, init));
  return { status: res.status, headers: Object.fromEntries(res.headers), res };
}

test({
  name: "SPA fallback",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "spa-test-" });
    const readerDir = join(tmpDir, "reader");
    const playgroundDir = join(tmpDir, "playground");

    process.env.PASSPHRASE = "test-pass";

    await fs.mkdir(readerDir, { recursive: true });
    await fs.mkdir(playgroundDir, { recursive: true });
    await fs.writeFile(
      join(readerDir, "index.html"),
      "<!doctype html><html><body>SPA</body></html>",
    );

    await fs.mkdir(join(tmpDir, "assets"));
    await fs.writeFile(join(tmpDir, "assets", "note.txt"), "asset");

    const safePath = createSafePath(playgroundDir);
    const app = createApp({
      config: {
        READER_DIR: readerDir,
        PLAYGROUND_DIR: playgroundDir,
        ROOT_DIR: tmpDir,
      } as unknown as AppConfig,
      safePath,
      pluginManager: {
        getPlugins: () => [],
        getParameters: () => [],
        getPluginDir: () => null,
        getBuiltinDir: () => "/nonexistent-plugins",
        getPromptVariables: async () => ({ variables: {}, fragments: [] }),
        getStripTagPatterns: () => null,
      } as unknown as PluginManager,
      hookDispatcher: new HookDispatcher(),
      buildPromptFromStory: async () => ({}) as unknown as BuildPromptResult,
      buildContinuePromptFromStory: (async () => ({
        messages: [],
        ventoError: null,
        targetChapterNumber: 0,
        existingContent: "",
        userMessageText: "",
        assistantPrefill: "",
      })) as unknown as import("../../../writer/types.ts").BuildContinuePromptFn,
      templateEngine: null,
      verifyPassphrase,
    } as AppDeps);
    registerSpaFallback(app, { READER_DIR: readerDir });

    try {
      await t.step("GET /unknown/path returns index.html (SPA fallback)", async () => {
        const { status, res } = await makeRequest(app, "GET", "/my-series/my-story/chapter/3");
        assertEquals(status, 200);
        const text = await res.text();
        assert(text.includes("SPA"), "Response should contain index.html content");
      });

      await t.step("GET /api/stories is NOT affected by SPA fallback", async () => {
        const { status } = await makeRequest(app, "GET", "/api/stories");
        // Should return actual API response, not index.html
        assertEquals(status, 200);
      });

      await t.step("GET / serves index.html from static files", async () => {
        const { status, res } = await makeRequest(app, "GET", "/index.html");
        assertEquals(status, 200);
        const text = await res.text();
        assert(text.includes("SPA"));
      });

      await t.step("GET /assets/* serves files from the project assets directory", async () => {
        const { status, res } = await makeRequest(app, "GET", "/assets/note.txt");
        assertEquals(status, 200);
        assertEquals(await res.text(), "asset");
      });

      await t.step("GET /unknown/path returns 404 when index.html is missing", async () => {
        await fs.rm(join(readerDir, "index.html"));
        const { status } = await makeRequest(app, "GET", "/my-series/my-story");
        assertEquals(status, 404);
      });
    } finally {
      await fs.rm(tmpDir, { recursive: true });
    }
  },
});
