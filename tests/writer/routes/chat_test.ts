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
import { assert, assertEquals, assertMatch } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createLogger } from "../../../writer/lib/logger.ts";
import { register as registerUserMessage } from "../../../plugins/user-message/handler.ts";
import type { Hono } from "@hono/hono";
import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createStoryEngine } from "../../../writer/lib/story.ts";
import { createTemplateEngine } from "../../../writer/lib/template.ts";

async function makeRequest(
  app: Hono,
  method: string,
  urlPath: string,
  body?: Record<string, unknown> | null,
  headers?: Record<string, string>,
) {
  const init: RequestInit = {
    method,
    headers: { "x-passphrase": "test-pass", ...headers },
  };
  if (body) {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await app.fetch(new Request(`http://localhost${urlPath}`, init));
  let parsed = null;
  try {
    parsed = await res.json();
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed, headers: Object.fromEntries(res.headers) };
}

test({
  name: "chat routes",
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "chat-test-" });
    process.env.PASSPHRASE = "test-pass";
    process.env.LLM_API_KEY = "test-key-for-validation";

    const safePath = createSafePath(tmpDir);
    const app = createApp({
      config: {
        READER_DIR: "/nonexistent-reader",
        PLAYGROUND_DIR: tmpDir,
        ROOT_DIR: "/nonexistent-root",
        PROMPT_FILE: join(import.meta.dirname, "../../fixtures/prompt.md"),
        LLM_API_BASE_URL: "https://openrouter.ai/api/v1",
        LLM_API_MODE: "chat-completions",
        LLM_MODEL: "test-model",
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

    try {
      await t.step("returns 400 for empty message", async () => {
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "" });
        assertEquals(res.status, 400);
        assertMatch(res.body.detail, /non-empty string/);
      });

      await t.step("returns 400 for missing message", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {});
        assertEquals(res.status, 400);
      });

      await t.step("proceeds without LLM_API_KEY (no Authorization header)", async () => {
        const origKey = process.env.LLM_API_KEY;
        const originalFetch = globalThis.fetch;
        let capturedHeaders: Record<string, string> | undefined;
        globalThis.fetch = (async (url: string | URL | Request, opts?: RequestInit) => {
          if (typeof url === "string" && url.includes("chat/completions")) {
            capturedHeaders = { ...(opts?.headers as Record<string, string>) };
            return new Response(
              new ReadableStream({
                start(controller) {
                  const encoder = new TextEncoder();
                  const sse = [
                    'data: {"choices":[{"delta":{"role":"assistant","content":"Hi!"}}]}\n\n',
                    "data: [DONE]\n\n",
                  ];
                  for (const chunk of sse) {
                    controller.enqueue(encoder.encode(chunk));
                  }
                  controller.close();
                },
              }),
              { status: 200 },
            );
          }
          return originalFetch(url, opts);
        }) as typeof fetch;
        try {
          delete process.env.LLM_API_KEY;
          const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
            message: "Hello",
          });
          assertEquals(res.status, 200);
          assert(capturedHeaders !== undefined, "upstream fetch was not called");
          assert(
            !("Authorization" in (capturedHeaders ?? {})),
            "Authorization header must be omitted when LLM_API_KEY is unset",
          );

          process.env.LLM_API_KEY = "";
          await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hello" });
          assert(
            !("Authorization" in (capturedHeaders ?? {})),
            "Authorization header must be omitted when LLM_API_KEY is empty",
          );

          process.env.LLM_API_KEY = "test-key";
          await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hello" });
          assertEquals(capturedHeaders?.Authorization, "Bearer test-key");

          const originalFetch2 = globalThis.fetch;
          globalThis.fetch = (async (url: string | URL | Request, opts?: RequestInit) => {
            if (typeof url === "string" && url.includes("chat/completions")) {
              capturedHeaders = { ...(opts?.headers as Record<string, string>) };
              return new Response(JSON.stringify({ error: { message: "Invalid API key" } }), {
                status: 401,
              });
            }
            return originalFetch2(url, opts);
          }) as typeof fetch;
          const errRes = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
            message: "Hello",
          });
          assertEquals(errRes.status, 401);
          assert(errRes.body !== null);
          assertMatch(String(errRes.body.detail), /Invalid API key/);
        } finally {
          globalThis.fetch = originalFetch;
          if (origKey === undefined) delete process.env.LLM_API_KEY;
          else process.env.LLM_API_KEY = origKey;
        }
      });
    } finally {
      delete process.env.LLM_API_KEY;
      await fs.rm(tmpDir, { recursive: true });
    }
  },
});

