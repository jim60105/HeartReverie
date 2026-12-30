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
import { connect } from "node:net";
import { join } from "node:path";
import process from "node:process";
import { assertEquals, assertExists } from "@std/assert";
import type { WSContext, WSEvents } from "@hono/hono/ws";
import { makeTempDir, test } from "../../_support/harness.ts";
import {
  authenticate,
  openWs,
  readMessage,
  readUntilType,
  waitForClose,
} from "../../_support/ws-client.ts";
import { createApp } from "../../../writer/app.ts";
import { serveHttp } from "../../../writer/runtime/http.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { markerBody } from "../../../writer/lib/chapter-incomplete.ts";
import { isGenerationActive } from "../../../writer/lib/generation-registry.ts";
import { getLiveWsConnectionCount } from "../../../writer/routes/ws.ts";
import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createStoryEngine } from "../../../writer/lib/story.ts";

/** Build a minimal app instance for WebSocket-focused tests. */
function makeWsApp(tmpDir: string) {
  const safePath = createSafePath(tmpDir);
  return createApp({
    config: {
      READER_DIR: "/nonexistent-reader",
      PLAYGROUND_DIR: tmpDir,
      ROOT_DIR: "/nonexistent-root",
      LLM_API_BASE_URL: "http://localhost:1/nonexistent",
      LLM_API_MODE: "chat-completions",
      LLM_MODEL: "test-model",
      PROMPT_FILE: join(import.meta.dirname, "../../fixtures/prompt.md"),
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
    buildPromptFromStory: async () =>
      ({
        messages: [{ role: "user" as const, content: "test prompt" }],
        ventoError: null,
        chapterFiles: [],
        chapters: [],
        previousContext: [],
        isFirstRound: true,
      }) as unknown as BuildPromptResult,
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
  name: "ws routes",
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "ws-test-" });
    process.env.PASSPHRASE = "test-pass";
    process.env.LLM_API_KEY = "test-key-for-validation";

    const safePath = createSafePath(tmpDir);
    const deps = {
      config: {
        READER_DIR: "/nonexistent-reader",
        PLAYGROUND_DIR: tmpDir,
        ROOT_DIR: "/nonexistent-root",
        LLM_API_BASE_URL: "http://localhost:1/nonexistent",
        LLM_API_MODE: "chat-completions",
        LLM_MODEL: "test-model",
        PROMPT_FILE: join(import.meta.dirname, "../../fixtures/prompt.md"),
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
      templateEngine: null,
      verifyPassphrase,
    };
    const engine = createStoryEngine(
      deps.pluginManager,
      safePath,
      async (_series, _story, options) => ({
        messages: [
          {
            role: "user",
            content: `${options?.isFirstRound}:${options?.chapterNumber}:${options?.userInput}`,
          },
        ],
        error: null,
      }),
      deps.hookDispatcher,
    );
    const app = createApp({ ...deps, ...engine });
    const savedFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown) => {
      throw new Error("upstream unavailable");
    }) as unknown as typeof fetch;

    const server = serveHttp((req, env) => app.fetch(req, env), { port: 0 });
    const { port } = server;

    try {
      // ── 8.1: WebSocket upgrade ──

      await t.step("connects via WebSocket upgrade", async () => {
        const ws = await openWs(port);
        assertExists(ws);
        assertEquals(ws.readyState, WebSocket.OPEN);
        ws.close();
        await waitForClose(ws);
      });

      // ── 8.2: First-message authentication ──

      await t.step("auth: valid passphrase returns auth:ok", async () => {
        const ws = await openWs(port);
        ws.send(JSON.stringify({ type: "auth", passphrase: "test-pass" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "auth:ok");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("auth: invalid passphrase returns auth:error and closes 4001", async () => {
        const ws = await openWs(port);
        ws.send(JSON.stringify({ type: "auth", passphrase: "wrong-pass" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "auth:error");
        const closeEvt = await waitForClose(ws);
        assertEquals(closeEvt.code, 4001);
      });

      await t.step("auth: non-auth message before auth returns error and closes 4001", async () => {
        const ws = await openWs(port);
        ws.send(JSON.stringify({ type: "subscribe", series: "s", story: "t" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "error");
        assertEquals(msg.detail, "Not authenticated");
        const closeEvt = await waitForClose(ws);
        assertEquals(closeEvt.code, 4001);
      });

      await t.step("auth: oversized pre-auth payload closes 1009 without processing", async () => {
        const ws = await openWs(port);
        // Payload well over the 4096-byte pre-auth cap.
        ws.send(JSON.stringify({ type: "auth", passphrase: "x".repeat(5000) }));
        const closeEvt = await waitForClose(ws);
        assertEquals(closeEvt.code, 1009);
      });

      await t.step(
        "auth: large binary pre-auth frame closes 1003 (cannot bypass cap)",
        async () => {
          const ws = await openWs(port);
          // A multi-KiB binary frame would stringify to "[object ...]" (tiny)
          // and bypass a string-length cap — the server must reject it as binary.
          ws.send(new Uint8Array(6000));
          const closeEvt = await waitForClose(ws);
          assertEquals(closeEvt.code, 1003);
        },
      );

      await t.step("auth: a realistic auth message is within the pre-auth cap", async () => {
        const ws = await openWs(port);
        ws.send(JSON.stringify({ type: "auth", passphrase: "test-pass" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "auth:ok");
        ws.close();
        await waitForClose(ws);
      });

      // ── 8.3: Subscribe ──

      await t.step("subscribe: valid params accepted without error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        await fs.mkdir(join(tmpDir, "sub-series", "sub-story"), { recursive: true });
        ws.send(JSON.stringify({ type: "subscribe", series: "sub-series", story: "sub-story" }));

        // No error should come back; verify by sending another message that we can read
        // Use a short timeout — if no message arrives, subscribe succeeded silently
        let gotError = false;
        try {
          const msg = await readMessage(ws, 500);
          if (msg.type === "error") gotError = true;
        } catch {
          // Timeout is the expected path: subscribe sends no response on success
        }
        assertEquals(gotError, false);
        ws.close();
        await waitForClose(ws);
      });

      await t.step("subscribe: invalid params returns error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(JSON.stringify({ type: "subscribe" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "error");
        assertEquals(msg.detail, "Invalid subscribe parameters");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("subscribe: path-traversal series returns error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(JSON.stringify({ type: "subscribe", series: "../etc", story: "passwd" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "error");
        ws.close();
        await waitForClose(ws);
      });

      await t.step(
        "subscribe: polling pushes chapter count and content/stateDiff updates",
        async () => {
          const ws = await openWs(port);
          await authenticate(ws);

          const storyDir = join(tmpDir, "sub-watch", "story");
          await fs.mkdir(storyDir, { recursive: true });
          await fs.writeFile(join(storyDir, "001.md"), "Initial content");
          await fs.writeFile(
            join(storyDir, "001-state-diff.yaml"),
            "entries:\n  - category: mood\n    item: tone\n    before: calm\n    after: tense\n",
          );
          ws.send(JSON.stringify({ type: "subscribe", series: "sub-watch", story: "story" }));

          const updated = await readUntilType(ws, "chapters:updated", 5, 2500);
          assertEquals(updated.count, 1);
          const content = await readUntilType(ws, "chapters:content", 5, 2500);
          assertEquals(content.chapter, 1);
          assertEquals(content.content, "Initial content");
          assertEquals(
            Array.isArray((content.stateDiff as { entries?: unknown[] })?.entries),
            true,
          );

          // Replace the file in one step: a poll during a plain rewrite would push
          // the truncated content first.
          await fs.writeFile(join(storyDir, "001.md.tmp"), "Changed content");
          await fs.rename(join(storyDir, "001.md.tmp"), join(storyDir, "001.md"));
          const updatedContent = await readUntilType(ws, "chapters:content", 5, 2500);
          assertEquals(updatedContent.content, "Changed content");
          const marker = join(storyDir, "001-incomplete.json");
          const stat = await fs.stat(join(storyDir, "001.md"), { bigint: true });
          await fs.writeFile(marker, markerBody(1, stat, "interrupted"));
          assertEquals(
            (await readUntilType(ws, "chapters:content", 5, 2500)).incompleteReason,
            "interrupted",
          );
          await fs.unlink(marker);
          assertEquals(
            (await readUntilType(ws, "chapters:content", 5, 2500)).incompleteReason,
            undefined,
          );

          ws.close();
          await waitForClose(ws);
        },
      );

      // ── 8.4: chat:send ──

      await t.step("chat:send: fails with unreachable LLM API", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(
          JSON.stringify({
            type: "chat:send",
            id: "req-1",
            series: "s1",
            story: "n1",
            message: "hello",
          }),
        );
        const msg = await readMessage(ws, 5000);
        assertEquals(msg.type, "chat:error");
        assertEquals(msg.id, "req-1");
      });

      await t.step("chat:send: invalid params returns error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(JSON.stringify({ type: "chat:send", id: "req-2" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "error");
        assertEquals(msg.detail, "Invalid chat:send parameters");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("chat:send: invalid story naming returns chat:error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(
          JSON.stringify({
            type: "chat:send",
            id: "req-invalid-name",
            series: "bad/name",
            story: "n1",
            message: "hello",
          }),
        );
        const msg = await readMessage(ws);
        assertEquals(msg.type, "chat:error");
        assertEquals(msg.id, "req-invalid-name");
        assertEquals(msg.detail, "Invalid series or story name");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("chat:send: oversized message returns chat:error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(
          JSON.stringify({
            type: "chat:send",
            id: "req-long",
            series: "s1",
            story: "n1",
            message: "x".repeat(100_001),
          }),
        );
        const msg = await readMessage(ws);
        assertEquals(msg.type, "chat:error");
        assertEquals(msg.id, "req-long");
        assertEquals(msg.detail, "Message exceeds maximum length");
        ws.close();
        await waitForClose(ws);
      });

      // ── 8.5: chat:resend ──

      await t.step(
        "chat:resend completes the first round in new and initialized stories",
        async () => {
          const ws = await openWs(port);
          const previous = globalThis.fetch;
          const sent: string[] = [];
          globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
            sent.push(JSON.parse(String(init?.body)).messages[0].content);
            return new Response(
              'data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n\n',
            );
          }) as typeof fetch;
          try {
            await authenticate(ws);
            for (const story of ["missing", "empty", "initialized"]) {
              const dir = join(tmpDir, "first", story);
              if (story !== "missing") await fs.mkdir(dir, { recursive: true });
              if (story === "initialized") await fs.writeFile(join(dir, "001.md"), "");
              ws.send(
                JSON.stringify({
                  type: "chat:resend",
                  id: story,
                  series: "first",
                  story,
                  message: story,
                }),
              );
              const delta = await readMessage(ws);
              assertEquals([delta.type, delta.id, delta.content], ["chat:delta", story, "answer"]);
              const done = await readMessage(ws);
              assertEquals([done.type, done.id], ["chat:done", story]);
              assertEquals(sent.shift(), `true:1:${story}`);
              assertEquals(await fs.readdir(dir), ["001.md"]);
              assertEquals(await fs.readFile(join(dir, "001.md"), "utf8"), "answer");
              if (story !== "initialized")
                assertEquals((await fs.readdir(tmpDir)).includes(".hr-resend-v1"), false);
            }
          } finally {
            globalThis.fetch = previous;
            ws.close();
            await waitForClose(ws);
          }
        },
      );
      await t.step(
        "chat:resend sends one correlated partial outcome or restores on error, abort and disconnect",
        async () => {
          const series = "partial";
          const story = "stream";
          const dir = join(tmpDir, series, story);
          await fs.mkdir(dir, { recursive: true });
          const path = join(dir, "001.md");
          const ws = await openWs(port);
          const previous = globalThis.fetch;
          try {
            await authenticate(ws);
            for (const [id, finish_reason, expected] of [
              ["first", "content_filter", undefined],
              ["filter", "content_filter", "content_filter"],
              ["other", "custom", "provider_incomplete"],
              ["lost", null, "interrupted"],
              ["empty", "stop", undefined],
              ["abort", null, undefined],
              ["disconnect", null, undefined],
            ] as const) {
              const cancel = id === "abort" || id === "disconnect";
              globalThis.fetch = (async (_url: unknown, init?: RequestInit) =>
                new Response(
                  new ReadableStream({
                    start(c) {
                      c.enqueue(
                        new TextEncoder().encode(
                          `data: ${JSON.stringify({ choices: [{ delta: { content: id === "empty" ? "" : id }, finish_reason }] })}\n`,
                        ),
                      );
                      if (cancel) init?.signal?.addEventListener("abort", () => c.close());
                      else c.close();
                    },
                  }),
                )) as typeof fetch;
              ws.send(JSON.stringify({ type: "chat:resend", id, series, story, message: "retry" }));
              if (id !== "empty")
                assertEquals(await readMessage(ws), { type: "chat:delta", id, content: id });
              if (id === "disconnect") {
                ws.close();
                await waitForClose(ws);
                for (let i = 0; i < 100 && isGenerationActive(series, story); i++)
                  await new Promise((r) => setTimeout(r, 10));
                assertEquals(isGenerationActive(series, story), false);
              } else {
                if (cancel) ws.send(JSON.stringify({ type: "chat:abort", id }));
                const result = await readMessage(ws);
                assertEquals(
                  [result.type, result.id, result.incompleteReason],
                  [
                    cancel ? "chat:aborted" : id === "empty" ? "chat:error" : "chat:done",
                    id,
                    expected,
                  ],
                );
                if (expected) assertEquals(result.usage, null);
              }
              assertEquals(await fs.readFile(path, "utf8"), cancel || id === "empty" ? "lost" : id);
            }
          } finally {
            globalThis.fetch = previous;
            ws.close();
          }
        },
      );

      await t.step("chat:resend: invalid params returns error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(JSON.stringify({ type: "chat:resend", id: "req-5" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "error");
        assertEquals(msg.detail, "Invalid chat:resend parameters");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("chat:resend: invalid story naming returns chat:error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(
          JSON.stringify({
            type: "chat:resend",
            id: "req-resend-invalid-name",
            series: "bad/name",
            story: "n1",
            message: "hello",
          }),
        );
        const msg = await readMessage(ws);
        assertEquals(msg.type, "chat:error");
        assertEquals(msg.id, "req-resend-invalid-name");
        assertEquals(msg.detail, "Invalid series or story name");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("chat:resend: oversized message returns chat:error", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(
          JSON.stringify({
            type: "chat:resend",
            id: "req-resend-long",
            series: "s1",
            story: "n1",
            message: "x".repeat(100_001),
          }),
        );
        const msg = await readMessage(ws);
        assertEquals(msg.type, "chat:error");
        assertEquals(msg.id, "req-resend-long");
        assertEquals(msg.detail, "Message exceeds maximum length");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("chat:resend: a failed request keeps the last chapter", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        const storyDir = join(tmpDir, "resend-failed", "story");
        await fs.mkdir(storyDir, { recursive: true });
        const files = ["001.md", "002-state.yaml", "002.md", "current-status.yaml"];
        for (const file of files) await fs.writeFile(join(storyDir, file), file);

        ws.send(
          JSON.stringify({
            type: "chat:resend",
            id: "req-5-failed",
            series: "resend-failed",
            story: "story",
            message: "retry",
          }),
        );
        const msg = await readMessage(ws, 5000);
        assertEquals([msg.type, msg.id], ["chat:error", "req-5-failed"]);
        assertEquals((await fs.readdir(storyDir)).sort(), files);

        ws.close();
        await waitForClose(ws);
      });

      // ── chat:abort ──

      await t.step("chat:abort: unknown id is silently ignored", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(JSON.stringify({ type: "chat:abort", id: "nonexistent-id" }));
        // Unknown id returns silently — no response expected
        let gotMessage = false;
        try {
          await readMessage(ws, 500);
          gotMessage = true;
        } catch {
          // Timeout expected: unknown id produces no response
        }
        assertEquals(gotMessage, false);
        ws.close();
        await waitForClose(ws);
      });

      await t.step("chat:abort: missing id is silently ignored", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(JSON.stringify({ type: "chat:abort" }));
        let gotMessage = false;
        try {
          await readMessage(ws, 500);
          gotMessage = true;
        } catch {
          // Timeout expected: missing id produces no response
        }
        assertEquals(gotMessage, false);
        ws.close();
        await waitForClose(ws);
      });

      await t.step(
        "chat:abort during initial fetch resolves as chat:aborted (not chat:error)",
        async () => {
          // Stub fetch so the upstream chat/completions request hangs until the
          // signal aborts — this exercises the fix that abort during initial
          // fetch resolution is no longer mis-routed to a 502 / chat:error.
          const originalFetch = globalThis.fetch;
          globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
            if (typeof url === "string" && url.includes("nonexistent")) {
              return new Promise<Response>((_resolve, reject) => {
                const sig = init?.signal as AbortSignal | undefined;
                if (!sig) {
                  reject(new Error("test fetch stub requires signal"));
                  return;
                }
                const onAbort = () =>
                  reject(sig.reason ?? new DOMException("aborted", "AbortError"));
                if (sig.aborted) onAbort();
                else sig.addEventListener("abort", onAbort, { once: true });
              });
            }
            return originalFetch(url as string, init);
          }) as typeof fetch;
          try {
            await fs.mkdir(join(tmpDir, "abort-fetch-series", "abort-fetch-story"), {
              recursive: true,
            });
            const ws = await openWs(port);
            await authenticate(ws);
            try {
              ws.send(
                JSON.stringify({
                  type: "chat:send",
                  id: "abort-during-fetch-1",
                  series: "abort-fetch-series",
                  story: "abort-fetch-story",
                  message: "hi",
                }),
              );
              // Yield so the server registers the AbortController in its map.
              await new Promise((r) => setTimeout(r, 50));
              ws.send(JSON.stringify({ type: "chat:abort", id: "abort-during-fetch-1" }));

              // Read messages and explicitly fail if a chat:error arrives before
              // chat:aborted (the bug we are guarding against).
              let sawAborted = false;
              for (let i = 0; i < 6 && !sawAborted; i++) {
                const msg = await readMessage(ws, 2500);
                if (msg.type === "chat:error") {
                  throw new Error(
                    `regression: received chat:error before chat:aborted (detail=${String(
                      msg.detail,
                    )})`,
                  );
                }
                if (msg.type === "chat:aborted") {
                  assertEquals(msg.id, "abort-during-fetch-1");
                  sawAborted = true;
                  break;
                }
              }
              assertEquals(sawAborted, true, "expected chat:aborted message");
            } finally {
              ws.close();
              await waitForClose(ws);
            }
          } finally {
            globalThis.fetch = originalFetch;
          }
        },
      );

      await t.step("chat:abort works for a generation whose id was used again", async () => {
        // The upstream request only ends when its signal aborts.
        const originalFetch = globalThis.fetch;
        const signals: AbortSignal[] = [];
        globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
          if (typeof url !== "string" || !url.includes("nonexistent")) {
            return originalFetch(url as string, init);
          }
          const signal = init!.signal!;
          signals.push(signal);
          return new Promise<Response>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          });
        }) as typeof fetch;
        const untilUpstream = async (count: number) => {
          for (let i = 0; i < 100 && signals.length < count; i++) {
            await new Promise((r) => setTimeout(r, 10));
          }
          assertEquals(signals.length, count);
        };
        await fs.mkdir(join(tmpDir, "same-id", "a"), { recursive: true });
        await fs.mkdir(join(tmpDir, "same-id", "b"), { recursive: true });
        const ws = await openWs(port);
        try {
          await authenticate(ws);
          const send = (story: string) =>
            ws.send(
              JSON.stringify({
                type: "chat:send",
                id: "x",
                series: "same-id",
                story,
                message: "hi",
              }),
            );

          send("a");
          await untilUpstream(1);
          // Refused, because story `a` already has a generation.
          send("a");
          await readUntilType(ws, "chat:error");
          // Runs beside the first one, because it belongs to another story.
          send("b");
          await untilUpstream(2);

          ws.send(JSON.stringify({ type: "chat:abort", id: "x" }));
          await readUntilType(ws, "chat:aborted");
          await readUntilType(ws, "chat:aborted");
          assertEquals(
            signals.map((signal) => signal.aborted),
            [true, true],
          );
        } finally {
          ws.close();
          await waitForClose(ws);
          globalThis.fetch = originalFetch;
        }
      });

      // ── 8.6: Connection lifecycle ──

      await t.step("connection closes cleanly", async () => {
        const ws = await openWs(port);
        await authenticate(ws);
        ws.close();
        const closeEvt = await waitForClose(ws);
        // 1000 = normal closure, 1005 = no status received (depends on the WebSocket implementation)
        assertEquals([1000, 1005].includes(closeEvt.code), true);
      });

      // ── 8.7: JSON protocol ──

      await t.step("malformed JSON returns error", async () => {
        const ws = await openWs(port);
        ws.send("not-json{{{");
        const msg = await readMessage(ws);
        assertEquals(msg.type, "error");
        assertEquals(msg.detail, "Invalid JSON");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("JSON without type field returns error", async () => {
        const ws = await openWs(port);
        ws.send(JSON.stringify({ foo: "bar" }));
        const msg = await readMessage(ws);
        assertEquals(msg.type, "error");
        assertEquals(msg.detail, "Invalid JSON");
        ws.close();
        await waitForClose(ws);
      });

      await t.step("unknown type after auth is silently ignored", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(JSON.stringify({ type: "totally-unknown" }));
        let gotMessage = false;
        try {
          await readMessage(ws, 500);
          gotMessage = true;
        } catch {
          // Timeout expected: unknown types produce no response
        }
        assertEquals(gotMessage, false);
        ws.close();
        await waitForClose(ws);
      });
    } finally {
      globalThis.fetch = savedFetch;
      await server.shutdown();
      await fs.rm(tmpDir, { recursive: true }).catch(() => {});
    }
  },
});

