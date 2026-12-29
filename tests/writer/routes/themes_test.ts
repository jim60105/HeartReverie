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
import process from "node:process";
import { assert, assertEquals } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { loadThemes } from "../../../writer/lib/themes.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import type { Hono } from "@hono/hono";
import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";

async function createTestApp(playgroundDir = "/nonexistent-playground"): Promise<Hono> {
  const tmpDir = await makeTempDir();
  const defaultToml = `
id = "default"
label = "Default Theme"
colorScheme = "dark"
backgroundImage = "url('/assets/heart.webp')"

[palette]
panel-bg = "#123"
text-main = "rgba(0,0,0,1)"
`;
  const lightToml = `
id = "light"
label = "Light Theme"
colorScheme = "light"

[palette]
panel-bg = "#fff"
text-main = "#333"
`;
  await fs.writeFile(`${tmpDir}/default.toml`, defaultToml);
  await fs.writeFile(`${tmpDir}/light.toml`, lightToml);
  await loadThemes(tmpDir);

  return createApp({
    config: {
      THEME_DIR: tmpDir,
      READER_DIR: "/nonexistent-reader",
      PLAYGROUND_DIR: playgroundDir,
      ROOT_DIR: "/nonexistent-root",
    } as unknown as AppConfig,
    safePath: createSafePath(playgroundDir),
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
}

test({
  name: "themes route: GET /api/themes returns list without auth",
  fn: async () => {
    const app = await createTestApp();
    const res = await app.fetch(new Request("http://localhost/api/themes"));
    assertEquals(res.status, 200);
    const body = await res.json();
    assert(Array.isArray(body));
    assertEquals(body.length, 2);
    assertEquals(body[0].id, "default");
    assertEquals(body[1].id, "light");
  },
});

test({
  name: "themes route: GET /api/themes/:id returns full payload with -- prefixed keys",
  fn: async () => {
    const app = await createTestApp();
    const res = await app.fetch(new Request("http://localhost/api/themes/default"));
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.id, "default");
    assertEquals(body.label, "Default Theme");
    assertEquals(body.colorScheme, "dark");
    assertEquals(body.backgroundImage, "url('/assets/heart.webp')");
    assertEquals(body.palette["--panel-bg"], "#123");
    assertEquals(body.palette["--text-main"], "rgba(0,0,0,1)");
  },
});

test({
  name: "themes route: GET /api/themes/:id returns 404 for unknown id",
  fn: async () => {
    const app = await createTestApp();
    const res = await app.fetch(new Request("http://localhost/api/themes/no-such-theme"));
    assertEquals(res.status, 404);
    const body = await res.json();
    assertEquals(body.status, 404);
    assertEquals(body.title, "Not Found");
  },
});

test({
  name: "themes route: GET /api/themes is accessible without X-Passphrase",
  fn: async () => {
    const app = await createTestApp();
    // No X-Passphrase header
    const res = await app.fetch(new Request("http://localhost/api/themes"));
    assertEquals(res.status, 200);
  },
});

test({
  name: "themes route: GET /api/themes/:id is accessible without X-Passphrase",
  fn: async () => {
    const app = await createTestApp();
    const res = await app.fetch(new Request("http://localhost/api/themes/light"));
    assertEquals(res.status, 200);
  },
});

test({
  name: "themes route: only the two theme routes answer without a passphrase",
  fn: async () => {
    const playgroundDir = await makeTempDir();
    await fs.mkdir(`${playgroundDir}/themes/story`, { recursive: true });
    const app = await createTestApp(playgroundDir);
    const status = async (method: string, path: string, headers = {}) =>
      (await app.fetch(new Request(`http://localhost${path}`, { method, headers }))).status;
    const previous = process.env.PASSPHRASE;
    process.env.PASSPHRASE = "test-pass";
    try {
      for (const method of ["GET", "HEAD"]) {
        assertEquals(await status(method, "/api/themes"), 200, method);
        assertEquals(await status(method, "/api/themes/light"), 200, method);
      }

      const protectedRequests = [
        ["GET", "/api/themes/story/config"],
        ["HEAD", "/api/themes/story/config"],
        ["PUT", "/api/themes/story/config"],
        ["GET", "/api/%74hemes/story/config"],
        ["GET", "/api/themes/"],
        ["GET", "/api/themes/light/"],
        ["POST", "/api/themes"],
        ["DELETE", "/api/themes/light"],
      ] as const;
      for (const [method, path] of protectedRequests) {
        assertEquals(await status(method, path), 401, `${method} ${path}`);
      }

      // With the passphrase, the story route answers for a series with this name.
      const headers = { "X-Passphrase": "test-pass" };
      assertEquals(await status("GET", "/api/themes/story/config", headers), 200);
    } finally {
      if (previous === undefined) delete process.env.PASSPHRASE;
      else process.env.PASSPHRASE = previous;
    }
  },
});
