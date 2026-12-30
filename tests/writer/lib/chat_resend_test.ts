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
  RecoveryConflict,
  recoverAllSetAside,
  recoverSetAside,
  setAsideLastChapter,
} from "../../../writer/lib/chapter-set-aside.ts";
import { randomUUID } from "node:crypto";
import {
  authority,
  createFile,
  directory,
  inspect,
  makePrivateDir,
  publish,
} from "../../../writer/lib/resend-journal.ts";
import { readChapterContent } from "../../../writer/lib/story-chapter-io.ts";
import { ChatError, executeChat, executeContinue } from "../../../writer/lib/chat-shared.ts";
import { ChatAbortError } from "../../../writer/lib/chat-types.ts";
import {
  clearGenerationActive,
  tryMarkGenerationActive,
} from "../../../writer/lib/generation-registry.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createSafePath } from "../../../writer/lib/middleware.ts";
import type { AppConfig, BuildPromptResult } from "../../../writer/types.ts";

import { createStoryEngine } from "../../../writer/lib/story.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createTemplateEngine } from "../../../writer/lib/template.ts";
import type { BuildPromptFn, ChatMessage } from "../../../writer/types.ts";
type Files = Record<string, string>;
type Story = { playground: string; storyDir: string };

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

const STATUS = "current-status.yaml";
const { [STATUS]: _status, ...STORY_WITHOUT_STATUS } = STORY;

/** The story after the last chapter has been set aside. */
const WITHOUT_LAST = ["001-state.yaml", "001.md", "_usage.json", "init-status.yaml"];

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

/** Publish the status like a plugin: complete a separate file, then rename it over the old one. */
async function publishStatus({ playground, storyDir }: Story, content: string): Promise<void> {
  const temp = join(playground, randomUUID());
  await fs.writeFile(temp, content);
  await fs.rename(temp, join(storyDir, STATUS));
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
  template?: string;
  build?: BuildPromptFn;
  onMessages?: (messages: ChatMessage[]) => void;
}