test({
  name: "ws auth-deadline (Finding 3)",
  fn: async () => {
    const tmpDir = await makeTempDir({ prefix: "ws-deadline-" });
    process.env.PASSPHRASE = "test-pass";
    process.env.LLM_API_KEY = "test-key-for-validation";
    // Short deadline so the test is fast; pre-auth messages must not extend it.
    process.env.WS_AUTH_DEADLINE_MS = "600";

    const app = makeWsApp(tmpDir);
    const server = serveHttp((req, env) => app.fetch(req, env), { port: 0 });
    const { port } = server;

    try {
      const ws = await openWs(port);
      // The client authenticates never; sending periodic *valid-JSON, non-auth*
      // frames does NOT reset the auth deadline. But a non-auth frame closes 4001
      // immediately per the protocol rule, so to isolate the deadline we send
      // nothing and just wait — the deadline must fire with 4002.
      const closeEvt = await waitForClose(ws, 3000);
      assertEquals(closeEvt.code, 4002);
    } finally {
      delete process.env.WS_AUTH_DEADLINE_MS;
      await server.shutdown();
      await fs.rm(tmpDir, { recursive: true }).catch(() => {});
    }
  },
});

test({
  name: "ws concurrent-connection cap (Finding 3)",
  fn: async () => {
    const tmpDir = await makeTempDir({ prefix: "ws-cap-" });
    process.env.PASSPHRASE = "test-pass";
    process.env.LLM_API_KEY = "test-key-for-validation";
    process.env.MAX_WS_CONNECTIONS = "2";
    // Generous auth deadline so it doesn't interfere with the cap assertions.
    process.env.WS_AUTH_DEADLINE_MS = "10000";

    const app = makeWsApp(tmpDir);
    const server = serveHttp((req, env) => app.fetch(req, env), { port: 0 });
    const { port } = server;

    try {
      // Fill the cap (2 connections), authenticating each so they stay open.
      const ws1 = await openWs(port);
      await authenticate(ws1);
      const ws2 = await openWs(port);
      await authenticate(ws2);

      // Third connection is over the cap → server closes it with 1013.
      const ws3 = await openWs(port);
      const closeEvt3 = await waitForClose(ws3, 3000);
      assertEquals(closeEvt3.code, 1013);

      // Free a slot; a new connection now succeeds (counter recovered).
      ws1.close();
      await waitForClose(ws1);
      // Small settle so onClose runs on the server before we reopen.
      await new Promise((r) => setTimeout(r, 100));

      const ws4 = await openWs(port);
      await authenticate(ws4);
      ws4.close();
      await waitForClose(ws4);
      ws2.close();
      await waitForClose(ws2);

      // After all sockets close, the live count returns to 0 (no leak).
      await new Promise((r) => setTimeout(r, 150));
      assertEquals(getLiveWsConnectionCount(), 0);
    } finally {
      delete process.env.MAX_WS_CONNECTIONS;
      delete process.env.WS_AUTH_DEADLINE_MS;
      await server.shutdown();
      await fs.rm(tmpDir, { recursive: true }).catch(() => {});
    }
  },
});

