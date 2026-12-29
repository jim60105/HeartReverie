// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import fs from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { assertEquals } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp, initPluginRoutes } from "../../../writer/app.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import type { AppConfig, AppDeps } from "../../../writer/types.ts";

test("routes create directories with mode 0o775", async () => {
  process.env.PASSPHRASE = "test-pass";
  const root = await makeTempDir({ prefix: "dir-mode-" });
  const app = createApp({
    config: {
      READER_DIR: "/nonexistent-reader",
      PLAYGROUND_DIR: root,
      ROOT_DIR: "/nonexistent-root",
      PROMPT_FILE: join(root, "_prompts", "system.md"),
    } as AppConfig,
    safePath: createSafePath(root),
    pluginManager: {
      getPlugins: () => [],
      getParameters: () => [],
      getPluginDir: () => null,
      getBuiltinDir: () => "/nonexistent-plugins",
      getStripTagPatterns: () => null,
    } as unknown as PluginManager,
    hookDispatcher: new HookDispatcher(),
    templateEngine: null,
    verifyPassphrase,
  } as unknown as AppDeps);
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.fetch(
      new Request(`http://localhost${path}`, {
        method,
        headers: { "x-passphrase": "test-pass", "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    assertEquals(response.ok, true, `${method} ${path}: ${response.status}`);
  };

  // Without a umask, the mode of a directory is exactly the one that was requested.
  const previous = process.umask(0);
  try {
    await send("POST", "/api/stories/s/a/init");
    await send("PUT", "/api/lore/story/s/a/people/hero.md", { frontmatter: {}, content: "x" });
    await fs.mkdir(join(root, "s", "a", "_images"), { mode: 0o775 });
    await fs.writeFile(
      join(root, "s", "a", "_images", "_metadata.json"),
      JSON.stringify({ images: [{ chapter: 1, status: "done", filename: "a.png" }] }),
    );
    await send("POST", "/api/stories/s/a/branch", { fromChapter: 1, newName: "b" });
    await send("PUT", "/api/template", { content: "text" });
    await send("PUT", "/api/templates", { templatePath: "lore:global:places/inn.md", source: "x" });
  } finally {
    process.umask(previous);
  }
  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
  const modes: Record<string, string> = {};
  for (const entry of entries.filter((entry) => entry.isDirectory())) {
    const path = join(entry.parentPath, entry.name);
    modes[path.slice(root.length + 1)] = ((await fs.stat(path)).mode & 0o777).toString(8);
  }
  await fs.rm(root, { recursive: true });
  const expected = [
    "s/a/_lore/people",
    "s/b/_lore/people",
    "s/b/_images",
    "_prompts",
    "_lore/places",
  ];
  assertEquals(
    expected.map((path) => modes[path]),
    expected.map(() => "775"),
  );
  assertEquals([...new Set(Object.values(modes))], ["775"]);
});

test("the plugin system creates directories with mode 0o775", async () => {
  process.env.PASSPHRASE = "test-pass";
  const root = await makeTempDir({ prefix: "dir-mode-plugins-" });
  const hookDispatcher = new HookDispatcher();
  const builtinDir = fileURLToPath(new URL("../../../plugins", import.meta.url));
  const pluginManager = new PluginManager(builtinDir, undefined, hookDispatcher, root);

  const previous = process.umask(0);
  try {
    await pluginManager.init();
    const app = createApp({
      config: {
        READER_DIR: "/nonexistent-reader",
        PLAYGROUND_DIR: root,
        ROOT_DIR: "/nonexistent-root",
      } as AppConfig,
      safePath: createSafePath(root),
      pluginManager,
      hookDispatcher,
      templateEngine: null,
      verifyPassphrase,
    } as unknown as AppDeps);
    await initPluginRoutes(app);
    const send = async (method: string, path: string, body: unknown) => {
      const response = await app.fetch(
        new Request(`http://localhost${path}`, {
          method,
          headers: { "x-passphrase": "test-pass", "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      assertEquals(response.ok, true, `${path}: ${response.status}`);
    };
    await send("PUT", "/api/plugins/dialogue-colorize/settings", {});
    const progress = { chapterIndex: 0, scrollRatio: 0, lastReadAt: "2025-01-15T00:00:00Z" };
    await send("PUT", "/api/plugins/reading-progress/progress/s/a", progress);
    await send("POST", "/api/plugins/reading-progress/import-local", {
      entries: [{ ...progress, series: "imported", story: "a" }],
    });
  } finally {
    process.umask(previous);
  }

  const paths = [
    "_plugins",
    "_plugins/dialogue-colorize",
    "_plugins/reading-progress",
    "_plugins/reading-progress/progress",
    "_plugins/reading-progress/progress/s",
    "_plugins/reading-progress/progress/imported",
  ];
  const modes = await Promise.all(
    paths.map(async (path) => ((await fs.stat(join(root, path))).mode & 0o777).toString(8)),
  );
  await fs.rm(root, { recursive: true });
  assertEquals(
    modes,
    paths.map(() => "775"),
  );
});