/** Runs `executeChat` and returns its result with the files that the prompt builder saw. */
async function resend(options: Resend) {
  const { playground, storyDir, respond = () => new Response(sse("new") + DONE) } = options;
  let seen: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    options.onMessages?.(JSON.parse(String(init?.body)).messages);
    return respond(init?.signal ?? undefined);
  }) as typeof fetch;
  try {
    const result = await executeChat({
      series: "s",
      name: "n",
      message: "hi",
      template: options.template ?? "t",
      config: {
        ROOT_DIR: "/nonexistent",
        PLAYGROUND_DIR: playground,
        LLM_API_BASE_URL: "https://example.test",
        LLM_API_MODE: options.apiMode ?? "chat-completions",
        llmDefaults: { model: "m" },
      } as unknown as AppConfig,
      safePath: createSafePath(playground),
      hookDispatcher: options.hooks ?? new HookDispatcher(),
      buildPromptFromStory:
        options.build ??
        (async () => {
          await options.onPrompt?.();
          seen = (await fs.readdir(storyDir)).sort();
          return {
            messages: [{ role: "user", content: "p" }],
            ventoError: options.ventoError ?? null,
            chapterFiles: [],
            chapters: [],
          } as unknown as BuildPromptResult;
        }),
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
  name: "open" | "readdir" | "rename" | "link" | "unlink",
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

test("a resend renders, streams and accounts for the original chapter number", async (t) => {
  for (const ending of ["replace this ending", ""]) {
    await t.step(ending ? "gap after an empty predecessor" : "empty highest chapter", async () => {
      const story = await createStory({ "001.md": "beginning", "004.md": "", "009.md": ending });
      const plugins = join(story.playground, "_plugins");
      const dir = join(plugins, "number");
      await fs.mkdir(dir, { recursive: true });
      await write(dir, {
        "plugin.json": JSON.stringify({
          name: "number",
          displayName: "Number",
          version: "1.0.0",
          backendModule: "provider.js",
          promptFragments: [{ file: "fragment.md", variable: "fragment" }],
        }),
        "fragment.md": "chapter={{ chapter_number }}",
        "provider.js": `export function getDynamicVariables(ctx) {
          return { dynamic: [ctx.chapterNumber, ctx.chapterCount, ctx.previousContent, ctx.isFirstRound].join(":") };
        }`,
      });
      const hooks = new HookDispatcher();
      const observations: [string, unknown][] = [];
      for (const stage of [
        "prompt-assembly",
        "pre-write",
        "response-stream",
        "post-response",
      ] as const) {
        hooks.register(stage, async (context) => {
          observations.push([stage, context.chapterNumber]);
        });
      }
      const manager = new PluginManager(plugins, undefined, hooks, story.playground);
      await manager.init();
      const engine = createStoryEngine(
        manager,
        createSafePath(story.playground),
        createTemplateEngine(manager).renderSystemPrompt,
        hooks,
      );
      let sent: ChatMessage[] = [];
      const { result } = await resend({
        ...story,
        hooks,
        build: engine.buildPromptFromStory,
        template:
          '{{ message "user" }}{{ fragment }}|{{ dynamic }}|{{ previous_context }}{{ /message }}',
        onMessages: (messages) => {
          sent = messages;
        },
        respond: () =>
          new Response(
            sse("new ending") +
              event({
                choices: [],
                usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
              }) +
              DONE,
          ),
      });
      assertEquals(sent, [{ role: "user", content: "chapter=9|9:2:beginning:false|beginning" }]);
      assertEquals(observations, [
        ["prompt-assembly", 9],
        ["pre-write", 9],
        ["response-stream", 9],
        ["post-response", 9],
      ]);
      assertEquals([result.chapter, result.usage?.chapter], [9, 9]);
      const files = await read(story.storyDir);
      assertEquals(
        JSON.parse(files["_usage.json"]!).map((row: { chapter: number }) => row.chapter),
        [9],
      );
      delete files["_usage.json"];
      assertEquals(files, { "001.md": "beginning", "004.md": "", "009.md": "new ending" });
    });
  }
});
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

  await t.step("the prompt sees every usage record except the one being replaced", async () => {
    const story = await createStory({
      ...STORY,
      "_usage.json": JSON.stringify([usage(2), usage(4), usage(1), usage(2)]),
    });
    const ledger = join(story.storyDir, "_usage.json");
    const check = async () =>
      assertEquals(JSON.parse(await fs.readFile(ledger, "utf8")), [usage(4), usage(1)]);
    await resend({ ...story, onPrompt: check });
    await check();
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
      assertEquals((await resend({ ...story, ...options })).result.incompleteReason, undefined);
      const after = await read(story.storyDir);
      assert(after["002.md"]!.includes("new"));
      assertEquals((await fs.stat(join(story.storyDir, "002.md"))).nlink, 1);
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

test("partial delivery keeps arbitrary body bytes and the strongest terminal evidence", async () => {
  const story = await createStory(STORY);
  const body = "  ?!\n";
  const split = (input: string) =>
    new Response(
      new ReadableStream({
        start(c) {
          for (const byte of new TextEncoder().encode(input)) c.enqueue(Uint8Array.of(byte));
          c.close();
        },
      }),
    );
  for (const [apiMode, respond, expected] of [
    ["chat-completions", () => new Response(sse(body) + finish("")), "interrupted"],
    ["chat-completions", () => breaksAfter(sse(body)), "interrupted"],
    ["responses", () => new Response(responsesText(body)), "interrupted"],
    [
      "chat-completions",
      () => new Response(sse(body) + finish("custom") + DONE),
      "provider_incomplete",
    ],
    [
      "responses",
      () => split(responsesText(body) + event({ type: "response.incomplete" }).trimEnd()),
      "provider_incomplete",
    ],
    [
      "responses",
      () =>
        new Response(
          responsesText(body) +
            event({
              type: "response.incomplete",
              response: { incomplete_details: { reason: "custom" } },
            }) +
            event({ type: "response.completed" }),
        ),
      "provider_incomplete",
    ],
    [
      "chat-completions",
      () => split(sse(body) + finish("custom") + finish("content_filter").trimEnd()),
      "content_filter",
    ],
  ] as const) {
    const { result, seen } = await resend({ ...story, apiMode, respond });
    assertEquals([result.content, result.incompleteReason, result.usage], [body, expected, null]);
    assertEquals(seen, WITHOUT_LAST);
    assertEquals(JSON.parse((await read(story.storyDir))["_usage.json"]!), [usage(1)]);
    assertEquals(await readChapterContent(story.storyDir, "002.md"), {
      number: 2,
      content: body,
      incompleteReason: expected,
    });
  }
  await resend(story);
  assertEquals((await read(story.storyDir))["002-incomplete.json"], undefined);
});

test("no usable story text restores the previous partial answer", async () => {
  const story = await createStory(STORY);
  await resend({ ...story, respond: () => new Response(filteredChat) });
  const original = await read(story.storyDir);
  const hooks = new HookDispatcher();
  hooks.register("pre-write", async (ctx) => {
    ctx.preContent = "user preamble";
  });
  hooks.register("response-stream", async (ctx) => {
    if (ctx.chunk === "erase") ctx.chunk = "";
    if (ctx.chunk === " ") ctx.chunk = "synthetic";
  });
  for (const input of [
    sse(" "),
    sse("\n\t"),
    sse("erase"),
    "data: broken\n",
    event({ choices: [{ delta: { reasoning: "only" } }] }),
    sse("<thi") + sse("nk>thought</think>\n<THINKING>open"),
    sse("<user_message>q</user_message>"),
    sse('<user_message source="x">q</user_message>'),
    event({ choices: [{ delta: { reasoning: "only" } }] }) + sse("</thi") + sse("nk>"),
    sse("</thinking></user_message>"),
    sse("<thinking>reason</thinking>") + finish("content_filter"),
  ]) {
    const err = await assertRejects(
      () => resend({ ...story, hooks, respond: () => new Response(input + DONE) }),
      ChatError,
    );
    assertEquals(err.code, "no-content");
    assertEquals(await read(story.storyDir), original);
  }
  const mixed = "<think>reason</think>...";
  assertEquals(
    (await resend({ ...story, respond: () => new Response(sse(mixed)) })).result.content,
    mixed,
  );
});

test("marker write failure and precommit stop restore the previous partial", async () => {
  const story = await createStory(STORY);
  await resend({ ...story, respond: () => new Response(filteredChat) });
  const original = await read(story.storyDir);
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    await withFs(
      "open",
      async (open, args) => {
        const file = (await open.apply(fs, args)) as fs.FileHandle;
        if (String(args[0]).endsWith("/incomplete") && Number(args[1]) & fs.constants.O_WRONLY) {
          if (cancel) controller.abort();
          else
            file.writeFile = async () => {
              throw new Error("marker write failed");
            };
        }
        return file;
      },
      () =>
        assertRejects(
          () =>
            resend({
              ...story,
              signal: controller.signal,
              respond: () => new Response(sse("cut")),
            }),
          Error,
          cancel ? "aborted" : "marker write failed",
        ),
    );
    assertEquals(await read(story.storyDir), original);
  }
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
    "empty filter": () => ({ respond: () => new Response(finish("content_filter") + DONE) }),
    "explicit error after partial": () => ({
      respond: () => new Response(filteredChat + finish("error")),
    }),
    "response.failed": () => ({
      apiMode: "responses",
      respond: () => new Response(filteredResponses + event({ type: "response.failed" })),
    }),
    "response error": () => ({
      apiMode: "responses",
      respond: () => new Response(filteredResponses + event({ type: "error" })),
    }),
    "local delta failure": () => ({
      respond: () => new Response(sse("partial")),
      onDelta: () => {
        throw new Error("connection lost");
      },
    }),
    "abort before a buffered terminal": (abort) => ({
      signal: abort.signal,
      respond: () => new Response(filteredChat),
      onDelta: () => abort.abort(),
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
    "sticky over unknown and stop": () => ({
      respond: () => new Response(filteredChat + finish("unknown") + finish("stop")),
    }),
    "a lost connection afterwards": () => ({ respond: () => breaksAfter(filteredChat) }),
    "a stop afterwards": (abort) => ({
      respond: () => breaksAfter(filteredChat + DONE, () => abort.abort()),
      signal: abort.signal,
    }),
  };
  for (const [kind, options] of Object.entries(filtered)) {
    await t.step(`the content filter cuts the answer off: ${kind}`, async () => {
      const story = await createStory(STORY);
      const { result } = await resend({ ...story, ...options(new AbortController()) });
      assertEquals(result, {
        chapter: 2,
        content: "partial",
        usage: null,
        incompleteReason: "content_filter",
      });
      assertEquals(
        (await readChapterContent(story.storyDir, "002.md")).incompleteReason,
        "content_filter",
      );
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
        assertEquals(
          (await resend({ ...story, apiMode, respond, replaceLastChapter })).result
            .incompleteReason,
          undefined,
        );
        assert((await read(story.storyDir))["001.md"]!.includes("partial"));
      }
    }
  });

  for (const fault of ["sync", "close", "think"] as const)
    await t.step(`replacement ${fault} fails`, async () => {
      const story = await createStory(STORY);
      const hooks = new HookDispatcher();
      let dispatched = false;
      hooks.register("post-response", async () => {
        dispatched = true;
      });
      const fail = async (original: FsFunction, args: unknown[]) => {
        const file = (await original.apply(fs, args)) as fs.FileHandle;
        if (args[0] === join(story.storyDir, "002.md") && Number(args[1]) & fs.constants.O_WRONLY) {
          const close = file.close.bind(file);
          const append = file.appendFile.bind(file);
          const denied = () => {
            throw new Error(`failed ${fault}`);
          };
          if (fault === "close")
            file.close = async () => {
              await close();
              denied();
            };
          if (fault === "sync") file.sync = async () => denied();
          if (fault === "think")
            file.appendFile = async (data) => {
              if (
                Buffer.from(data as Uint8Array)
                  .toString()
                  .includes("</think>")
              )
                denied();
              await append(data);
            };
        }
        return file;
      };
      const respond = () =>
        new Response(sse("new") + event({ choices: [{ delta: { reasoning: "note" } }] }) + DONE);
      await withFs("open", fail, () =>
        assertRejects(() => resend({ ...story, hooks, respond }), Error, `failed ${fault}`),
      );
      assertEquals(await read(story.storyDir), STORY);
      assert(!dispatched);
    });

  await t.step("commit publication fails before the switch", async () => {
    const story = await createStory(STORY);
    let first = true;
    await withFs(
      "rename",
      async (original, args) => {
        if (first) {
          first = false;
          throw new Error("publication failed");
        }
        return await original.apply(fs, args);
      },
      () => assertRejects(() => resend(story), Error, "publication failed"),
    );
    assertEquals(await read(story.storyDir), STORY);
  });

  for (const fault of ["pair", "moved", "occupied"])
    await t.step(`preparation failure: ${fault}`, async () => {
      const story = await createStory(STORY);
      let occupant = "";
      let fetched = false;
      let injected = false;
      const fail = async (original: FsFunction, args: unknown[]) => {
        if (
          !injected &&
          args[0] === join(story.storyDir, fault === "pair" ? "002.md" : "002-state.yaml")
        ) {
          injected = true;
          if (fault === "occupied") {
            occupant = String(args[1]);
            await fs.writeFile(occupant, "foreign", { flag: "wx" });
          } else throw new Error("move failed");
        }
        return await original.apply(fs, args);
      };
      await withFs(fault === "pair" ? "unlink" : "link", fail, () =>
        assertRejects(() =>
          resend({
            ...story,
            respond: () => {
              fetched = true;
              return new Response(DONE);
            },
          }),
        ),
      );
      assert(injected && !fetched);
      if (occupant) {
        await assertRejects(() => recoverSetAside(story.playground, "s", "n"), RecoveryConflict);
        assertEquals(await fs.readFile(occupant, "utf8"), "foreign");
        await fs.unlink(occupant);
        await recoverSetAside(story.playground, "s", "n");
      }
      assertEquals(await read(story.storyDir), STORY);
    });

  await t.step("a new canonical occupant survives a lost destination", async () => {
    const story = await createStory(STORY);
    const path = join(story.storyDir, "002.md");
    await assertRejects(
      () => resend({ ...story, onPrompt: () => fs.writeFile(path, "occupied", { flag: "wx" }) }),
      RecoveryConflict,
    );
    assertEquals(await fs.readFile(path, "utf8"), "occupied");
    await fs.unlink(path);
    await recoverSetAside(story.playground, "s", "n");
    assertEquals(await read(story.storyDir), STORY);
  });

  await t.step("the next request retries a failed restore", async () => {
    const story = await createStory(STORY);
    const respond = () => new Response(sse("partial") + finish("error"));
    await withFs(
      "link",
      async (original, args) => {
        if (String(args[0]).endsWith("/002.md") && args[1] === join(story.storyDir, "002.md"))
          throw new Error("denied");
        return await original.apply(fs, args);
      },
      () => assertRejects(() => resend({ ...story, respond }), RecoveryConflict),
    );
    assertNotEquals(await read(story.storyDir), STORY);
    await assertRejects(() => resend({ ...story, respond }), ChatError);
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

test("a plugin may rebuild the status file during a resend", async (t) => {
  /** Dispatch the real `prompt-assembly` stage. Hook errors are only logged, so record success. */
  async function setup(files: Files) {
    const story = await createStory(files);
    const hooks = new HookDispatcher();
    const published: string[] = [];
    const present: boolean[] = [];
    const publish = async () => {
      present.push((await fs.readdir(story.storyDir)).includes(STATUS));
      const content = `rebuilt ${published.length + 1}`;
      await publishStatus(story, content);
      published.push(content);
    };
    hooks.register("prompt-assembly", publish);
    const plugins = join(story.playground, "_plugins");
    await fs.mkdir(plugins);
    const manager = new PluginManager(plugins, undefined, hooks, story.playground);
    await manager.init();
    const engine = createStoryEngine(
      manager,
      createSafePath(story.playground),
      createTemplateEngine(manager).renderSystemPrompt,
      hooks,
    );
    const options: Resend = {
      ...story,
      hooks,
      build: engine.buildPromptFromStory,
      template: '{{ message "user" }}{{ user_input }}{{ /message }}',
    };
    return { story, hooks, options, publish, published, present };
  }

  for (const [kind, files] of Object.entries({
    "a previous status": STORY,
    "no previous status": STORY_WITHOUT_STATUS,
  })) {
    await t.step(`${kind}: the resend completes`, async () => {
      const { story, hooks, options, publish, published, present } = await setup(files);
      // Publish again while the answer is written, so the first rebuilt file is replaced as well.
      hooks.register("response-stream", publish);
      assertEquals((await resend(options)).result.chapter, 2);
      assertEquals(present, [false, true]);
      const after = await read(story.storyDir);
      assertEquals(after[STATUS], published.at(-1));
      assertEquals(after["002.md"], "new");
      assertEquals(after["002-state.yaml"], undefined);
      assertEquals((await resend(options)).result.chapter, 2);
    });

    const failures: Record<string, (abort: AbortController) => Partial<Resend>> = {
      "the provider fails": () => ({ respond: () => new Response("no", { status: 500 }) }),
      "the user aborts": (abort) => ({
        respond: (signal) => openEnded(sse("partial"), signal),
        onDelta: () => abort.abort(),
        signal: abort.signal,
      }),
    };
    for (const [reason, failure] of Object.entries(failures))
      await t.step(`${kind}: ${reason}`, async () => {
        const { story, options, published, present } = await setup(files);
        const err = await assertRejects(() =>
          resend({ ...options, ...failure(new AbortController()) }),
        );
        assertEquals([published.length, present], [1, [false]]);
        assert(!(err instanceof RecoveryConflict), String(err));
        assert(
          reason === "the user aborts" ? err instanceof ChatAbortError : err instanceof ChatError,
        );
        assertEquals(await read(story.storyDir), files);
        assertEquals((await resend(options)).result.chapter, 2);
        assertEquals((await read(story.storyDir))[STATUS], published.at(-1));
      });
  }
});

/** Leave a committed journal by denying removal of the first private backup. */
async function failCleanup(original: FsFunction, args: unknown[]) {
  if (String(args[0]).includes("/.hr-resend-v1/") && String(args[0]).endsWith("/002.md"))
    throw new Error("busy");
  return await original.apply(fs, args);
}

test("a pre-marker signed journal with the original five slots restores on upgrade", async () => {
  const { playground, storyDir } = await createStory({ "001.md": "legacy" });
  const store = await authority(playground, true);
  const storyId = await directory(storyDir);
  const original = await inspect(join(storyDir, "001.md"));
  assert(store && storyId && original);
  const tx = randomUUID();
  const work = join(store.dir, tx);
  const workId = await makePrivateDir(work);
  const output = await createFile(join(work, "replacement"), "");
  await publish(store, {
    version: 1,
    server: store.id,
    series: "s",
    story: "n",
    storyId,
    tx,
    workId,
    temp: `${tx}.pending`,
    chapter: 1,
    original: "001.md",
    replacement: "001.md",
    originals: [original.evidence, null, null, null, null],
    usage: null,
    output: output.id,
    phase: "pending",
    final: null,
  });
  await fs.rename(join(storyDir, "001.md"), join(work, "001.md"));
  await recoverSetAside(playground, "s", "n");
  assertEquals(await read(storyDir), { "001.md": "legacy" });
});

test("ordinary send must remove an orphan before reusing its chapter number", async () => {
  const story = await createStory({ "001.md": "old" });
  await resend({ ...story, respond: () => new Response(filteredChat) });
  await fs.unlink(join(story.storyDir, "001.md"));
  const send = () => resend({ ...story, replaceLastChapter: false });
  await withFs(
    "unlink",
    async (original, args) => {
      if (String(args[0]).endsWith("-incomplete.json")) throw new Error("orphan");
      return original.apply(fs, args);
    },
    () => assertRejects(send, Error, "orphan"),
  );
  assertEquals(Object.keys(await read(story.storyDir)), ["001-incomplete.json"]);
  await send();
  assertEquals(await read(story.storyDir), { "001.md": "new" });
});

test("an interrupted resend is recovered", async (t) => {
  /** Stop every further mutation at a boundary. Read-only cleanup checks may still run. */
  async function interruptedAfter(n: number, run: () => Promise<void>) {
    let count = 0;
    let committed = false;
    const originals = { link: fs.link, unlink: fs.unlink, rename: fs.rename, rmdir: fs.rmdir };
    for (const name of Object.keys(originals) as (keyof typeof originals)[]) {
      const original = originals[name] as FsFunction;
      Object.assign(fs, {
        [name]: async (...args: unknown[]) => {
          if (++count > n) throw new Error("process lost");
          const result = await original.apply(fs, args);
          // Only the journal record is renamed to this extension, not a rebuilt status file.
          if (name === "rename" && String(args[1]).endsWith(".json")) committed = true;
          return result;
        },
      });
    }
    try {
      await run();
    } catch (err) {
      if (count <= n) throw err;
    } finally {
      Object.assign(fs, originals);
    }
    return { interrupted: count > n, committed };
  }

  const kinds: Record<string, { files: Files; rebuild?: boolean }> = {
    complete: { files: STORY },
    unpadded: { files: { "1.md": "one", "2.md": "old two" } },
    "rebuilt status": { files: STORY, rebuild: true },
    "rebuilt status without a previous one": { files: STORY_WITHOUT_STATUS, rebuild: true },
  };
  for (const [kind, { files, rebuild }] of Object.entries(kinds))
    for (const commit of [false, true])
      await t.step(
        `every move and ${commit ? "commit" : "restore"} boundary: ${kind}`,
        async () => {
          for (let n = 0; ; n++) {
            const { playground, storyDir } = await createStory(files);
            const outcome = await interruptedAfter(n, async () => {
              const tx = await setAsideLastChapter(playground, "s", "n");
              assert(tx);
              if (rebuild) await publishStatus({ playground, storyDir }, "rebuilt");
              const file = await tx.open();
              await file.writeFile("new");
              await file.sync();
              await file.close();
              if (commit) await tx.commit();
              else await recoverSetAside(playground, "s", "n");
            });
            const expected: Files =
              commit && outcome.committed
                ? kind !== "unpadded"
                  ? {
                      "001.md": "one",
                      "001-state.yaml": "state one",
                      "init-status.yaml": "init",
                      "002.md": "new",
                      "_usage.json": `${JSON.stringify([usage(1)], null, 2)}\n`,
                      ...(rebuild && { [STATUS]: "rebuilt" }),
                    }
                  : { "1.md": "one", "002.md": "new" }
                : files;
            for (let restart = 0; restart < 2; restart++) {
              await recoverAllSetAside(playground);
              assertEquals(await read(storyDir), expected, `step ${n}`);
              await recoverSetAside(playground, "s", "n");
              assertEquals(
                (await fs.lstat(join(storyDir, "002.md" in expected ? "002.md" : "2.md"))).nlink,
                1,
              );
            }
            if (!outcome.interrupted) break;
          }
        },
      );

  await t.step(
    "loss during partial-to-partial replacement preserves exactly the winning binding",
    async () => {
      for (let n = 0; ; n++) {
        const story = await createStory({ "002.md": "old" });
        await resend({ ...story, respond: () => new Response(filteredChat) });
        const outcome = await interruptedAfter(n, async () => {
          const tx = await setAsideLastChapter(story.playground, "s", "n");
          assert(tx);
          const file = await tx.open();
          await file.writeFile("cut");
          await file.sync();
          await file.close();
          await tx.commit("interrupted");
        });
        await recoverAllSetAside(story.playground);
        const { content, incompleteReason } = await readChapterContent(story.storyDir, "002.md");
        assertEquals(
          [content, incompleteReason],
          outcome.committed ? ["cut", "interrupted"] : ["partial", "content_filter"],
        );
        if (!outcome.interrupted) break;
      }
    },
  );

  await t.step("a hidden story is recovered independently of public listings", async () => {
    const { playground, storyDir } = await createStory(STORY);
    const hidden = join(playground, "s", ".hidden");
    await fs.rename(storyDir, hidden);
    await setAsideLastChapter(playground, "s", ".hidden");
    await recoverAllSetAside(playground);
    assertEquals(await read(hidden), STORY);
  });

  for (const damage of ["missing", "changed", "substituted", "linked"])
    await t.step(`committed output ${damage}`, async () => {
      const story = await createStory(STORY);
      const path = join(story.storyDir, "002.md");
      await withFs("unlink", failCleanup, () => resend(story));
      if (damage === "missing") await fs.unlink(path);
      if (damage === "changed") await fs.writeFile(path, "bad");
      if (damage === "substituted") {
        await fs.rename(path, join(story.playground, "moved"));
        await fs.writeFile(path, "new");
      }
      if (damage === "linked") await fs.link(path, join(story.playground, "linked"));
      const store = join(story.playground, ".hr-resend-v1");
      const work = join(
        store,
        (await fs.readdir(store, { withFileTypes: true })).find((e) => e.isDirectory())!.name,
      );
      const backups = await read(work);
      const before = await read(story.storyDir);
      await recoverAllSetAside(story.playground);
      await assertRejects(() => recoverSetAside(story.playground, "s", "n"), RecoveryConflict);
      assertEquals(await read(work), backups);
      assertEquals(await read(story.storyDir), before);
    });

  await t.step(
    "commit survives failed cleanup; append precedes one dispatch and writes wait for recovery",
    async () => {
      const story = await createStory(STORY);
      const hooks = new HookDispatcher();
      const observed: number[] = [];
      hooks.register("post-response", async () => {
        observed.push(
          JSON.parse(await fs.readFile(join(story.storyDir, "_usage.json"), "utf8"))[1].totalTokens,
        );
        await fs.writeFile(join(story.storyDir, "current-status.yaml"), "plugin");
      });
      const respond = () =>
        new Response(
          sse("new") +
            event({
              choices: [],
              usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 },
            }) +
            finish("content_filter") +
            DONE,
        );
      await withFs("unlink", failCleanup, async () => {
        assertEquals((await resend({ ...story, hooks, respond })).result.chapter, 2);
        await assertRejects(
          () => resend({ ...story, replaceLastChapter: false }),
          RecoveryConflict,
        );
      });
      assertEquals(
        (await readChapterContent(story.storyDir, "002.md")).incompleteReason,
        "content_filter",
      );
      const committed = await read(story.storyDir);
      assertEquals(committed["002.md"], "new");
      assertEquals(committed["current-status.yaml"], "plugin");
      await recoverAllSetAside(story.playground);
      await recoverAllSetAside(story.playground);
      await recoverSetAside(story.playground, "s", "n");
      assertEquals(await read(story.storyDir), committed);
      assertEquals(observed, [7]);
    },
  );

  await t.step(
    "an error returned after the phase switch cannot roll back the replacement",
    async () => {
      const story = await createStory(STORY);
      await withFs(
        "rename",
        async (original, args) => {
          await original.apply(fs, args);
          throw new Error("late failure");
        },
        () => resend(story),
      );
      await recoverAllSetAside(story.playground);
      assertEquals((await read(story.storyDir))["002.md"], "new");
    },
  );

  await t.step("a story that cannot be recovered does not stop the others", async () => {
    const { playground, storyDir } = await createStory(STORY);
    const broken = join(playground, "a", "broken");
    await fs.mkdir(join(broken, "_resend", "001.md"), { recursive: true });
    await fs.writeFile(join(broken, "_resend", "002.md"), "x");
    await fs.mkdir(join(broken, "002.md", "in-the-way"), { recursive: true });
    await setAsideLastChapter(playground, "s", "n");
    await recoverAllSetAside(playground);
    assertEquals(await read(storyDir), STORY);
  });

  await t.step("a directory that cannot be read does not stop the others", async () => {
    const { playground, storyDir } = await createStory(STORY);
    for (const name of ["lost+found", "private"]) await fs.mkdir(join(playground, name));
    await setAsideLastChapter(playground, "s", "n");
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

  await t.step("the next message or continue request recovers it first", async () => {
    const story = await createStory(STORY);
    await setAsideLastChapter(story.playground, "s", "n");
    const { seen } = await resend({ ...story, replaceLastChapter: false });
    assertEquals(seen, Object.keys(STORY).sort());

    const other = await createStory(STORY);
    await setAsideLastChapter(other.playground, "s", "n");
    assertNotEquals(await read(other.storyDir), STORY);
    let content = "";
    let refused: unknown;
    await assertRejects(() =>
      executeContinue({
        series: "s",
        name: "n",
        config: {
          PROMPT_FILE: join(import.meta.dirname, "../../fixtures/prompt.md"),
          PLAYGROUND_DIR: other.playground,
          llmDefaults: { model: "m" },
        } as unknown as AppConfig,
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
