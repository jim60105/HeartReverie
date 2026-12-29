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
import { assert, assertEquals, assertNotEquals, assertRejects } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import {
  DISCARD_DIR,
  discardSetAside,
  recoverAllSetAside,
  recoverSetAside,
  SET_ASIDE_DIR,
  setAsideLastChapter,
} from "../../../writer/lib/chapter-set-aside.ts";
import { ChatError, executeChat, executeContinue } from "../../../writer/lib/chat-shared.ts";
import {
  clearGenerationActive,
  tryMarkGenerationActive,
} from "../../../writer/lib/generation-registry.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createSafePath } from "../../../writer/lib/middleware.ts";
import type { AppConfig, BuildPromptResult } from "../../../writer/types.ts";

type Files = Record<string, string>;

const usage = (chapter: number) => ({
  chapter,
  promptTokens: 1,
  completionTokens: 1,
  totalTokens: 2,
  model: "m",
  timestamp: "2026-01-01T00:00:00.000Z",
});

const STORY: Files = {
  "001.md": "one",
  "001-state.yaml": "state one",
  "002.md": "old two",
  "002-state.yaml": "old state",
  "002-state-diff.yaml": "old diff",
  "current-status.yaml": "old status",
  "init-status.yaml": "init",
  "_usage.json": `${JSON.stringify([usage(1), usage(2)])}\n`,
};

/** The story after the last chapter has been set aside. */
const WITHOUT_LAST = ["001-state.yaml", "001.md", "_resend", "_usage.json", "init-status.yaml"];

async function createStory(files: Files) {
  const playground = await makeTempDir({ prefix: "resend-" });
  const storyDir = join(playground, "s", "n");
  await fs.mkdir(storyDir, { recursive: true });
  await write(storyDir, files);
  return { playground, storyDir };
}

async function write(dir: string, files: Files): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(join(dir, name), content);
  }
}

/**
 * Every file of the story with its content; a directory shows up with the content `null`. A write
 * of the usage records that was cut off leaves a hidden temporary file, which nothing reads.
 */
async function read(dir: string): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {};
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    result[entry.name] = entry.isDirectory()
      ? null
      : await fs.readFile(join(dir, entry.name), "utf8");
  }
  return result;
}

const sse = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const DONE = "data: [DONE]\n\n";
const event = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;
const finish = (finish_reason: string) => event({ choices: [{ delta: {}, finish_reason }] });
/** The same text as {@link sse}, sent by the Responses API. */
const responsesText = (delta: string) => event({ type: "response.output_text.delta", delta });

interface Resend {
  playground: string;
  storyDir: string;
  /** Answer of the provider. */
  respond?: (signal: AbortSignal | undefined) => Response;
  ventoError?: BuildPromptResult["ventoError"];
  onDelta?: (content: string) => void;
  signal?: AbortSignal;
  replaceLastChapter?: boolean;
  apiMode?: AppConfig["LLM_API_MODE"];
  hooks?: HookDispatcher;
  /** Runs while the prompt is built. */
  onPrompt?: () => Promise<void>;
}

/** Runs `executeChat` and returns its result with the files that the prompt builder saw. */
async function resend(options: Resend) {
  const { playground, storyDir, respond = () => new Response(sse("new") + DONE) } = options;
  let seen: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) =>
    respond(init?.signal ?? undefined)) as typeof fetch;
  try {
    const result = await executeChat({
      series: "s",
      name: "n",
      message: "hi",
      template: "t",
      config: {
        ROOT_DIR: "/nonexistent",
        PLAYGROUND_DIR: playground,
        LLM_API_BASE_URL: "https://example.test",
        LLM_API_MODE: options.apiMode ?? "chat-completions",
        llmDefaults: { model: "m" },
      } as unknown as AppConfig,
      safePath: createSafePath(playground),
      hookDispatcher: options.hooks ?? new HookDispatcher(),
      buildPromptFromStory: async () => {
        await options.onPrompt?.();
        seen = (await fs.readdir(storyDir)).sort();
        return {
          messages: [{ role: "user", content: "p" }],
          ventoError: options.ventoError ?? null,
          chapterFiles: [],
          chapters: [],
        } as unknown as BuildPromptResult;
      },
      onDelta: options.onDelta,
      signal: options.signal,
      replaceLastChapter: options.replaceLastChapter ?? true,
    });
    return { result, seen };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const filteredChat = sse("partial") + finish("content_filter");
const filteredResponses =
  responsesText("partial") +
  event({
    type: "response.incomplete",
    response: { incomplete_details: { reason: "content_filter" } },
  });

/** A stream that sends `first` and then waits for the request to be aborted. */
function openEnded(first: string, signal: AbortSignal | undefined): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(first));
        signal?.addEventListener("abort", () => controller.error(signal.reason));
      },
    }),
  );
}

