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
import { assertSpyCalls, stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import type { Hono } from "@hono/hono";
import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";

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
  name: "prompt routes",
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "prompt-test-" });
    process.env.PASSPHRASE = "test-pass";

    const safePath = createSafePath(tmpDir);

    // Write a system.md template for GET /api/template
    await fs.writeFile(join(tmpDir, "system.md"), "You are a storyteller.");

    const promptFile = join(tmpDir, "_prompts", "custom.md");

    const app = createApp({
      config: {
        READER_DIR: "/nonexistent-reader",
        PLAYGROUND_DIR: tmpDir,
        ROOT_DIR: tmpDir,
        PROMPT_FILE: promptFile,
        PROMPT_REMAPPED: true,
      } as unknown as AppConfig,
      safePath,
      pluginManager: {
        getPlugins: () => [],
        getParameters: () => [],
        getPluginDir: () => null,
        getBuiltinDir: () => "/nonexistent-plugins",
        getPromptVariables: async () => ({ variables: { testVar: "val" }, fragments: [] }),
        getStripTagPatterns: () => null,
      } as unknown as PluginManager,
      hookDispatcher: new HookDispatcher(),
      buildPromptFromStory: async (_series, _name, _dir, _msg, _tpl) =>
        ({
          messages: [
            { role: "system" as const, content: "rendered system prompt" },
            { role: "user" as const, content: "Hello world" },
          ],
          previousContext: [{ content: "ch1" }],
          isFirstRound: false,
          ventoError: null,
          misspelledVariables: [{ name: "user_inptu", suggestion: "user_input" }],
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
      await t.step("GET /api/template falls back to system.md with source default", async () => {
        const res = await makeRequest(app, "GET", "/api/template");
        assertEquals(res.status, 200);
        assertEquals(res.body.content, "You are a storyteller.");
        assertEquals(res.body.source, "default");
      });

      await t.step("GET /api/template returns custom file with source custom", async () => {
        await fs.mkdir(join(tmpDir, "_prompts"), { recursive: true });
        await fs.writeFile(promptFile, "Custom template content");
        try {
          const res = await makeRequest(app, "GET", "/api/template");
          assertEquals(res.status, 200);
          assertEquals(res.body.content, "Custom template content");
          assertEquals(res.body.source, "custom");
        } finally {
          await fs.rm(promptFile);
        }
      });

      await t.step("GET /api/template returns 500 when template missing", async () => {
        const appNoTemplate = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: "/nonexistent-root",
            PROMPT_FILE: "/nonexistent-prompt",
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
        const res = await makeRequest(appNoTemplate, "GET", "/api/template");
        assertEquals(res.status, 500);
        assertEquals(res.body.detail, "Failed to read template");
      });

      await t.step("PUT /api/template writes file and returns ok", async () => {
        const putFile = join(tmpDir, "put-test", "system.md");
        const appPut = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: tmpDir,
            PROMPT_FILE: putFile,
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

        const res = await makeRequest(appPut, "PUT", "/api/template", {
          content: "Hello {{ user_input }}",
        });
        assertEquals(res.status, 200);
        assertEquals(res.body.ok, true);
        const written = await fs.readFile(putFile, "utf8");
        assertEquals(written, "Hello {{ user_input }}");
      });

      await t.step("PUT /api/template rejects unsafe template with 422", async () => {
        const res = await makeRequest(app, "PUT", "/api/template", {
          content: "{{ process.env.SECRET }}",
        });
        assertEquals(res.status, 422);
        assert(Array.isArray(res.body.expressions));
        assert(res.body.expressions.length > 0);
      });

      await t.step("PUT /api/template rejects empty content with 400", async () => {
        const res = await makeRequest(app, "PUT", "/api/template", { content: "" });
        assertEquals(res.status, 400);
      });

      await t.step("PUT /api/template rejects oversized content with 400", async () => {
        const res = await makeRequest(app, "PUT", "/api/template", {
          content: "x".repeat(500_001),
        });
        assertEquals(res.status, 400);
        assertEquals(res.body.detail, "Template exceeds maximum length");
      });

      await t.step("PUT /api/template creates parent directories", async () => {
        const nestedFile = join(tmpDir, "deep", "nested", "dir", "system.md");
        const appNested = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: tmpDir,
            PROMPT_FILE: nestedFile,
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

        const res = await makeRequest(appNested, "PUT", "/api/template", {
          content: "nested template",
        });
        assertEquals(res.status, 200);
        assertEquals(res.body.ok, true);
        const written = await fs.readFile(nestedFile, "utf8");
        assertEquals(written, "nested template");
      });

      await t.step("DELETE /api/template removes file and returns ok", async () => {
        const delFile = join(tmpDir, "del-test", "system.md");
        await fs.mkdir(join(tmpDir, "del-test"), { recursive: true });
        await fs.writeFile(delFile, "to be deleted");
        const appDel = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: tmpDir,
            PROMPT_FILE: delFile,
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

        const res = await makeRequest(appDel, "DELETE", "/api/template");
        assertEquals(res.status, 200);
        assertEquals(res.body.ok, true);
        let exists = true;
        try {
          await fs.stat(delFile);
        } catch {
          exists = false;
        }
        assertEquals(exists, false);
      });

      await t.step("DELETE /api/template is idempotent when file missing", async () => {
        const missingFile = join(tmpDir, "no-such-file.md");
        const appMissing = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: tmpDir,
            PROMPT_FILE: missingFile,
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

        const res = await makeRequest(appMissing, "DELETE", "/api/template");
        assertEquals(res.status, 200);
        assertEquals(res.body.ok, true);
      });

      await t.step(
        "PUT /api/template leaves the file group-writable whatever the umask",
        async () => {
          await fs.rm(promptFile).catch(() => {});
          const mode = async () => (await fs.stat(promptFile)).mode & 0o777;
          const previous = process.umask(0o022);
          try {
            const save = () => makeRequest(app, "PUT", "/api/template", { content: "plain text" });
            assertEquals((await save()).status, 200);
            assertEquals(await mode(), 0o664, "new file");
            await fs.chmod(promptFile, 0o600);
            assertEquals((await save()).status, 200);
            assertEquals(await mode(), 0o664, "existing file");
          } finally {
            process.umask(previous);
            await fs.rm(promptFile).catch(() => {});
          }
        },
      );

      await t.step("PUT /api/template succeeds when the mode cannot be changed", async () => {
        await fs.writeFile(promptFile, "old");
        await fs.chmod(promptFile, 0o666);
        const chmod = stub(fs, "chmod", () => Promise.reject(new Error("EPERM")));
        try {
          const res = await makeRequest(app, "PUT", "/api/template", { content: "new text" });
          assertEquals(res.status, 200);
          assertSpyCalls(chmod, 1);
        } finally {
          chmod.restore();
        }
        assertEquals(await fs.readFile(promptFile, "utf8"), "new text");
        await fs.rm(promptFile);
      });

      await t.step("PUT /api/template returns 500 when the write fails", async () => {
        const write = stub(fs, "writeFile", () => Promise.reject(new Error("disk error")));
        try {
          const res = await makeRequest(app, "PUT", "/api/template", { content: "new text" });
          assertEquals(res.status, 500);
          assertEquals(res.body.detail, "Failed to save template");
        } finally {
          write.restore();
        }
      });

      await t.step("DELETE /api/template returns 500 on non-NotFound errors", async () => {
        const removeStub = stub(fs, "rm", () => Promise.reject(new Error("permission denied")));
        try {
          const res = await makeRequest(app, "DELETE", "/api/template");
          assertEquals(res.status, 500);
          assertEquals(res.body.detail, "Failed to delete template");
        } finally {
          removeStub.restore();
        }
      });

      await t.step(
        "status reports selection independently of syntax and contains no template data",
        async () => {
          const unauthorized = await app.request("/api/prompt-status");
          assertEquals(unauthorized.status, 401);
          assert(!("source" in (await unauthorized.json())));
          const check = async (source: string) => {
            const res = await makeRequest(app, "GET", "/api/prompt-status");
            assertEquals(res.status, 200);
            assertEquals(res.headers["cache-control"], "no-store");
            assertEquals(res.body, {
              readerOnly: false,
              restrictedSyntax: true,
              source,
              promptRemapped: true,
            });
          };
          await check("default");
          await fs.mkdir(join(tmpDir, "_prompts"), { recursive: true });
          await fs.writeFile(promptFile, "private {{ process }}");
          await check("custom");
          await fs.writeFile(promptFile, "  ");
          await check("unavailable");
          assertEquals((await makeRequest(app, "GET", "/api/template")).body, {
            source: "custom",
            content: "  ",
          });
          await fs.rm(promptFile);
          await fs.mkdir(promptFile);
          await check("unavailable");
          assertEquals((await makeRequest(app, "GET", "/api/template")).status, 500);
          await fs.rmdir(promptFile);
        },
      );

      await t.step("POST preview-prompt fails when neither file exists", async () => {
        await fs.rm(promptFile).catch(() => {});
        await fs.rename(join(tmpDir, "system.md"), join(tmpDir, "system.md.away"));
        try {
          const res = await makeRequest(app, "POST", "/api/stories/s1/n1/preview-prompt", {
            message: "Hello world",
          });
          assertEquals(res.status, 500);
          assert(!JSON.stringify(res.body).includes(tmpDir));
        } finally {
          await fs.rename(join(tmpDir, "system.md.away"), join(tmpDir, "system.md"));
        }
      });

      await t.step("POST preview-prompt returns rendered prompt", async () => {
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/preview-prompt", {
          message: "Hello world",
        });
        assertEquals(res.status, 200);
        assertEquals(res.body.messages, [
          { role: "system", content: "rendered system prompt" },
          { role: "user", content: "Hello world" },
        ]);
        assert(Array.isArray(res.body.fragments));
        assert(res.body.fragments.includes("testVar"));
        assertEquals(res.body.variables.isFirstRound, false);
        assertEquals(res.body.variables.previous_context, "1 chapters");
        assertEquals(res.body.misspelledVariables, [
          { name: "user_inptu", suggestion: "user_input" },
        ]);
      });

      await t.step("POST preview-prompt prefers request template override", async () => {
        let capturedTemplate: unknown;
        const appCapture = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: tmpDir,
            PROMPT_FILE: promptFile,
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
          buildPromptFromStory: async (_series, _name, _storyDir, _message, templateOverride) => {
            capturedTemplate = templateOverride;
            return {
              messages: [{ role: "user" as const, content: "rendered" }],
              previousContext: [],
              isFirstRound: true,
              ventoError: null,
            } as unknown as BuildPromptResult;
          },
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

        await fs.mkdir(join(tmpDir, "s2", "n2"), { recursive: true });
        const res = await makeRequest(appCapture, "POST", "/api/stories/s2/n2/preview-prompt", {
          message: "test",
          template: "custom override",
        });
        assertEquals(res.status, 200);
        assertEquals(res.headers["x-heartreverie-prompt-source"], "override");
        assertEquals(capturedTemplate, "custom override");
        assertEquals(res.body.misspelledVariables, []);
      });

      await t.step("POST preview-prompt returns 400 for empty message", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/preview-prompt", {
          message: "",
        });
        assertEquals(res.status, 400);
        assertEquals(res.body.detail, "Message required");
      });

      await t.step("POST preview-prompt returns 400 for missing message", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/s1/n1/preview-prompt", {});
        assertEquals(res.status, 400);
      });

      await t.step("POST preview-prompt returns 422 on vento error", async () => {
        const appVento = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: tmpDir,
            PROMPT_FILE: promptFile,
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
              messages: [],
              previousContext: [],
              isFirstRound: true,
              ventoError: { stage: "prompt-assembly", message: "undefined var" },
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
        const res = await makeRequest(appVento, "POST", "/api/stories/s1/n1/preview-prompt", {
          message: "test",
        });
        assertEquals(res.status, 422);
        assertEquals(res.body.type, "vento-error");
      });

      await t.step("POST preview-prompt returns 500 when buildPromptFromStory throws", async () => {
        const appThrow = createApp({
          config: {
            READER_DIR: "/nonexistent-reader",
            PLAYGROUND_DIR: tmpDir,
            ROOT_DIR: tmpDir,
            PROMPT_FILE: promptFile,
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
          buildPromptFromStory: async () => {
            throw new Error("boom");
          },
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

        const res = await makeRequest(appThrow, "POST", "/api/stories/s1/n1/preview-prompt", {
          message: "test",
        });
        assertEquals(res.status, 500);
        assertEquals(res.body.detail, "Failed to preview prompt");
      });

      await t.step("POST preview-prompt returns 400 for path traversal", async () => {
        const res = await makeRequest(app, "POST", "/api/stories/te..st/n1/preview-prompt", {
          message: "test",
        });
        assertEquals(res.status, 400);
      });
    } finally {
      await fs.rm(tmpDir, { recursive: true });
    }
  },
});