test({
  name: "ws live-count released on abnormal pre-auth closes (Finding 3)",
  fn: async () => {
    const tmpDir = await makeTempDir({ prefix: "ws-leak-" });
    process.env.PASSPHRASE = "test-pass";
    process.env.LLM_API_KEY = "test-key-for-validation";
    process.env.WS_AUTH_DEADLINE_MS = "10000";

    const app = makeWsApp(tmpDir);
    const server = serveHttp((req, env) => app.fetch(req, env), { port: 0 });
    const { port } = server;

    try {
      // Failed auth → 4001
      const wsBad = await openWs(port);
      wsBad.send(JSON.stringify({ type: "auth", passphrase: "wrong" }));
      await waitForClose(wsBad);

      // Oversized pre-auth → 1009
      const wsBig = await openWs(port);
      wsBig.send(JSON.stringify({ type: "auth", passphrase: "x".repeat(5000) }));
      await waitForClose(wsBig);

      // Binary pre-auth → 1003
      const wsBin = await openWs(port);
      wsBin.send(new Uint8Array(6000));
      await waitForClose(wsBin);

      // Each admitted then released exactly once — count back to 0.
      await new Promise((r) => setTimeout(r, 150));
      assertEquals(getLiveWsConnectionCount(), 0);
    } finally {
      delete process.env.WS_AUTH_DEADLINE_MS;
      await server.shutdown();
      await fs.rm(tmpDir, { recursive: true }).catch(() => {});
    }
  },
});

