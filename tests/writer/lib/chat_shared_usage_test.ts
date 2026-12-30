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
import { isNotFound } from "../../../writer/lib/errors.ts";
import { ChatAbortError, executeChat } from "../../../writer/lib/chat-shared.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createSafePath } from "../../../writer/lib/middleware.ts";
import { readUsage, USAGE_FILENAME } from "../../../writer/lib/usage.ts";
import type { AppConfig, BuildPromptResult } from "../../../writer/types.ts";

function buildConfig(tmpDir: string): AppConfig {
  return {
    ROOT_DIR: "/x",
    PLAYGROUND_DIR: tmpDir,
    READER_DIR: "/x",
    PLUGINS_DIR: "/x",
    PORT: 0,
    LLM_API_BASE_URL: "https://example.test",
    LLM_API_MODE: "chat-completions",
    LLM_MODEL: "default-model",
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
      model: "default-model",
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
    THEME_DIR: "./themes/",
    PROMPT_FILE: join(import.meta.dirname, "../../fixtures/prompt.md"),
  } as unknown as AppConfig;
}

type FetchFn = typeof fetch;

function stubFetch(chunks: string[]): { restore: () => void } {
  const original: FetchFn = globalThis.fetch;
  globalThis.fetch = ((url: string | URL | Request, _opts?: RequestInit) => {
    if (typeof url === "string" && url.includes("chat/completions")) {
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(c) {
              const enc = new TextEncoder();
              for (const chunk of chunks) c.enqueue(enc.encode(chunk));
              c.close();
            },
          }),
          { status: 200 },
        ),
      );
    }
    return original(url as string, _opts);
  }) as FetchFn;
  return {
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

function buildPromptStub() {
  return (): Promise<BuildPromptResult> =>
    Promise.resolve({
      messages: [{ role: "user" as const, content: "p" }],
      previousContext: [],
      isFirstRound: true,
      ventoError: null,
      chapterFiles: [],
      chapters: [],
    } as BuildPromptResult);
}

test({
  name: "chat-shared usage persistence",
  fn: async (t) => {
    process.env.LLM_API_KEY = "k";

    await t.step("success with usage → append to _usage.json and return record", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-usage-ok-" });
      try {
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const stub = stubFetch([
          'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":22,"total_tokens":33}}\n\n',
          "data: [DONE]\n\n",
        ]);
        try {
          const result = await executeChat({
            series: "s1",
            name: "n1",
            message: "Hi",
            config: buildConfig(tmpDir),
            safePath: createSafePath(tmpDir),
            hookDispatcher: new HookDispatcher(),
            buildPromptFromStory: buildPromptStub(),
          });
          assertEquals(result.usage?.promptTokens, 11);
          assertEquals(result.usage?.completionTokens, 22);
          assertEquals(result.usage?.totalTokens, 33);
          assertEquals(result.usage?.model, "default-model");
          assertEquals(result.usage?.chapter, 1);
        } finally {
          stub.restore();
        }
        const records = await readUsage(join(tmpDir, "s1", "n1"));
        assertEquals(records.length, 1);
        assertEquals(records[0]!.totalTokens, 33);
      } finally {
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step(
      "success without usage → ChatResult.usage is null and no file written",
      async () => {
        const tmpDir = await makeTempDir({ prefix: "chat-usage-none-" });
        try {
          await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
          const stub = stubFetch([
            'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
            "data: [DONE]\n\n",
          ]);
          try {
            const result = await executeChat({
              series: "s1",
              name: "n1",
              message: "Hi",
              config: buildConfig(tmpDir),
              safePath: createSafePath(tmpDir),
              hookDispatcher: new HookDispatcher(),
              buildPromptFromStory: buildPromptStub(),
            });
            assertEquals(result.usage, null);
          } finally {
            stub.restore();
          }
          try {
            await fs.stat(join(tmpDir, "s1", "n1", USAGE_FILENAME));
            throw new Error("_usage.json should not exist");
          } catch (err) {
            if (!isNotFound(err)) throw err;
          }
        } finally {
          await fs.rm(tmpDir, { recursive: true });
        }
      },
    );

    await t.step("abort path → no usage written", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-usage-abort-" });
      try {
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const controller = new AbortController();
        // Abort before fetch completes via a fetch that rejects with AbortError.
        const original = globalThis.fetch;
        globalThis.fetch = ((_url: string | URL | Request, _opts?: RequestInit) =>
          Promise.reject(new DOMException("aborted", "AbortError"))) as FetchFn;
        try {
          controller.abort();
          let threw = false;
          try {
            await executeChat({
              series: "s1",
              name: "n1",
              message: "Hi",
              config: buildConfig(tmpDir),
              safePath: createSafePath(tmpDir),
              hookDispatcher: new HookDispatcher(),
              buildPromptFromStory: buildPromptStub(),
              signal: controller.signal,
            });
          } catch (err) {
            threw = err instanceof ChatAbortError;
          }
          assertEquals(threw, true);
        } finally {
          globalThis.fetch = original;
        }
        try {
          await fs.stat(join(tmpDir, "s1", "n1", USAGE_FILENAME));
          throw new Error("_usage.json should not exist");
        } catch (err) {
          if (!isNotFound(err)) {
            throw err;
          }
        }
      } finally {
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    await t.step(
      "upstream cost from final SSE chunk propagates into post-response payload",
      async () => {
        const tmpDir = await makeTempDir({ prefix: "chat-usage-cost-" });
        try {
          await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
          const stub = stubFetch([
            'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
            'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":22,"total_tokens":33,"cost":0.0123}}\n\n',
            "data: [DONE]\n\n",
          ]);
          const hd = new HookDispatcher();
          let captured: unknown = null;
          hd.register("post-response", (ctx) => {
            captured = ctx;
            return Promise.resolve();
          });
          try {
            const result = await executeChat({
              series: "s1",
              name: "n1",
              message: "Hi",
              config: buildConfig(tmpDir),
              safePath: createSafePath(tmpDir),
              hookDispatcher: hd,
              buildPromptFromStory: buildPromptStub(),
            });
            assertEquals(result.usage?.upstreamCostUsd, 0.0123);
          } finally {
            stub.restore();
          }
          const p = captured as { usage: { upstreamCostUsd?: number | null } | null } | null;
          assertEquals(p?.usage?.upstreamCostUsd, 0.0123);
          const records = await readUsage(join(tmpDir, "s1", "n1"));
          assertEquals(records.length, 1);
          assertEquals(records[0]!.upstreamCostUsd, 0.0123);
        } finally {
          await fs.rm(tmpDir, { recursive: true });
        }
      },
    );

    await t.step(
      "missing upstream cost → upstreamCostUsd omitted from post-response usage",
      async () => {
        const tmpDir = await makeTempDir({ prefix: "chat-usage-nocost-" });
        try {
          await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
          const stub = stubFetch([
            'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
            'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":22,"total_tokens":33}}\n\n',
            "data: [DONE]\n\n",
          ]);
          const hd = new HookDispatcher();
          let captured: unknown = null;
          hd.register("post-response", (ctx) => {
            captured = ctx;
            return Promise.resolve();
          });
          try {
            await executeChat({
              series: "s1",
              name: "n1",
              message: "Hi",
              config: buildConfig(tmpDir),
              safePath: createSafePath(tmpDir),
              hookDispatcher: hd,
              buildPromptFromStory: buildPromptStub(),
            });
          } finally {
            stub.restore();
          }
          const p = captured as { usage: Record<string, unknown> | null } | null;
          assertEquals(p?.usage !== null && p?.usage !== undefined, true);
          assertEquals("upstreamCostUsd" in (p!.usage as Record<string, unknown>), false);
        } finally {
          await fs.rm(tmpDir, { recursive: true });
        }
      },
    );

    await t.step("non-finite/negative upstream cost is treated as absent", async () => {
      const tmpDir = await makeTempDir({ prefix: "chat-usage-badcost-" });
      try {
        await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
        const stub = stubFetch([
          'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":22,"total_tokens":33,"cost":-1}}\n\n',
          "data: [DONE]\n\n",
        ]);
        try {
          const result = await executeChat({
            series: "s1",
            name: "n1",
            message: "Hi",
            config: buildConfig(tmpDir),
            safePath: createSafePath(tmpDir),
            hookDispatcher: new HookDispatcher(),
            buildPromptFromStory: buildPromptStub(),
          });
          assertEquals(result.usage?.upstreamCostUsd, undefined);
          assertEquals("upstreamCostUsd" in (result.usage as object), false);
        } finally {
          stub.restore();
        }
      } finally {
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    delete process.env.LLM_API_KEY;
  },
});
