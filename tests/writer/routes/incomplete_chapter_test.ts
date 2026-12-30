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
import { Hono } from "@hono/hono";
import type { WSContext } from "@hono/hono/ws";
import { assert, assertEquals, assertRejects } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import { setAsideLastChapter } from "../../../writer/lib/chapter-set-aside.ts";
import { splitChapterParagraphs } from "../../../writer/lib/chapter-paragraphs.ts";
import { openChapterForStream } from "../../../writer/lib/chat-chapter-io.ts";
import { finalizeStreamMode } from "../../../writer/lib/chat-chapter-finalize.ts";
import type { WriteMode } from "../../../writer/lib/chat-types.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createLogger } from "../../../writer/lib/logger.ts";
import { createSafePath } from "../../../writer/lib/middleware.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createStoryEngine } from "../../../writer/lib/story.ts";
import { registerBranchRoutes } from "../../../writer/routes/branch.ts";
import { registerChapterRoutes } from "../../../writer/routes/chapters.ts";
import { registerExportRoutes } from "../../../writer/routes/export.ts";
import { WsConnection } from "../../../writer/routes/ws-connection.ts";
import { handleSubscribe } from "../../../writer/routes/ws-subscribe.ts";
import type { AppDeps } from "../../../writer/types.ts";

/** Start from a committed partial with no usage or state companions. */
async function fixture() {
  const root = await makeTempDir();
  const dir = join(root, "s", "n");
  const file = join(dir, "001.md");
  const marker = join(dir, "001-incomplete.json");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, "old");
  const tx = await setAsideLastChapter(root, "s", "n");
  assert(tx);
  const output = await tx.open();
  await output.writeFile("body\n");
  await output.sync();
  await output.close();
  await tx.commit("interrupted");
  const safePath = createSafePath(root);
  const hooks = new HookDispatcher();
  const pluginManager = new PluginManager(join(root, "_plugins"), undefined, hooks, root);
  const app = new Hono();
  registerChapterRoutes(app, { safePath });
  registerBranchRoutes(app, { safePath });
  registerExportRoutes(app, { safePath, pluginManager });
  const request = (url: string, method = "GET", body?: object) =>
    app.request(`/api/stories/s/${url}`, { method, body: JSON.stringify(body) });
  const check = async (content: string, reason?: string, name = "n") => {
    const single = await (await request(`${name}/chapters/1`)).json();
    const batch = await (await request(`${name}/chapters?include=content`)).json();
    assertEquals(single, { number: 1, content, ...(reason && { incompleteReason: reason }) });
    assertEquals(batch, [single]);
  };
  const plugin = async (writeMode: WriteMode, aiContent: string) =>
    finalizeStreamMode({
      writeMode,
      aiContent,
      fullContent: aiContent,
      target: { targetNum: 1, chapterPath: file },
      usage: null,
      endpoint: "http://example.test",
      storyCtx: { storyDir: dir, series: "s", name: "n", rootDir: root, correlationId: "test" },
      hookDispatcher: hooks,
      encoder: new TextEncoder(),
      reqFileLog: createLogger("file"),
    });
  return { dir, file, marker, request, check, plugin, pluginManager, hooks, safePath };
}

test("partial chapter stays separate from prompt, export and unrelated revisions", async () => {
  const { dir, file, check, request, plugin, pluginManager, hooks, safePath } = await fixture();
  await check("body\n", "interrupted");
  const engine = createStoryEngine(
    pluginManager,
    safePath,
    async () => ({ messages: [], error: null }),
    hooks,
  );
  assertEquals((await engine.buildPromptFromStory("s", "n", dir, "next")).previousContext, [
    "body",
  ]);
  const exported = (await (await request("n/export?format=json")).json()) as {
    chapters: unknown[];
  };
  assertEquals(exported.chapters, [{ number: 1, content: "body" }]);
  assertEquals(
    (await request("n/branch", "POST", { newName: "fork", fromChapter: 1 })).status,
    201,
  );
  await check("body\n", "interrupted", "fork");
  await plugin(
    { kind: "append-to-existing-chapter", pluginName: "example", appendTag: null },
    "more",
  );
  const chapterSnapshot = await fs.readFile(file, "utf8");
  assert(chapterSnapshot.includes("more"));
  await check(chapterSnapshot, "interrupted");
  await plugin(
    {
      kind: "insert-into-chapter",
      pluginName: "example",
      chapterSnapshot,
      paragraphs: splitChapterParagraphs(chapterSnapshot, null),
      numberedParagraphs: "",
    },
    JSON.stringify({ insertions: [{ insertAfterParagraph: 1, text: "added" }] }),
  );
  const inserted = await fs.readFile(file, "utf8");
  assert(inserted.includes("added"));
  await check(inserted, "interrupted");
  await plugin({ kind: "replace-last-chapter", pluginName: "example", preservedPrefix: "" }, "new");
  await check("new\n");
  await check("body\n", "interrupted", "fork");
  assertEquals((await request("fork/chapters/after/0", "DELETE")).status, 200);
  assertEquals((await request("fork/init", "POST")).status, 201);
  await check("", undefined, "fork");
});

/** Read the first chapter snapshot over the real subscription timer. */
async function subscription(safePath: AppDeps["safePath"]) {
  const conn = new WsConnection({ safePath } as AppDeps);
  const { resolve, promise } = Promise.withResolvers<Record<string, unknown>>();
  const ws = {
    readyState: 1,
    send: (raw: string) => {
      const msg = JSON.parse(raw);
      if (msg.type === "chapters:content") resolve(msg);
    },
  } as unknown as WSContext;
  try {
    await handleSubscribe(conn, ws, { series: "s", story: "n" });
    return await promise;
  } finally {
    conn.dispose();
  }
}