/** A stream that sends `text`, and breaks after the reader has received it. */
function breaksAfter(text: string, onBreak?: () => void): Response {
  let sent = false;
  return new Response(
    new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (!sent) {
            sent = true;
            controller.enqueue(new TextEncoder().encode(text));
            return;
          }
          onBreak?.();
          controller.error(new Error("connection lost"));
        },
      },
      { highWaterMark: 0 },
    ),
  );
}

type FsFunction = (...args: unknown[]) => Promise<unknown>;

/** Runs `run` while one function of the file system goes through `replace`. */
async function withFs<T>(
  name: "open" | "readdir" | "rename" | "rm",
  replace: (original: FsFunction, args: unknown[]) => Promise<unknown>,
  run: () => Promise<T>,
): Promise<T> {
  const original = fs[name] as FsFunction;
  Object.assign(fs, { [name]: (...args: unknown[]) => replace(original, args) });
  try {
    return await run();
  } finally {
    Object.assign(fs, { [name]: original });
  }
}

test("a resend replaces the last chapter when it completes", async (t) => {
  await t.step("the prompt sees the story without the chapter", async () => {
    const story = await createStory(STORY);
    const { result, seen } = await resend(story);
    assertEquals(seen, WITHOUT_LAST);
    assertEquals(result.chapter, 2);
    const after = await read(story.storyDir);
    assertEquals(Object.keys(after).sort(), [
      "001-state.yaml",
      "001.md",
      "002.md",
      "_usage.json",
      "init-status.yaml",
    ]);
    assertEquals(after["001.md"], "one");
    assert(after["002.md"]!.includes("new") && !after["002.md"]!.includes("old"));
    assertEquals(JSON.parse(after["_usage.json"]!), [usage(1)]);
  });

  await t.step("a story without chapters gets its first one", async () => {
    const story = await createStory({});
    assertEquals((await resend(story)).result.chapter, 1);
    assertEquals(Object.keys(await read(story.storyDir)), ["001.md"]);
  });

  const marks: Record<string, Partial<Resend>> = {
    "a finish reason": { respond: () => new Response(sse("new") + finish("stop")) },
    "the token limit": { respond: () => new Response(sse("new") + finish("length")) },
    "response.completed": {
      apiMode: "responses",
      respond: () => new Response(responsesText("new") + event({ type: "response.completed" })),
    },
    "response.incomplete": {
      apiMode: "responses",
      respond: () =>
        new Response(
          responsesText("new") +
            event({
              type: "response.incomplete",
              response: { incomplete_details: { reason: "max_output_tokens" } },
            }),
        ),
    },
    "a mark before the connection is lost": { respond: () => breaksAfter(sse("new") + DONE) },
  };
  for (const [mark, options] of Object.entries(marks)) {
    await t.step(`the answer ends with ${mark}`, async () => {
      const story = await createStory(STORY);
      await resend({ ...story, ...options });
      const after = await read(story.storyDir);
      assert(after["002.md"]!.includes("new"));
      assert(!(SET_ASIDE_DIR in after));
    });
  }

  await t.step("nothing is replaced, so an answer without a final mark stays", async () => {
    const respond = () => new Response(sse("new"));
    const empty = await createStory({});
    assertEquals((await resend({ ...empty, respond })).result.chapter, 1);
    const story = await createStory(STORY);
    await resend({ ...story, respond, replaceLastChapter: false });
  });

  await t.step("a stop after the final mark comes too late", async () => {
    const story = await createStory(STORY);
    const abort = new AbortController();
    const respond = () => breaksAfter(sse("new") + DONE, () => abort.abort());
    assertEquals((await resend({ ...story, respond, signal: abort.signal })).result.chapter, 2);
    assert(abort.signal.aborted);
    assert((await read(story.storyDir))["002.md"]!.includes("new"));
  });
});

