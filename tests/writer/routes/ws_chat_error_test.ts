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
import { assertEquals } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import { authenticate, openWs, readUntilType } from "../../_support/ws-client.ts";
import { createApp } from "../../../writer/app.ts";
import { serveHttp } from "../../../writer/runtime/http.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createStoryEngine } from "../../../writer/lib/story.ts";
import { createTemplateEngine } from "../../../writer/lib/template.ts";
import type {
  AppConfig,
  AppDeps,
  BuildContinuePromptFn,
  BuildPromptResult,
} from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";

// The structured Vento payload `buildPromptFromStory` returns; `executeChat`
// converts a non-null `ventoError` into `ChatError("vento", …, 422, ventoError)`.
const VENTO_ERROR = {
  stage: "prompt-assembly",
  message: "rendered template emitted no user-role message",
  source: "system.md",
  line: null,
  title: "Missing User Message",
};

test({
  name: "ws chat:error carries structured ventoError for a template error",
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "ws-vento-err-" });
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
      // Returning a non-null ventoError makes executeChat throw a vento ChatError.
      buildPromptFromStory: async () =>
        ({
          messages: [],
          ventoError: VENTO_ERROR,
          chapterFiles: [],
          chapters: [],
          previousContext: [],
          isFirstRound: true,
        }) as unknown as BuildPromptResult,
      buildContinuePromptFromStory: (async () => ({
        messages: [],
        ventoError: VENTO_ERROR,
        targetChapterNumber: 0,
        existingContent: "",
        userMessageText: "",
        assistantPrefill: "",
      })) as unknown as BuildContinuePromptFn,
      templateEngine: null,
      verifyPassphrase,
    } as AppDeps;
    const app = createApp(deps);

    const server = serveHttp((req, env) => app.fetch(req, env), { port: 0 });
    const { port } = server;

    try {
      await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });

      await t.step(
        "WS ignores client templates and correlates stored syntax and read failures",
        async () => {
          const file = join(tmpDir, "custom.md");
          const templateEngine = createTemplateEngine(deps.pluginManager);
          const actual = createApp({
            ...deps,
            config: { ...deps.config, ROOT_DIR: tmpDir, PROMPT_FILE: file },
            ...createStoryEngine(
              deps.pluginManager,
              safePath,
              templateEngine.renderSystemPrompt,
              deps.hookDispatcher,
            ),
          });
          const endpoint = serveHttp((req, env) => actual.fetch(req, env), { port: 0 });
          const ws = await openWs(endpoint.port);
          const original = globalThis.fetch;
          let calls = 0;
          globalThis.fetch = (async (_url: unknown) => {
            calls++;
            return new Response(null, { status: 500 });
          }) as typeof fetch;
          try {
            await authenticate(ws);
            const request = async (id: string) => {
              ws.send(
                JSON.stringify({
                  type: "chat:send",
                  id,
                  series: "s1",
                  story: "n1",
                  message: "hello",
                  template: '{{ message "user" }}ignored{{ /message }}',
                }),
              );
              const msg = await readUntilType(ws, "chat:error");
              assertEquals(msg.id, id);
              return msg;
            };
            await fs.writeFile(file, "{{ user_input |> trim |> badFilter }}{{ process }}");
            const error = (await request("syntax")).ventoError as { expressions: string[] };
            assertEquals(error.expressions[0]?.includes("position 0:"), true);
            assertEquals(error.expressions[0]?.includes("filter not allowed: badFilter"), true);
            assertEquals(error.expressions[1]?.includes("name not allowed: process"), true);
            await fs.rm(file);
            const failure = await request("read");
            assertEquals(JSON.stringify(failure).includes(tmpDir), false);
            assertEquals(failure.ventoError, undefined);
            assertEquals(calls, 0);
          } finally {
            globalThis.fetch = original;
            ws.close();
            await endpoint.shutdown();
          }
        },
      );

      await t.step("chat:send vento error → chat:error with ventoError payload", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(
          JSON.stringify({
            type: "chat:send",
            id: "vento-1",
            series: "s1",
            story: "n1",
            message: "hello",
          }),
        );

        const msg = await readUntilType(ws, "chat:error");
        assertEquals(msg.id, "vento-1");
        assertEquals(msg.detail, "Template rendering error");
        assertEquals(msg.ventoError, { type: "vento-error", ...VENTO_ERROR });

        ws.close();
      });

      await t.step("chat:continue vento error → chat:error with ventoError payload", async () => {
        const ws = await openWs(port);
        await authenticate(ws);

        ws.send(
          JSON.stringify({
            type: "chat:continue",
            id: "vento-2",
            series: "s1",
            story: "n1",
          }),
        );

        const msg = await readUntilType(ws, "chat:error");
        assertEquals(msg.id, "vento-2");
        assertEquals(msg.detail, "Template rendering error");
        assertEquals(msg.ventoError, { type: "vento-error", ...VENTO_ERROR });

        ws.close();
      });
    } finally {
      await server.shutdown();
      await fs.rm(tmpDir, { recursive: true }).catch(() => {});
    }
  },
});