test("continue appends on the retained revision", async () => {
  const { dir, file, check, hooks } = await fixture();
  const { file: handle } = await openChapterForStream({
    writeMode: { kind: "continue-last-chapter", targetChapterNumber: 1, existingContent: "body\n" },
    target: { chapterPath: file, targetNum: 1 },
    storyCtx: { storyDir: dir, rootDir: dir, series: "s", name: "n", correlationId: "more" },
    hookDispatcher: hooks,
    reqFileLog: createLogger("file"),
    encoder: new TextEncoder(),
  });
  assert(handle);
  try {
    await handle.appendFile("more");
  } finally {
    await handle.close();
  }
  await check("body\nmore", "interrupted");
});

test("committed status is readable before cleanup releases private links", async () => {
  const unlink = fs.unlink;
  fs.unlink = async (path) => {
    if (String(path).includes("/.hr-resend-v1/") && String(path).endsWith("/001.md"))
      throw new Error("cleanup blocked");
    return unlink(path);
  };
  try {
    const { marker, check, safePath } = await fixture();
    assertEquals((await fs.stat(marker)).nlink, 2);
    await check("body\n", "interrupted");
    assertEquals((await subscription(safePath)).incompleteReason, "interrupted");
  } finally {
    fs.unlink = unlink;
  }
});

for (const mode of ["edit", "plugin", "delete", "rewind"] as const)
  test(`failed cleanup after ${mode} never labels identical new bytes`, async () => {
    const { dir, file, marker, check, request, plugin, safePath } = await fixture();
    const removed = mode === "delete" || mode === "rewind";
    const ledger = join(dir, "_usage.json");
    await fs.writeFile(
      ledger,
      JSON.stringify([
        {
          chapter: 1,
          promptTokens: 1,
          completionTokens: 2,
          totalTokens: 3,
          model: "m",
          timestamp: "2026-01-01T00:00:00.000Z",
        },
      ]),
    );
    await fs.writeFile(join(dir, "001-state-diff.yaml"), "entries: []");
    await fs.writeFile(join(dir, "current-status.yaml"), "old");
    const unlink = fs.unlink;
    fs.unlink = async (path) => {
      if (path === marker) throw new Error("cleanup blocked");
      return unlink(path);
    };
    try {
      if (mode === "plugin")
        await assertRejects(
          () =>
            plugin(
              { kind: "replace-last-chapter", pluginName: "example", preservedPrefix: "" },
              "body",
            ),
          Error,
          "cleanup blocked",
        );
      else if (mode === "edit")
        assertEquals((await request("n/chapters/1", "PUT", { content: "body\n" })).status, 500);
      else {
        const route = mode === "delete" ? "n/chapters/last" : "n/chapters/after/0";
        assertEquals((await request(route, "DELETE")).status, 500);
        assertEquals(JSON.parse(await fs.readFile(ledger, "utf8")), []);
        assertEquals((await request("n/init", "POST")).status, 500);
        await assertRejects(() => fs.stat(file));
      }
      assert((await fs.stat(marker)).isFile());
      await assertRejects(() => fs.stat(join(dir, "current-status.yaml")));
      if (!removed) await check("body\n");
    } finally {
      fs.unlink = unlink;
    }
    if (removed) {
      assertEquals((await request("n/init", "POST")).status, 201);
      await fs.writeFile(file, "body\n");
    }
    await check("body\n");
    const msg = await subscription(safePath);
    assertEquals([msg.content, msg.incompleteReason], ["body\n", undefined]);
    assertEquals((await request("n/chapters/1", "PUT", { content: "edited" })).status, 200);
    await check("edited");
    await assertRejects(() => fs.stat(marker));
  });

for (const after of [false, true])
  test(`an interrupted binding handoff selects the ${after ? "new" : "old"} revision`, async () => {
    const { file, marker, check, request, plugin, hooks } = await fixture();
    const dispatched: unknown[] = [];
    hooks.register("post-response", async (ctx) => {
      dispatched.push(ctx.content);
    });
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      if (to === (after ? marker : file)) throw new Error("interrupted handoff");
      return rename(from, to);
    };
    try {
      const append = () =>
        plugin(
          { kind: "append-to-existing-chapter", pluginName: "example", appendTag: null },
          "more",
        );
      if (after) assertEquals((await append()).content, "body\n\nmore\n");
      else await assertRejects(append, Error, "interrupted handoff");
    } finally {
      fs.rename = rename;
    }
    const expected = after ? "body\n\nmore\n" : "body\n";
    assertEquals(dispatched, after ? [expected] : []);
    await check(expected, "interrupted");
    assertEquals(
      (await request("n/branch", "POST", { newName: "fork", fromChapter: 1 })).status,
      201,
    );
    await check(expected, "interrupted", "fork");
  });

test("invalid and foreign markers block mutation without touching the chapter", async () => {
  const { file, marker, request } = await fixture();
  for (const invalid of ["malformed", "symlink", "hardlink"]) {
    await fs.unlink(marker);
    if (invalid === "malformed") await fs.writeFile(marker, "{}");
    else if (invalid === "symlink") await fs.symlink(file, marker);
    else await fs.link(file, marker);
    assertEquals((await request("n/chapters/1", "PUT", { content: "changed" })).status, 409);
    assertEquals(await fs.readFile(file, "utf8"), "body\n");
  }
});