test({
  name: "ws slots",
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "ws-slots-" });
    process.env.PASSPHRASE = "test-pass";
    process.env.MAX_WS_CONNECTIONS = "2";
    const app = makeWsApp(tmpDir);
    const server = serveHttp((req, env) => app.fetch(req, env), { port: 0 });
    const { port } = server;
    const url = `http://localhost:${port}/api/ws`;
    const until = async (done: () => boolean) => {
      for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
    };
    const closeAll = async (...sockets: WebSocket[]) => {
      for (const ws of sockets) ws.close();
      await until(() => getLiveWsConnectionCount() === 0);
      assertEquals(getLiveWsConnectionCount(), 0);
    };

    try {
      await t.step("requests that are not upgraded hold no slot", async () => {
        const upgrade = { Connection: "Upgrade", Upgrade: "websocket" };
        for (const init of [{}, { method: "HEAD" }, { headers: upgrade }]) {
          for (let i = 0; i < 3; i++) {
            const res = await fetch(url, init);
            await res.body?.cancel();
            assertEquals(res.status, 404);
          }
        }
        assertEquals(getLiveWsConnectionCount(), 0);
        const ws = await openWs(port);
        await authenticate(ws);
        assertEquals(getLiveWsConnectionCount(), 1);
        await closeAll(ws);
      });

      await t.step("connections that open at the same time respect the cap", async () => {
        const sockets = await Promise.all(Array.from({ length: 8 }, () => openWs(port)));
        assertEquals(getLiveWsConnectionCount(), 2);
        await until(() => sockets.filter((ws) => ws.readyState === WebSocket.CLOSED).length === 6);
        assertEquals(sockets.filter((ws) => ws.readyState === WebSocket.OPEN).length, 2);
        for (const ws of sockets.filter((ws) => ws.readyState !== WebSocket.OPEN)) {
          assertEquals((await waitForClose(ws)).code, 1013);
        }
        await closeAll(...sockets);
      });

      await t.step("a new connection replaces the oldest unauthenticated one", async () => {
        const oldest = await openWs(port);
        const first = await openWs(port);
        const second = await openWs(port);
        assertEquals((await waitForClose(oldest)).code, 1013);
        await authenticate(first);
        const third = await openWs(port);
        assertEquals((await waitForClose(second)).code, 1013);
        await authenticate(third);

        const refused = await openWs(port);
        assertEquals((await waitForClose(refused)).code, 1013);
        assertEquals(first.readyState, WebSocket.OPEN);
        assertEquals(third.readyState, WebSocket.OPEN);
        assertEquals(getLiveWsConnectionCount(), 2);
        await closeAll(first, third);
      });

      await t.step("a message above 1 MiB closes the connection", async () => {
        const ws = await openWs(port);
        await authenticate(ws);
        // The longest chat message in its longest JSON form still arrives.
        ws.send(JSON.stringify({ type: "unknown", message: "\u0001".repeat(100_000) }));
        ws.send("no JSON");
        assertEquals((await readMessage(ws)).detail, "Invalid JSON");
        ws.send(" ".repeat(1024 * 1024));
        assertEquals((await readMessage(ws)).detail, "Invalid JSON");
        ws.send(new Uint8Array(1024 * 1024 + 1));
        assertEquals((await waitForClose(ws)).code, 1009);
        await closeAll(ws);
      });

      await t.step("a client that does not read the answers is disconnected", async () => {
        const key = "dGhlIHNhbXBsZSBub25jZQ==";
        const socket = connect(port, "localhost");
        socket.pause();
        socket.on("error", () => {});
        socket.write(
          "GET /api/ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
            `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${key}\r\n\r\n`,
        );
        await until(() => getLiveWsConnectionCount() === 1);
        assertEquals(getLiveWsConnectionCount(), 1);
        // Masked ping frames; the server answers each one with a pong of the same size.
        const ping = Buffer.concat([Buffer.from([0x89, 0xfd, 0, 0, 0, 0]), Buffer.alloc(125)]);
        for (let i = 0; i < 300 && getLiveWsConnectionCount() === 1; i++) {
          socket.write(Buffer.alloc(1000 * ping.length, ping));
          await new Promise((r) => setTimeout(r, 10));
        }
        assertEquals(getLiveWsConnectionCount(), 0);
        socket.destroy();
      });
    } finally {
      delete process.env.MAX_WS_CONNECTIONS;
      await server.shutdown();
      await fs.rm(tmpDir, { recursive: true }).catch(() => {});
    }
  },
});

test("ws slot is released once when an error comes before the close", async () => {
  // Bun reports a broken connection only as a close, so call the handlers directly.
  const opened: WSEvents[] = [];
  const server = {
    upgrade: (_req: Request, options: { data: { events: WSEvents } }) =>
      opened.push(options.data.events),
  };
  const app = makeWsApp("/nonexistent");
  const ws = { readyState: 1, send: () => {}, close: () => {} } as unknown as WSContext;
  for (let i = 0; i < 2; i++) {
    await app.fetch(new Request("http://localhost/api/ws"), { server });
    opened[i]!.onOpen!(new Event("open"), ws);
  }
  assertEquals(getLiveWsConnectionCount(), 2);

  opened[0]!.onError!(new Event("error"), ws);
  assertEquals(getLiveWsConnectionCount(), 1);
  opened[0]!.onClose!(new CloseEvent("close"), ws);
  assertEquals(getLiveWsConnectionCount(), 1);

  opened[1]!.onClose!(new CloseEvent("close"), ws);
  assertEquals(getLiveWsConnectionCount(), 0);
  opened[1]!.onError!(new Event("error"), ws);
  assertEquals(getLiveWsConnectionCount(), 0);
});