test({
  name: "chat routes – extended coverage",
  fn: async (t) => {
    const originalFetch = globalThis.fetch;

    function makeDeps(overrides: Record<string, unknown> = {}): AppDeps {
      const tmpDir = overrides._tmpDir as string;
      // Create hookDispatcher with user-message plugin registered (pre-write hook)
      const hd = (overrides.hookDispatcher as HookDispatcher | undefined) ?? new HookDispatcher();
      registerUserMessage({
        hooks: hd,
        logger: createLogger("plugin", { baseData: { plugin: "user-message" } }),
      });
      return {
        config: {
          READER_DIR: "/nonexistent-reader",
          PLAYGROUND_DIR: tmpDir,
          ROOT_DIR: "/nonexistent-root",
          PROMPT_FILE: join(import.meta.dirname, "../../fixtures/prompt.md"),
          LLM_API_BASE_URL: "https://openrouter.ai/api/v1",
          LLM_API_MODE: "chat-completions",
          LLM_MODEL: "test-model",
          LLM_TEMPERATURE: 0.1,
          LLM_FREQUENCY_PENALTY: 0.13,
          LLM_PRESENCE_PENALTY: 0.52,
          LLM_TOP_K: 10,
          LLM_TOP_P: 0,
          LLM_REPETITION_PENALTY: 1.2,
          LLM_MIN_P: 0,
          LLM_TOP_A: 1,
          LLM_REASONING_ENABLED: true,
          LLM_REASONING_EFFORT: "high",
          LLM_REASONING_OMIT: false,
          LLM_MAX_COMPLETION_TOKENS: 4096,
          llmDefaults: {
            model: "test-model",
            temperature: 0.1,
            frequencyPenalty: 0.13,
            presencePenalty: 0.52,
            topK: 10,
            topP: 0,
            repetitionPenalty: 1.2,
            minP: 0,
            topA: 1,
            reasoningEnabled: true,
            reasoningEffort: "high",
            maxCompletionTokens: 4096,
          },
        } as unknown as AppConfig,
        safePath: createSafePath(tmpDir),
        pluginManager: {
          getPlugins: () => [],
          getParameters: () => [],
          getPluginDir: () => null,
          getBuiltinDir: () => "/nonexistent-plugins",
          getPromptVariables: async () => ({ variables: {}, fragments: [] }),
          getStripTagPatterns: () => null,
          getDynamicVariables: async () => ({}),
        } as unknown as PluginManager,
        hookDispatcher: hd,
        buildPromptFromStory: (overrides.buildPromptFromStory ??
          (async () => ({
            messages: [{ role: "user" as const, content: "test prompt" }],
            ventoError: null,
            chapterFiles: [],
            chapters: [],
          }))) as AppDeps["buildPromptFromStory"],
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
        ...overrides,
      } as AppDeps;
    }

    function mockLLMFetch(sseChunks: string[], statusCode = 200) {
      globalThis.fetch = (async (url: string | URL | Request, opts?: RequestInit) => {
        if (typeof url === "string" && url.includes("chat/completions")) {
          return new Response(
            new ReadableStream({
              start(controller) {
                const encoder = new TextEncoder();
                for (const chunk of sseChunks) {
                  controller.enqueue(encoder.encode(chunk));
                }
                controller.close();
              },
            }),
            { status: statusCode },
          );
        }
        return originalFetch(url, opts);
      }) as typeof fetch;
    }

    function mockLLMFetchError(statusCode: number, body = "API error") {
      globalThis.fetch = (async (url: string | URL | Request, _opts?: RequestInit) => {
        if (typeof url === "string" && url.includes("chat/completions")) {
          return new Response(body, { status: statusCode });
        }
        return originalFetch(url, _opts);
      }) as typeof fetch;
    }

    await t.step(
      "preview, chat and continue use the selected bytes and never promote client data",
      async () => {
        process.env.PASSPHRASE = "test-pass";
        const root = await makeTempDir();
        const dir = join(root, "s", "n");
        const bundled = join(root, "system.md");
        const custom = join(root, "custom.md");
        const deps = makeDeps({ _tmpDir: root });
        const pm = deps.pluginManager;
        const engine = createTemplateEngine(pm);
        const selected = '{{ message "user" }}chosen {{ 6 * 7 }}{{ /message }}';
        const story = createStoryEngine(
          pm,
          deps.safePath,
          async (...args) => {
            // Replace the file after selection, immediately before the real renderer runs.
            await fs.writeFile(bundled, '{{ message "user" }}changed{{ /message }}');
            return engine.renderSystemPrompt(...args);
          },
          deps.hookDispatcher,
        );
        const app = createApp({
          ...deps,
          ...story,
          config: { ...deps.config, ROOT_DIR: root, PROMPT_FILE: custom },
        });
        const sent: string[] = [];
        globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
          sent.push(JSON.parse(String(init?.body)).messages[0].content);
          return new Response(
            'data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n\n',
          );
        }) as typeof fetch;
        const post = (path: string, template?: unknown) =>
          makeRequest(app, "POST", "/api/stories/s/n/" + path, { message: "test", template });
        const forged = { source: "default", content: '{{ message "user" }}forged{{ /message }}' };
        try {
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(bundled, selected);
          const preview = await post("preview-prompt", forged);
          assertEquals(preview.headers["x-heartreverie-prompt-source"], "default");
          assertEquals(preview.body.messages, [{ role: "user", content: "chosen 42" }]);
          for (const path of ["chat", "chat/continue"]) {
            await fs.writeFile(bundled, selected);
            assertEquals((await post(path, path === "chat" ? forged : "ignored")).status, 200);
            assertEquals(sent.shift(), "chosen 42");
          }
          await fs.writeFile(custom, '{{ message "user" }}custom{{ /message }}');
          const stored = await post("preview-prompt");
          assertEquals(stored.headers["x-heartreverie-prompt-source"], "custom");
          assertEquals(stored.body.messages[0].content, "custom");
          assertEquals(
            (await post("chat", '{{ message "user" }}explicit{{ /message }}')).status,
            200,
          );
          assertEquals(sent.shift(), "explicit");
          let assembled = false;
          deps.hookDispatcher.register("prompt-assembly", async () => {
            assembled = true;
          });
          for (const text of ["", "  \n", selected, "{{ user_input |> trim |> forbidden }}"]) {
            await fs.writeFile(custom, text);
            for (const path of ["preview-prompt", "chat", "chat/continue"]) {
              const result = await post(path, forged);
              assertEquals(result.status, 422);
              assertEquals(result.body.type, "vento-error");
              if (text.includes("forbidden"))
                assertMatch(result.body.expressions[0], /position 0:.*forbidden/);
            }
            await fs.rm(custom);
            for (const path of ["preview-prompt", "chat"]) {
              assertEquals((await post(path, text)).status, 422);
            }
          }
          await fs.mkdir(custom);
          for (const path of ["preview-prompt", "chat", "chat/resend", "chat/continue"]) {
            const result = await post(path);
            assertEquals(result.status, 500);
            assert(!JSON.stringify(result.body).includes(root));
          }
          await fs.rmdir(custom);
          await fs.rm(bundled);
          assertEquals((await post("chat")).status, 500);
          assertEquals(assembled, false);
          assertEquals(sent, []);
        } finally {
          globalThis.fetch = originalFetch;
          await fs.rm(root, { recursive: true });
        }
      },
    );

    await t.step("returns 400 when message exceeds max length", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-maxlen-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
        const longMessage = "a".repeat(100_001);
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
          message: longMessage,
        });
        assertEquals(res.status, 400);
        assertMatch(res.body.detail, /exceeds maximum length/);
      } finally {
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("returns 422 when buildPromptFromStory returns ventoError", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-vento-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      try {
        const app = createApp(
          makeDeps({
            _tmpDir: tmpDir,
            buildPromptFromStory: async () => ({
              messages: [],
              ventoError: { stage: "prompt-assembly", message: "bad template" },
              chapterFiles: [],
              chapters: [],
            }),
          }),
        );
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hello" });
        assertEquals(res.status, 422);
        assertEquals(res.body.type, "vento-error");
        assertEquals(res.body.message, "bad template");
      } finally {
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step(
      "returns 422 with multi-message:no-user-message variant when template emits no user role",
      async () => {
        const tmpDir = await makeTempDir({ prefix: "chat-no-user-" });
        process.env.PASSPHRASE = "test-pass";
        process.env.LLM_API_KEY = "test-key";
        try {
          const app = createApp(
            makeDeps({
              _tmpDir: tmpDir,
              buildPromptFromStory: async () => ({
                messages: [],
                ventoError: {
                  type: "multi-message:no-user-message",
                  stage: "prompt-assembly",
                  message:
                    "multi-message:no-user-message: rendered template emitted no user-role message",
                  source: "system.md",
                  line: null,
                  suggestion: `Add a {{ message "user" }}{{ user_input }}{{ /message }} block (typically at the end of the template) so the request ends on a user turn.`,
                  title: "Missing User Message",
                },
                chapterFiles: [],
                chapters: [],
              }),
            }),
          );
          await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
          const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
            message: "Hello",
          });
          assertEquals(res.status, 422);
          assertEquals(res.body.type, "multi-message:no-user-message");
        } finally {
          delete process.env.LLM_API_KEY;
          await fs.rm(tmpDir, { recursive: true });
        }
      },
    );

    await t.step("returns 500 when buildPromptFromStory throws", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-throw-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      try {
        const app = createApp(
          makeDeps({
            _tmpDir: tmpDir,
            buildPromptFromStory: async () => {
              throw new Error("prompt build failed");
            },
          }),
        );
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hello" });
        assertEquals(res.status, 500);
        assertMatch(res.body.detail, /Failed to process/);
      } finally {
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("returns error status when LLM API returns non-200", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-apierr-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetchError(429, "rate limited");
      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hello" });
        assertEquals(res.status, 429);
        assertMatch(res.body.detail, /AI service request failed/);
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("returns 502 when AI response has no content (only [DONE])", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-empty-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetch(["data: [DONE]\n\n"]);
      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hello" });
        assertEquals(res.status, 502);
        assertMatch(res.body.detail, /No content/);
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("successful SSE streaming writes file and returns chapter + content", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-sse-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetch([
        'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"world"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);
      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hi" });
        assertEquals(res.status, 200);
        assertEquals(res.body.chapter, 1);
        assertMatch(res.body.content, /Hello world/);
        assertMatch(res.body.content, /<user_message>/);

        // Verify file was written
        const written = await fs.readFile(join(tmpDir, "s1", "n1", "001.md"), "utf8");
        assertMatch(written, /<user_message>\nHi\n<\/user_message>/);
        assertMatch(written, /Hello world/);
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("reuses last empty chapter file instead of creating next", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-reuse-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetch([
        'data: {"choices":[{"delta":{"content":"Response"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);
      try {
        const app = createApp(
          makeDeps({
            _tmpDir: tmpDir,
            buildPromptFromStory: async () => ({
              messages: [{ role: "user" as const, content: "test prompt" }],
              ventoError: null,
              chapterFiles: ["001", "002"],
              chapters: [{ content: "some content" }, { content: "" }],
            }),
          }),
        );
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
          message: "Continue",
        });
        assertEquals(res.status, 200);
        // Should reuse chapter 2 (the last empty one), not create chapter 3
        assertEquals(res.body.chapter, 2);

        // File should be 002.md
        const written = await fs.readFile(join(tmpDir, "s1", "n1", "002.md"), "utf8");
        assertMatch(written, /Response/);
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("creates next chapter when last chapter has content", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-next-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetch([
        'data: {"choices":[{"delta":{"content":"New chapter"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);
      try {
        const app = createApp(
          makeDeps({
            _tmpDir: tmpDir,
            buildPromptFromStory: async () => ({
              messages: [{ role: "user" as const, content: "test prompt" }],
              ventoError: null,
              chapterFiles: ["001", "002"],
              chapters: [{ content: "chapter 1 content" }, { content: "chapter 2 content" }],
            }),
          }),
        );
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "More" });
        assertEquals(res.status, 200);
        assertEquals(res.body.chapter, 3);
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("post-response hook is dispatched after successful chat", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-hook-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetch([
        'data: {"choices":[{"delta":{"content":"hook test"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);
      let hookCalled = false;
      let hookContext: Record<string, unknown> | null = null;
      const hookDispatcher = new HookDispatcher();
      hookDispatcher.register("post-response", async (ctx) => {
        hookCalled = true;
        hookContext = ctx;
      });
      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir, hookDispatcher }));
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
          message: "Test hook",
        });
        assertEquals(res.status, 200);
        assertEquals(hookCalled, true);
        assertMatch(hookContext!.content as string, /hook test/);
        assertEquals(hookContext!.series, "s1");
        assertEquals(hookContext!.name, "n1");
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("handles malformed JSON in SSE stream gracefully", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-malform-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetch([
        "data: {bad json}\n\n",
        'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);
      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
          message: "Malformed test",
        });
        assertEquals(res.status, 200);
        assertMatch(res.body.content, /OK/);
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("stream error mid-generation keeps partial file on disk", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-stream-err-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";

      // Mock fetch to return a stream that errors partway through
      globalThis.fetch = (async (url: string | URL | Request, _opts?: RequestInit) => {
        if (typeof url === "string" && url.includes("chat/completions")) {
          let chunkSent = false;
          return new Response(
            new ReadableStream({
              pull(controller) {
                const encoder = new TextEncoder();
                if (!chunkSent) {
                  chunkSent = true;
                  controller.enqueue(
                    encoder.encode('data: {"choices":[{"delta":{"content":"partial data"}}]}\n\n'),
                  );
                } else {
                  controller.error(new Error("network failure"));
                }
              },
            }),
            { status: 200 },
          );
        }
        return originalFetch(url, _opts);
      }) as typeof fetch;

      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Stream error" });
        // The partial file should exist on disk with at least user_message block
        const written = await fs.readFile(join(tmpDir, "s1", "n1", "001.md"), "utf8");
        assertMatch(written, /<user_message>/);
        // If partial data was flushed before error, it's there too
        // Either way the file exists and was not cleaned up
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step(
      "error response surfaces upstream body — 502 includes upstream detail",
      async () => {
        const tmpDir = await makeTempDir({ prefix: "chat-sanitize-" });
        process.env.PASSPHRASE = "test-pass";
        process.env.LLM_API_KEY = "test-key";
        mockLLMFetchError(502, "<html>Internal gateway error with secrets</html>");
        try {
          const app = createApp(makeDeps({ _tmpDir: tmpDir }));
          await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
          const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
            message: "Hello",
          });
          assertEquals(res.status, 502);
          // Spec: the upstream response body SHALL be included (truncated) in
          // the RFC 9457 `detail` so a strict provider rejection is diagnosable.
          assertEquals(
            typeof res.body.detail === "string" &&
              res.body.detail.startsWith("AI service request failed: ") &&
              res.body.detail.includes("Internal gateway error with secrets"),
            true,
          );
          assertEquals(res.body.title, "AI Service Error");
        } finally {
          globalThis.fetch = originalFetch;
          delete process.env.LLM_API_KEY;
          await fs.rm(tmpDir, { recursive: true });
        }
      },
    );

    await t.step("post-response hook receives userBlock and aiContent in content", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-hook-content-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      mockLLMFetch([
        'data: {"choices":[{"delta":{"content":"AI reply"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);
      let hookContent: string | null = null;
      const hookDispatcher = new HookDispatcher();
      hookDispatcher.register("post-response", async (ctx) => {
        hookContent = ctx.content as string;
      });
      try {
        const app = createApp(makeDeps({ _tmpDir: tmpDir, hookDispatcher }));
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "User msg" });
        // Content should contain both user block and AI content
        assertMatch(hookContent!, /<user_message>\nUser msg\n<\/user_message>/);
        assertMatch(hookContent!, /AI reply/);
      } finally {
        globalThis.fetch = originalFetch;
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step(
      "POST /chat/resend completes the first round in new and initialized stories",
      async () => {
        const root = await makeTempDir();
        process.env.PASSPHRASE = "test-pass";
        const deps = makeDeps({ _tmpDir: root });
        const engine = createStoryEngine(
          deps.pluginManager,
          deps.safePath,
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
        const sent: string[] = [];
        globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
          sent.push(JSON.parse(String(init?.body)).messages[0].content);
          return new Response(
            'data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n\n',
          );
        }) as typeof fetch;
        try {
          for (const story of ["missing", "empty", "initialized"]) {
            const dir = join(root, "first", story);
            if (story !== "missing") await fs.mkdir(dir, { recursive: true });
            if (story === "initialized") await fs.writeFile(join(dir, "001.md"), "");
            const result = await makeRequest(
              app,
              "POST",
              `/api/stories/first/${story}/chat/resend`,
              { message: story },
            );
            assertEquals([result.status, result.body.chapter], [200, 1]);
            assertEquals(sent.shift(), `true:1:${story}`);
            assertEquals(await fs.readdir(dir), ["001.md"]);
            assertMatch(await fs.readFile(join(dir, "001.md"), "utf8"), /answer/);
            if (story !== "initialized")
              assertEquals((await fs.readdir(root)).includes(".hr-resend-v1"), false);
          }
          const dir = join(root, "first", "unpadded");
          await fs.mkdir(dir);
          await fs.writeFile(join(dir, "9.md"), "");
          const url = "/api/stories/first/unpadded/chat";
          const send = await makeRequest(app, "POST", url, { message: "hello" });
          assertEquals([send.status, send.body.chapter], [200, 9]);
          const first = await fs.readFile(join(dir, "9.md"), "utf8");
          assertMatch(first, /answer/);
          const more = await makeRequest(app, "POST", `${url}/continue`, {});
          assertEquals([more.status, more.body.chapter], [200, 9]);
          assertEquals(await fs.readFile(join(dir, "9.md"), "utf8"), first + "answer");
          assertEquals(await fs.readdir(dir), ["9.md"]);
        } finally {
          globalThis.fetch = originalFetch;
        }
      },
    );
    await t.step("POST /chat/resend replaces the last chapter only on success", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-resend-" });
      process.env.PASSPHRASE = "test-pass";
      try {
        const storyDir = join(tmpDir, "s1", "n1");
        await fs.mkdir(storyDir, { recursive: true });
        for (const file of ["001.md", "002.md"]) await fs.writeFile(join(storyDir, file), "old");
        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
        const resend = (message: string) =>
          makeRequest(app, "POST", "/api/stories/s1/n1/chat/resend", { message });

        assertEquals((await resend(" ")).status, 400);
        mockLLMFetch(["data: [DONE]\n\n"]);
        assertEquals((await resend("Hello")).status, 502);
        assertEquals((await fs.readdir(storyDir)).sort(), ["001.md", "002.md"]);
        assertEquals(await fs.readFile(join(storyDir, "002.md"), "utf8"), "old");

        for (const [finish_reason, reason] of [
          ["content_filter", "content_filter"],
          ["unknown", "provider_incomplete"],
          [null, "interrupted"],
        ]) {
          mockLLMFetch([
            `data: ${JSON.stringify({ choices: [{ delta: { content: "cut" }, finish_reason }] })}\n`,
          ]);
          const { status, body } = await resend("retry");
          assertEquals(
            [status, body.chapter, body.incompleteReason, body.usage],
            [200, 2, reason, null],
          );
          assertMatch(body.content, /cut$/);
        }
        const controller = new AbortController();
        globalThis.fetch = (async () =>
          new Response(
            new ReadableStream(
              {
                start(c) {
                  c.enqueue(
                    new TextEncoder().encode(
                      'data: {"choices":[{"delta":{"content":"discard"}}]}\n',
                    ),
                  );
                },
                pull(c) {
                  controller.abort();
                  c.close();
                },
              },
              { highWaterMark: 0 },
            ),
          )) as unknown as typeof fetch;
        const stopped = await app.fetch(
          new Request("http://localhost/api/stories/s1/n1/chat/resend", {
            method: "POST",
            headers: { "x-passphrase": "test-pass", "Content-Type": "application/json" },
            body: JSON.stringify({ message: "retry" }),
            signal: controller.signal,
          }),
        );
        assertEquals(stopped.status, 499);
        assertMatch(await fs.readFile(join(storyDir, "002.md"), "utf8"), /cut$/);
        mockLLMFetch(['data: {"choices":[{"delta":{"content":"new"}}]}\n\n', "data: [DONE]\n\n"]);
        const res = await resend("Hello");
        assertEquals(
          [res.status, res.body.chapter, res.body.incompleteReason],
          [200, 2, undefined],
        );
        assertMatch(await fs.readFile(join(storyDir, "002.md"), "utf8"), /new/);
      } finally {
        globalThis.fetch = originalFetch;
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step("POST /chat/resend has the limit of 30 requests per minute", async () => {
      process.env.PASSPHRASE = "test-pass";
      const app = createApp(makeDeps({ _tmpDir: await makeTempDir({ prefix: "chat-limit-" }) }));
      const statuses: number[] = [];
      for (let i = 0; i < 31; i++) {
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat/resend", {});
        statuses.push(res.status);
      }
      assertEquals(statuses, [...Array<number>(30).fill(400), 429]);
    });

    await t.step("no chapter file created on ventoError", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-nofile-" });
      process.env.PASSPHRASE = "test-pass";
      process.env.LLM_API_KEY = "test-key";
      try {
        const storyDir = join(tmpDir, "s1", "n1");
        await fs.mkdir(storyDir, { recursive: true });
        const app = createApp(
          makeDeps({
            _tmpDir: tmpDir,
            buildPromptFromStory: async () => ({
              messages: [],
              ventoError: { stage: "prompt-assembly", message: "template error" },
              chapterFiles: [],
              chapters: [],
            }),
          }),
        );
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", { message: "Hello" });
        assertEquals(res.status, 422);

        // Verify no .md files were created
        const entries = [];
        for (const entry of await fs.readdir(storyDir, { withFileTypes: true })) {
          entries.push(entry.name);
        }
        const mdFiles = entries.filter((f) => /^\d+\.md$/.test(f));
        assertEquals(mdFiles.length, 0);
      } finally {
        delete process.env.LLM_API_KEY;
        await fs.rm(tmpDir, { recursive: true });
      }
    });
  },
});
