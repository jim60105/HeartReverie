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
import { join, relative } from "node:path";
import process from "node:process";
import { assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import {
  clearGenerationActive,
  isGenerationActive,
  tryMarkGenerationActive,
} from "../../../writer/lib/generation-registry.ts";
import type { Hono } from "@hono/hono";
import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";

async function makeRequest(
  app: Hono,
  method: string,
  urlPath: string,
  body?: Record<string, unknown> | null,
) {
  const init: RequestInit = {
    method,
    headers: { "x-passphrase": "test-pass" },
  };
  if (body) {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await app.fetch(new Request(`http://localhost${urlPath}`, init));
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed as Record<string, unknown> };
}

function buildApp(tmpDir: string): Hono {
  const safePath = createSafePath(tmpDir);
  return createApp({
    config: {
      READER_DIR: "/nonexistent-reader",
      PLAYGROUND_DIR: tmpDir,
      ROOT_DIR: "/nonexistent-root",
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
}

test({
  name: "branch routes",
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "branch-test-" });
    process.env.PASSPHRASE = "test-pass";

    const srcDir = join(tmpDir, "series1", "story1");
    await fs.mkdir(srcDir, { recursive: true });
    await fs.writeFile(join(srcDir, "001.md"), "chapter one");
    await fs.writeFile(join(srcDir, "002.md"), "chapter two");
    await fs.writeFile(join(srcDir, "003.md"), "chapter three");
    await fs.writeFile(join(srcDir, "001-state.yaml"), "state: one");
    await fs.writeFile(join(srcDir, "001-state-diff.yaml"), "diff: one");
    await fs.writeFile(join(srcDir, "002-state.yaml"), "state: two");
    await fs.writeFile(join(srcDir, "003-state.yaml"), "state: three");
    await fs.writeFile(join(srcDir, "current-status.yaml"), "current: source");

    // Story-scoped lore
    const loreDir = join(srcDir, "_lore");
    await fs.mkdir(loreDir);
    await fs.writeFile(join(loreDir, "passage.md"), "---\ntags: []\n---\nbody");

    // Series-scoped lore (must NOT be touched)
    const seriesLore = join(tmpDir, "series1", "_lore");
    await fs.mkdir(seriesLore);
    await fs.writeFile(join(seriesLore, "series-note.md"), "series-level");

    const app = buildApp(tmpDir);

    try {
      await t.step("branch with explicit newName copies chapters 1..fromChapter", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 2,
          newName: "fork-a",
        });
        assertEquals(res.status, 201);
        assertEquals(res.body.series, "series1");
        assertEquals(res.body.name, "fork-a");
        assertEquals(res.body.copiedChapters, [1, 2]);

        const destDir = join(tmpDir, "series1", "fork-a");
        assertEquals(await fs.readFile(join(destDir, "001.md"), "utf8"), "chapter one");
        assertEquals(await fs.readFile(join(destDir, "002.md"), "utf8"), "chapter two");
        // 003 must not be copied
        let found003 = false;
        try {
          await fs.stat(join(destDir, "003.md"));
          found003 = true;
        } catch {
          // expected
        }
        assertEquals(found003, false);

        assertEquals(await fs.readFile(join(destDir, "001-state.yaml"), "utf8"), "state: one");
        assertEquals(await fs.readFile(join(destDir, "001-state-diff.yaml"), "utf8"), "diff: one");
        assertEquals(await fs.readFile(join(destDir, "002-state.yaml"), "utf8"), "state: two");

        let found003State = false;
        try {
          await fs.stat(join(destDir, "003-state.yaml"));
          found003State = true;
        } catch {
          // expected
        }
        assertEquals(found003State, false);

        let foundCurrentStatus = false;
        try {
          await fs.stat(join(destDir, "current-status.yaml"));
          foundCurrentStatus = true;
        } catch {
          // expected
        }
        assertEquals(foundCurrentStatus, false);

        // Story-scoped lore copied
        const loreCopy = await fs.readFile(join(destDir, "_lore", "passage.md"), "utf8");
        assertEquals(loreCopy, "---\ntags: []\n---\nbody");

        // Series-scoped lore untouched (same file still exists only where it was)
        const seriesLoreCopy = await fs.readFile(
          join(tmpDir, "series1", "_lore", "series-note.md"),
          "utf8",
        );
        assertEquals(seriesLoreCopy, "series-level");
      });

      await t.step("branch with auto-generated name succeeds", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 1,
        });
        assertEquals(res.status, 201);
        const name = res.body.name as string;
        if (!name.startsWith("story1-branch-")) {
          throw new Error(`Expected auto-generated name, got: ${name}`);
        }
      });

      await t.step("destination already exists returns 409", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 2,
          newName: "fork-a",
        });
        assertEquals(res.status, 409);
      });

      await t.step("invalid newName returns 400", async () => {
        const res1 = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 1,
          newName: "_forbidden",
        });
        assertEquals(res1.status, 400);
        const res2 = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 1,
          newName: "bad/name",
        });
        assertEquals(res2.status, 400);
        const res3 = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 1,
          newName: "",
        });
        assertEquals(res3.status, 400);
      });

      await t.step("fromChapter out of range returns 400", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 99,
          newName: "far",
        });
        assertEquals(res.status, 400);
      });

      await t.step("non-positive fromChapter returns 400", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 0,
          newName: "zero",
        });
        assertEquals(res.status, 400);
      });

      await t.step("missing source story returns 404", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/series1/nope/branch", {
          fromChapter: 1,
          newName: "x",
        });
        assertEquals(res.status, 404);
      });

      await t.step("malformed JSON returns 400", async () => {
        const res = await app.fetch(
          new Request("http://localhost/api/stories/series1/story1/branch", {
            method: "POST",
            headers: { "x-passphrase": "test-pass", "Content-Type": "application/json" },
            body: "{not json",
          }),
        );
        assertEquals(res.status, 400);
      });

      await t.step("object body is required", async () => {
        const res = await app.fetch(
          new Request("http://localhost/api/stories/series1/story1/branch", {
            method: "POST",
            headers: { "x-passphrase": "test-pass", "Content-Type": "application/json" },
            body: JSON.stringify("not-object"),
          }),
        );
        assertEquals(res.status, 400);
        assertEquals((await res.json()).detail, "Request body must be an object");
      });

      await t.step("newName must be string", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
          fromChapter: 1,
          newName: 123 as unknown as string,
        });
        assertEquals(res.status, 400);
        assertEquals(res.body.detail, "Field 'newName' must be a string");
      });

      await t.step("source path that is not a directory returns 404", async () => {
        await fs.writeFile(join(tmpDir, "series1", "file-story"), "not a directory");
        const res = await makeRequest(app, "POST", "/api/stories/series1/file-story/branch", {
          fromChapter: 1,
          newName: "copy-from-file",
        });
        assertEquals(res.status, 404);
        assertEquals(res.body.detail, "Story not found");
      });

      await t.step("branch succeeds when source has no story-scoped lore", async () => {
        const srcNoLore = join(tmpDir, "series1", "story-no-lore");
        await fs.mkdir(srcNoLore, { recursive: true });
        await fs.writeFile(join(srcNoLore, "001.md"), "chapter one");
        const res = await makeRequest(app, "POST", "/api/stories/series1/story-no-lore/branch", {
          fromChapter: 1,
          newName: "fork-no-lore",
        });
        assertEquals(res.status, 201);
        assertEquals(res.body.copiedChapters, [1]);
      });

      await t.step("a generation in the source story refuses the branch", async () => {
        const branch = () =>
          makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
            fromChapter: 1,
            newName: "fork-locked",
          });
        assertEquals(tryMarkGenerationActive("series1", "story1"), true);
        try {
          const res = await branch();
          assertEquals(res.status, 409);
          assertEquals(res.body.detail, "Generation in progress for this story");
          assertEquals((await fs.readdir(join(tmpDir, "series1"))).includes("fork-locked"), false);
        } finally {
          clearGenerationActive("series1", "story1");
        }
        assertEquals((await branch()).status, 201);
      });

      await t.step("the copy holds the generation lock of the source story", async () => {
        // Every access to the files of the source story, and whether the lock was held for it.
        const accesses: { path: string; locked: boolean }[] = [];
        const record = (path: unknown) => {
          if (String(path).startsWith(srcDir)) {
            const locked = isGenerationActive("series1", "story1");
            accesses.push({ path: relative(srcDir, String(path)), locked });
          }
        };
        const { copyFile, open, readdir, readFile } = fs;
        const stubs = [
          stub(fs, "open", (...args) => {
            record(args[0]);
            return open(...args);
          }),
          stub(fs, "copyFile", (...args) => {
            record(args[0]);
            return copyFile(...args);
          }),
          stub(fs, "readdir", ((...args: Parameters<typeof readdir>) => {
            record(args[0]);
            return readdir(...args);
          }) as typeof readdir),
          stub(fs, "readFile", ((...args: Parameters<typeof readFile>) => {
            record(args[0]);
            return readFile(...args);
          }) as typeof readFile),
        ];
        try {
          const branch = (newName: string) =>
            makeRequest(app, "POST", "/api/stories/series1/story1/branch", {
              fromChapter: 1,
              newName,
            });
          assertEquals((await branch("fork-lock")).status, 201);
          assertEquals(
            accesses.filter(({ locked }) => !locked),
            [],
          );
          // The list of the chapters, a chapter and its state were all read under the lock.
          for (const path of ["", "001.md", "001-state.yaml"]) {
            assertEquals(
              accesses.some((access) => access.path === path),
              true,
            );
          }
          assertEquals(isGenerationActive("series1", "story1"), false);
          // The destination exists now: an error releases the lock too.
          assertEquals((await branch("fork-lock")).status, 409);
          assertEquals(isGenerationActive("series1", "story1"), false);
        } finally {
          for (const s of stubs) s.restore();
        }
      });
    } finally {
      await fs.rm(tmpDir, { recursive: true });
    }
  },
});
