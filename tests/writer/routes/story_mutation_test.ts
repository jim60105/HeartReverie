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
import type { WSContext } from "@hono/hono/ws";
import { assert, assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { recoverAllSetAside, setAsideLastChapter } from "../../../writer/lib/chapter-set-aside.ts";
import {
  clearGenerationActive,
  isGenerationActive,
  tryMarkGenerationActive,
} from "../../../writer/lib/generation-registry.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createStoryEngine } from "../../../writer/lib/story.ts";
import { createTemplateEngine } from "../../../writer/lib/template.ts";
import { WsConnection } from "../../../writer/routes/ws-connection.ts";
import type { AppConfig, AppDeps } from "../../../writer/types.ts";

const story = "/api/stories/s/book";
const action = "/api/plugins/tester/run-prompt";
const passage = "/api/lore/story/s/book/group/note.md";
const loreBody = { content: "new lore", frontmatter: {} };
const template = { templatePath: "lore:story:s:book:group/note.md", source: "new template" };
const branch = { fromChapter: 1, newName: "fork" };
const message = { message: "hello" };
const prompt = { series: "s", name: "book", promptFile: "action.md" };
const modes = [{}, { append: true }, { insert: true }, { replace: true }];

/** Record files without following links, including private journal evidence and empty parents. */
async function snapshot(root: string) {
  const files: Record<string, string | null> = {};
  async function visit(dir: string) {
    for (const item of await fs.readdir(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) {
        files[path] = null;
        await visit(path);
      } else
        files[path] = item.isSymbolicLink()
          ? await fs.readlink(path)
          : (await fs.readFile(path)).toString("base64");
    }
  }
  await visit(root);
  return files;
}

/** Exercise the real HTTP handlers and authenticated WS dispatcher over disposable storage. */
async function fixture() {
  const root = await makeTempDir();
  const home = join(root, "s", "book");
  await fs.mkdir(home, { recursive: true });
  await fs.writeFile(join(home, "001.md"), "original");
  const dir = join(root, "_plugins", "tester");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    join(dir, "plugin.json"),
    JSON.stringify({ name: "tester", displayName: "Tester", version: "1.0.0" }),
  );
  await fs.writeFile(join(dir, "action.md"), '{{ message "user" }}go{{ /message }}');
  const safePath = createSafePath(root);
  const hookDispatcher = new HookDispatcher();
  const pluginManager = new PluginManager(join(root, "_plugins"), undefined, hookDispatcher, root);
  await pluginManager.init();
  const templateEngine = createTemplateEngine(pluginManager);
  const deps: AppDeps = {
    config: {
      PLAYGROUND_DIR: root,
      ROOT_DIR: root,
      READER_DIR: root,
      PROMPT_FILE: join(import.meta.dirname, "../../fixtures/prompt.md"),
      LLM_API_BASE_URL: "https://example.test",
      LLM_API_MODE: "chat-completions",
      llmDefaults: { model: "m" },
    } as AppConfig,
    safePath,
    verifyPassphrase,
    pluginManager,
    hookDispatcher,
    templateEngine,
    ...createStoryEngine(
      pluginManager,
      safePath,
      templateEngine.renderSystemPrompt,
      hookDispatcher,
    ),
  };
  const app = createApp(deps);
  const http = async (method: string, path: string, body?: unknown) =>
    await app.request(path, {
      method,
      headers: { "X-Passphrase": "test-pass", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  async function ws(message: Record<string, unknown>) {
    const conn = new WsConnection(deps);
    const replies: Record<string, unknown>[] = [];
    const socket = {
      readyState: 1,
      send: (data: string) => replies.push(JSON.parse(data)),
    } as unknown as WSContext;
    const send = (data: unknown) =>
      conn.onMessage(socket, new MessageEvent("message", { data: JSON.stringify(data) }));
    try {
      await send({ type: "auth", passphrase: "test-pass" });
      assertEquals(replies.shift()?.type, "auth:ok");
      await send(message);
      return replies;
    } finally {
      conn.dispose();
    }
  }
  return { root, home, http, ws, hookDispatcher };
}

/** Keep provider requests local even if admission regresses. */
function scenario(name: string, run: (f: Awaited<ReturnType<typeof fixture>>) => Promise<void>) {
  test(name, async () => {
    const pass = process.env.PASSPHRASE;
    const readOnly = process.env.HEARTREVERIE_READER_ONLY;
    const fetch = globalThis.fetch;
    let calls = 0;
    process.env.PASSPHRASE = "test-pass";
    delete process.env.HEARTREVERIE_READER_ONLY;
    globalThis.fetch = (async (_url: string | URL | Request) => {
      calls++;
      return new Response('data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n\n');
    }) as typeof globalThis.fetch;
    try {
      const f = await fixture();
      const hooks: string[] = [];
      for (const stage of ["prompt-assembly", "pre-write", "post-response"] as const) {
        f.hookDispatcher.register(stage, async () => {
          hooks.push(stage);
        });
      }
      await run(f);
      assertEquals(calls, 0);
      assertEquals(hooks, []);
      for (const key of ["book", "fork", "other"]) assert(!isGenerationActive("s", key));
    } finally {
      globalThis.fetch = fetch;
      if (pass === undefined) delete process.env.PASSPHRASE;
      else process.env.PASSPHRASE = pass;
      if (readOnly === undefined) delete process.env.HEARTREVERIE_READER_ONLY;
      else process.env.HEARTREVERIE_READER_ONLY = readOnly;
    }
  });
}

scenario(
  "unresolved rollback blocks every mutation until an edit can restore the original",
  async ({ root, home, http, ws }) => {
    await fs.writeFile(join(home, "002.md"), "old ending");
    await setAsideLastChapter(root, "s", "book");
    const obstruction = join(home, "002.md");
    await fs.writeFile(obstruction, "unowned");
    const before = await snapshot(root);
    await recoverAllSetAside(root);
    const requests: [string, string, unknown?][] = [
      ["PUT", `${story}/chapters/2`, { content: "changed" }],
      ["POST", `${story}/init`],
      ["DELETE", `${story}/chapters/last`],
      ["DELETE", `${story}/chapters/after/0`],
      ["POST", `${story}/branch`, branch],
      ["PUT", "/api/s/book/config", { temperature: 0.1 }],
      ["PUT", passage, loreBody],
      ["DELETE", passage],
      ["PUT", "/api/templates", template],
      ["POST", `${story}/chat`, message],
      ["POST", `${story}/chat/resend`, message],
      ["POST", `${story}/chat/continue`],
    ];
    for (const mode of modes) requests.push(["POST", action, { ...prompt, ...mode }]);
    for (const [method, url, body] of requests) {
      const res = await http(method, url, body);
      assertEquals(res.status, 409, url);
      assertEquals((await res.json()).detail, "Story recovery required", url);
      assert(!isGenerationActive("s", "book"));
    }
    for (const type of ["chat:send", "chat:resend", "chat:continue"]) {
      assertEquals(await ws({ type, id: type, series: "s", story: "book", ...message }), [
        { type: "chat:error", id: type, detail: "Story recovery required" },
      ]);
    }
    for (const mode of modes) {
      const correlationId = crypto.randomUUID();
      const [reply] = await ws({
        type: "plugin-action:run",
        correlationId,
        pluginName: "tester",
        ...prompt,
        ...mode,
      });
      assertEquals(
        [
          reply?.type,
          reply?.correlationId,
          (reply?.problem as { status: number } | undefined)?.status,
        ],
        ["plugin-action:error", correlationId, 409],
      );
    }
    assertEquals(await snapshot(root), before);
    await fs.rm(obstruction);
    const edited = await http("PUT", `${story}/chapters/2`, { content: "edit after recovery" });
    assertEquals(edited.status, 200);
    await recoverAllSetAside(root);
    assertEquals(await fs.readFile(obstruction, "utf8"), "edit after recovery");
  },
);

scenario(
  "reader-only and read requests never replay a pending transaction",
  async ({ root, home, http, ws }) => {
    await setAsideLastChapter(root, "s", "book");
    const before = await snapshot(root);
    assertEquals((await http("GET", `${story}/chapters`)).status, 200);
    process.env.HEARTREVERIE_READER_ONLY = "1";
    assertEquals((await http("POST", `${story}/init`)).status, 403);
    assertEquals((await http("POST", action, prompt)).status, 403);
    const [reply] = await ws({
      type: "chat:resend",
      id: "read",
      series: "s",
      story: "book",
      ...message,
    });
    assertEquals([reply?.type, reply?.id], ["chat:error", "read"]);
    assertEquals(await snapshot(root), before);
    assertEquals(await fs.readdir(home), []);
  },
);

scenario(
  "branch holds both stories through copy while unrelated writes progress",
  async ({ root, home, http }) => {
    await fs.writeFile(join(home, "001-state.yaml"), "state");
    const copied = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const copy = fs.copyFile;
    const pause = stub(fs, "copyFile", async (...args) => {
      if (args[0] === join(home, "001-state.yaml")) {
        copied.resolve();
        await resume.promise;
      }
      return await copy(...args);
    });
    const running = http("POST", `${story}/branch`, branch);
    try {
      await Promise.race([
        copied.promise,
        running.then(() => {
          throw new Error("copy ended before pause");
        }),
      ]);
      assertEquals((await http("PUT", `${story}/chapters/1`, { content: "lost" })).status, 409);
      assertEquals((await http("POST", "/api/stories/s/fork/init")).status, 409);
      assertEquals((await http("POST", "/api/stories/s/other/init")).status, 201);
      assertEquals((await http("POST", "/api/stories/s/other/branch", branch)).status, 409);
      assert(!isGenerationActive("s", "other"));
      assert(isGenerationActive("s", "fork"));
      for (const scope of ["global", "series/s"]) {
        assertEquals((await http("PUT", `/api/lore/${scope}/note.md`, loreBody)).status, 201);
        assertEquals(
          (
            await http("PUT", "/api/templates", {
              ...template,
              templatePath: `lore:${scope.replace("/", ":")}:note.md`,
            })
          ).status,
          200,
        );
      }
      assertEquals(
        (await http("PUT", "/api/lore/story/s/fresh/group/note.md", loreBody)).status,
        201,
      );
      assertEquals(
        (
          await http("PUT", "/api/templates", {
            ...template,
            templatePath: "lore:story:s:new:group/note.md",
          })
        ).status,
        200,
      );
    } finally {
      resume.resolve();
      pause.restore();
      await running;
    }
    assertEquals((await running).status, 201);
    assertEquals(await fs.readFile(join(root, "s/fork/001.md"), "utf8"), "original");
  },
);

scenario("a busy source or orphaned destination never starts a branch", async ({ root, http }) => {
  assert(tryMarkGenerationActive("s", "book"));
  try {
    assertEquals((await http("POST", `${story}/branch`, branch)).status, 409);
    assert(isGenerationActive("s", "book"));
    assertEquals(await fs.readdir(join(root, "s")), ["book"]);
  } finally {
    clearGenerationActive("s", "book");
  }
  const fork = join(root, "s/fork");
  await fs.mkdir(fork);
  await fs.writeFile(join(fork, "001.md"), "lost");
  await setAsideLastChapter(root, "s", "fork");
  await fs.rmdir(fork);
  const before = await snapshot(root);
  assertEquals((await http("POST", `${story}/branch`, branch)).status, 409);
  assertEquals(await snapshot(root), before);
});

scenario(
  "a failed copy removes its own partial branch and releases both keys",
  async ({ root, home, http }) => {
    await fs.writeFile(join(home, "001-state.yaml"), "cache");
    const copy = fs.copyFile;
    const fail = stub(fs, "copyFile", async (...args) => {
      if (String(args[0]) === join(home, "001-state.yaml")) throw new Error("copy failed");
      return await copy(...args);
    });
    const before = await snapshot(root);
    try {
      assertEquals((await http("POST", `${story}/branch`, branch)).status, 500);
    } finally {
      fail.restore();
    }
    assertEquals(await snapshot(root), before);
    assertEquals((await http("POST", `${story}/branch`, branch)).status, 201);
  },
);

scenario(
  "branch and rewind use the listed filename even without zero padding",
  async ({ root, home, http }) => {
    await fs.writeFile(join(home, "9.md"), "ending");
    assertEquals(
      (await http("POST", `${story}/branch`, { ...branch, fromChapter: 9 })).status,
      201,
    );
    assertEquals(await fs.readFile(join(root, "s/fork/9.md"), "utf8"), "ending");
    const fork = "/api/stories/s/fork/chapters/9";
    assertEquals((await (await http("GET", fork)).json()).content, "ending");
    assertEquals((await http("PUT", fork, { content: "edited" })).status, 200);
    assertEquals(await fs.readFile(join(root, "s/fork/9.md"), "utf8"), "edited");
    assertEquals((await http("DELETE", `${story}/chapters/after/1`)).status, 200);
    assertEquals(await fs.readdir(home), ["001.md"]);
    await fs.rename(join(home, "001.md"), join(home, "1.md"));
    assertEquals((await http("POST", `${story}/init`)).status, 200);
    assertEquals(await fs.readdir(home), ["1.md"]);
    assertEquals(await fs.readFile(join(home, "1.md"), "utf8"), "original");
  },
);
scenario(
  "a linked parent, history, companion, backup or leaf cannot redirect a mutation",
  async ({ root, home, http, ws }) => {
    const other = join(root, "s/other");
    await fs.mkdir(other);
    const target = join(other, "001.md");
    await fs.writeFile(target, "untouched");
    assert(tryMarkGenerationActive("s", "other"));
    try {
      const refuse = async (method: string, url: string, body?: unknown) => {
        const before = await snapshot(root);
        assertEquals((await http(method, url, body)).status, 409, url);
        assertEquals(await snapshot(root), before);
        assert(isGenerationActive("s", "other"));
        assert(!isGenerationActive("s", "book"));
      };
      for (const [scope, base] of [
        ["global", root],
        ["series/s", join(root, "s")],
      ] as const) {
        const dir = join(base, "_lore");
        await fs.mkdir(dir, { recursive: true });
        await fs.symlink(other, join(dir, "group"));
        await fs.symlink(target, join(dir, "alias.md"));
        await fs.writeFile(join(dir, "draft.md"), "draft");
        await fs.symlink(target, join(dir, "draft.md.bak"));
        const before = await snapshot(root);
        for (const path of ["group/001.md", "alias.md"]) {
          const url = `/api/lore/${scope}/${path}`;
          assertEquals((await http("PUT", url, loreBody)).status, 400);
          assertEquals((await http("DELETE", url)).status, 400);
        }
        const prefix = `lore:${scope.replace("/", ":")}:`;
        assertEquals(
          (
            await http("PUT", "/api/templates", {
              ...template,
              templatePath: prefix + "group/new/note.md",
            })
          ).status,
          400,
        );
        const conflict = await http("PUT", "/api/templates", {
          ...template,
          templatePath: prefix + "draft.md",
        });
        assertEquals([conflict.status, (await conflict.json()).status], [409, 409]);
        assertEquals(await snapshot(root), before);
        assert(isGenerationActive("s", "other"));
      }
      await fs.symlink(other, join(root, "s/alias"));
      await refuse("POST", "/api/stories/s/alias/init");
      await fs.symlink(join(root, "s"), join(root, "alias"));
      await refuse("PUT", "/api/alias/other/config", {});
      const lore = join(home, "_lore");
      await fs.mkdir(lore);
      const group = join(lore, "group");
      await fs.symlink(other, group);
      await refuse("PUT", passage, loreBody);
      await refuse("DELETE", passage);
      await refuse("PUT", "/api/templates", template);
      await refuse("POST", `${story}/branch`, branch);
      await fs.unlink(group);
      await fs.mkdir(group);
      const note = join(group, "note.md");
      await fs.link(target, note);
      await refuse("PUT", passage, loreBody);
      await refuse("DELETE", passage);
      await fs.unlink(note);
      await fs.writeFile(note, "draft");
      await fs.symlink(target, note + ".bak");
      await refuse("PUT", "/api/templates", template);
      await fs.symlink(target, join(home, "_config.json"));
      await refuse("PUT", "/api/s/book/config", { model: "new" });
      await fs.unlink(join(home, "_config.json"));
      await fs.symlink(join(other, "missing"), join(home, "001-state.yaml"));
      await refuse("PUT", `${story}/chapters/1`, { content: "bad" });
      await refuse("DELETE", `${story}/chapters/last`);
      await refuse("DELETE", `${story}/chapters/after/0`);
      await fs.unlink(join(home, "001-state.yaml"));
      await fs.link(target, join(home, "_usage.json"));
      await refuse("POST", `${story}/chat`, message);
      await fs.unlink(join(home, "_usage.json"));
      await fs.unlink(join(home, "001.md"));
      await fs.symlink(target, join(home, "001.md"));
      await refuse("POST", `${story}/init`);
      for (const mode of modes) await refuse("POST", action, { ...prompt, ...mode });
      for (const suffix of ["", "/continue", "/resend"])
        await refuse("POST", `${story}/chat${suffix}`, message);
      await fs.writeFile(join(home, "9.md"), "safe last");
      await refuse("POST", `${story}/chat/resend`, message);
      const [reply] = await ws({
        type: "chat:send",
        id: "linked",
        series: "s",
        story: "book",
        ...message,
      });
      assertEquals(
        [reply?.type, reply?.id, reply?.detail],
        ["chat:error", "linked", "Story recovery required"],
      );
      assertEquals(await fs.readFile(target, "utf8"), "untouched");
    } finally {
      clearGenerationActive("s", "other");
    }
  },
);