test("a resend that does not complete leaves the story as it was", async (t) => {
  const cases: Record<string, (abort: AbortController) => Partial<Resend>> = {
    "the provider refuses the request": () => ({
      respond: () => new Response("no", { status: 500 }),
    }),
    "the template fails": () => ({
      ventoError: { type: "vento-error" } as unknown as BuildPromptResult["ventoError"],
    }),
    "the answer breaks off after some text": () => ({
      respond: () =>
        new Response(`${sse("partial")}data: {"error":{"message":"overloaded"}}\n\n${DONE}`),
    }),
    "the answer ends without a mark of its end": () => ({
      respond: () => new Response(sse("partial")),
    }),
    "every chunk has an empty finish reason": () => ({
      respond: () => new Response(sse("partial") + finish("")),
    }),
    "the connection is lost": () => ({ respond: () => breaksAfter(sse("partial")) }),
    "the Responses API sends no final event": () => ({
      apiMode: "responses",
      respond: () => new Response(responsesText("partial")),
    }),
    "the answer is empty": () => ({ respond: () => new Response(DONE) }),
    "the user aborts after some text": (abort) => ({
      respond: (signal) => openEnded(sse("partial"), signal),
      onDelta: () => abort.abort(),
      signal: abort.signal,
    }),
  };
  for (const [reason, options] of Object.entries(cases)) {
    await t.step(reason, async () => {
      const story = await createStory(STORY);
      await assertRejects(() => resend({ ...story, ...options(new AbortController()) }));
      assertEquals(await read(story.storyDir), STORY);
      // The lock is free again.
      assertEquals((await resend(story)).result.chapter, 2);
    });
  }

  const filtered: Record<string, (abort: AbortController) => Partial<Resend>> = {
    "Chat Completions": () => ({ respond: () => new Response(filteredChat) }),
    "Chat Completions with [DONE]": () => ({ respond: () => new Response(filteredChat + DONE) }),
    "Responses API": () => ({
      apiMode: "responses",
      respond: () => new Response(filteredResponses),
    }),
    "Responses API with [DONE]": () => ({
      apiMode: "responses",
      respond: () => new Response(filteredResponses + DONE),
    }),
    "no text at all": () => ({ respond: () => new Response(finish("content_filter") + DONE) }),
    "a lost connection afterwards": () => ({ respond: () => breaksAfter(filteredChat) }),
    "a stop afterwards": (abort) => ({
      respond: () => breaksAfter(filteredChat + DONE, () => abort.abort()),
      signal: abort.signal,
    }),
  };
  for (const [kind, options] of Object.entries(filtered)) {
    await t.step(`the content filter cuts the answer off: ${kind}`, async () => {
      const story = await createStory(STORY);
      const err = await assertRejects(
        () => resend({ ...story, ...options(new AbortController()) }),
        ChatError,
        "content filter",
      );
      assertEquals([err.code, err.httpStatus], ["llm-stream", 502]);
      assertEquals(await read(story.storyDir), STORY);
    });
  }

  await t.step("a message keeps an answer that the content filter cuts off", async () => {
    const answers = [
      ["chat-completions", filteredChat],
      ["responses", filteredResponses],
    ] as const;
    for (const [apiMode, text] of answers) {
      for (const replaceLastChapter of [false, true]) {
        const story = await createStory({}); // Without a chapter, a resend is a message as well.
        const respond = () => new Response(text);
        await resend({ ...story, apiMode, respond, replaceLastChapter });
        assert((await read(story.storyDir))["001.md"]!.includes("partial"));
      }
    }
  });

  await t.step("the new file cannot be saved completely", async () => {
    const story = await createStory(STORY);
    const failingSync = async (original: FsFunction, args: unknown[]) => {
      const file = await original.apply(fs, args);
      const sync = () => Promise.reject(new Error("quota exceeded"));
      return Object.assign(file as object, { sync });
    };
    await withFs("open", failingSync, () => assertRejects(() => resend(story)));
    assertEquals(await read(story.storyDir), STORY);
  });

  await t.step("the new version cannot be made final", async () => {
    const story = await createStory(STORY);
    const failingDiscard = async (original: FsFunction, args: unknown[]) => {
      if (String(args[1]).endsWith(DISCARD_DIR)) throw new Error("denied");
      return await original.apply(fs, args);
    };
    await withFs("rename", failingDiscard, () => assertRejects(() => resend(story)));
    assertEquals(await read(story.storyDir), STORY);
  });

  await t.step("the old chapter cannot be set aside", async () => {
    const story = await createStory(STORY);
    const failingMove = async (original: FsFunction, args: unknown[]) => {
      if (String(args[1]).endsWith(join(SET_ASIDE_DIR, "002.md"))) throw new Error("denied");
      return await original.apply(fs, args);
    };
    const respond = (): Response => {
      throw new Error("no request may be sent");
    };
    await withFs("rename", failingMove, () =>
      assertRejects(() => resend({ ...story, respond }), Error, "denied"),
    );
    assertEquals(await read(story.storyDir), STORY);
  });

  await t.step("the chapter comes back with the next request when restoring fails", async () => {
    const story = await createStory(STORY);
    const failingRestore = async (original: FsFunction, args: unknown[]) => {
      if (String(args[0]).endsWith(join(SET_ASIDE_DIR, "002.md"))) throw new Error("denied");
      return await original.apply(fs, args);
    };
    const respond = () => new Response(sse("partial"));
    const err = await withFs("rename", failingRestore, () =>
      assertRejects(() => resend({ ...story, respond }), ChatError),
    );
    assertEquals(err.code, "llm-stream");
    assert(SET_ASIDE_DIR in (await read(story.storyDir)));
    await assertRejects(() => resend({ ...story, respond }));
    assertEquals(await read(story.storyDir), STORY);
  });

  await t.step("a stop after the answer is complete comes too late", async () => {
    const story = await createStory(STORY);
    const abort = new AbortController();
    const hooks = new HookDispatcher();
    hooks.register("post-response", async () => abort.abort());
    assertEquals((await resend({ ...story, hooks, signal: abort.signal })).result.chapter, 2);
    assert(!(await read(story.storyDir))["002.md"]!.includes("old"));
  });

  await t.step("another request builds its prompt", async () => {
    const story = await createStory(STORY);
    let refused: unknown;
    const { result } = await resend({
      ...story,
      replaceLastChapter: false,
      onPrompt: async () => {
        refused = await assertRejects(() => resend(story), ChatError);
      },
    });
    assertEquals((refused as ChatError).code, "concurrent");
    assertEquals(result.chapter, 1); // The prompt builder of this test reports no chapters.
  });

  await t.step("another generation is running", async () => {
    const story = await createStory(STORY);
    assert(tryMarkGenerationActive("s", "n"));
    try {
      const err = await assertRejects(() => resend(story), ChatError);
      assertEquals(err.code, "concurrent");
    } finally {
      clearGenerationActive("s", "n");
    }
    assertEquals(await read(story.storyDir), STORY);
  });
});

test("an interrupted resend is recovered", async (t) => {
  const replacement: Files = {
    "002.md": "partial",
    "002-state.yaml": "new state",
    "002-state-diff.yaml": "new diff",
    "current-status.yaml": "new status",
    "_usage.json": JSON.stringify([usage(1), { ...usage(2), model: "new" }]),
  };
  const stories: Record<string, Files> = {
    "with all companion files": STORY,
    "with a chapter only": { "001.md": "one", "002.md": "old two" },
    "with an unpadded chapter name": { "1.md": "one", "2.md": "old two" },
    "with two files for the chapter": { "1.md": "one", "2.md": "imported", "002.md": "old two" },
  };

  /** Lets every change of the file system fail from the `n`-th on, as if the process were gone. */
  async function dyingAt(n: number, run: () => Promise<unknown>): Promise<boolean> {
    let calls = 0;
    const originals = { rename: fs.rename, rm: fs.rm, mkdir: fs.mkdir, copyFile: fs.copyFile };
    const names = Object.keys(originals) as (keyof typeof originals)[];
    for (const name of names) {
      const original = originals[name] as (...args: unknown[]) => Promise<unknown>;
      Object.assign(fs, {
        [name]: async (...args: unknown[]) => {
          if (++calls > n) throw new Error("the process is gone");
          return await original.apply(fs, args);
        },
      });
    }
    try {
      await run();
    } catch {
      // Expected as long as `n` is smaller than the number of steps.
    } finally {
      Object.assign(fs, originals);
    }
    return calls > n;
  }

  for (const [kind, files] of Object.entries(stories)) {
    await t.step(`at any point before the replacement is final, ${kind}`, async () => {
      let interrupted = true;
      let n = 0;
      for (; interrupted; n++) {
        const { playground, storyDir } = await createStory(files);
        interrupted = await dyingAt(n, async () => {
          await setAsideLastChapter(storyDir);
          await write(storyDir, replacement);
          await recoverSetAside(storyDir);
        });
        await recoverAllSetAside(playground);
        const after = await read(storyDir);
        // Without a usage file nothing is known about the old chapter.
        if (!("_usage.json" in files) && "_usage.json" in after) {
          assertEquals(JSON.parse(after["_usage.json"]!), [usage(1)]);
          delete after["_usage.json"];
        }
        assertEquals(after, files, `interrupted at step ${n}`);
      }
      assert(n > 5);
    });
  }

  await t.step("a final replacement stays", async () => {
    let interrupted = true;
    for (let n = 1; interrupted; n++) {
      const { playground, storyDir } = await createStory(STORY);
      await setAsideLastChapter(storyDir);
      await write(storyDir, replacement);
      interrupted = await dyingAt(n, () => discardSetAside(storyDir));
      await recoverAllSetAside(playground);
      const after = await read(storyDir);
      assertEquals(after, { ...STORY, ...replacement });
    }
  });

  await t.step("a story that cannot be recovered does not stop the others", async () => {
    const { playground, storyDir } = await createStory(STORY);
    const broken = join(playground, "a", "broken");
    await fs.mkdir(join(broken, SET_ASIDE_DIR, "001.md"), { recursive: true });
    await fs.writeFile(join(broken, SET_ASIDE_DIR, "002.md"), "x");
    await fs.mkdir(join(broken, "002.md", "in-the-way"), { recursive: true });
    await setAsideLastChapter(storyDir);
    await recoverAllSetAside(playground);
    assertEquals(await read(storyDir), STORY);
  });

  await t.step("a directory that cannot be read does not stop the others", async () => {
    const { playground, storyDir } = await createStory(STORY);
    for (const name of ["lost+found", "private"]) await fs.mkdir(join(playground, name));
    await setAsideLastChapter(storyDir);
    const listed: string[] = [];
    const denied = async (original: FsFunction, args: unknown[]) => {
      listed.push(String(args[0]));
      if (/lost\+found|private/.test(String(args[0]))) {
        throw Object.assign(new Error("denied"), { code: "EACCES" });
      }
      return await original.apply(fs, args);
    };
    await withFs("readdir", denied, () => recoverAllSetAside(playground));
    assertEquals(await read(storyDir), STORY);
    assert(listed.includes(join(playground, "private")));
    assert(!listed.includes(join(playground, "lost+found")));
  });

  await t.step("a replaced chapter that cannot be deleted does not block messages", async () => {
    const story = await createStory({ ...STORY });
    await fs.mkdir(join(story.storyDir, DISCARD_DIR));
    const failingDelete = async (original: FsFunction, args: unknown[]) => {
      if (String(args[0]).endsWith(DISCARD_DIR)) throw new Error("denied");
      return await original.apply(fs, args);
    };
    await withFs("rm", failingDelete, async () => {
      await resend({ ...story, replaceLastChapter: false });
      // A resend could not become final, so it ends before it asks the provider.
      const respond = (): Response => {
        throw new Error("no request may be sent");
      };
      await assertRejects(() => resend({ ...story, respond }), Error, "denied");
    });
  });

  await t.step("the next message or continue request recovers it first", async () => {
    const story = await createStory(STORY);
    await setAsideLastChapter(story.storyDir);
    const { seen } = await resend({ ...story, replaceLastChapter: false });
    assertEquals(seen, Object.keys(STORY).sort());

    const other = await createStory(STORY);
    await setAsideLastChapter(other.storyDir);
    assertNotEquals(await read(other.storyDir), STORY);
    let content = "";
    let refused: unknown;
    await assertRejects(() =>
      executeContinue({
        series: "s",
        name: "n",
        template: "t",
        config: { llmDefaults: { model: "m" } } as unknown as AppConfig,
        safePath: createSafePath(other.playground),
        hookDispatcher: new HookDispatcher(),
        buildContinuePromptFromStory: async () => {
          content = await fs.readFile(join(other.storyDir, "002.md"), "utf8");
          refused = await assertRejects(() => resend(other), ChatError);
          throw new Error("enough");
        },
      }),
    );
    assertEquals(content, "old two");
    assertEquals((refused as ChatError).code, "concurrent");
  });
});
