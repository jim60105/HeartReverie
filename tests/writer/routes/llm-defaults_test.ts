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

import process from "node:process";
import { assert, assertEquals } from "@std/assert";
import { test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { STORY_LLM_CONFIG_KEYS } from "../../../writer/lib/story-config.ts";
import type { Hono } from "@hono/hono";
import type { AppConfig, AppDeps, BuildPromptResult, LlmConfig } from "../../../writer/types.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";

const PASSPHRASE = "test-pass";

const llmDefaults: LlmConfig = {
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
};

function createTestApp(): Hono {
  return createApp({
    config: {
      READER_DIR: "/nonexistent-reader",
      PLAYGROUND_DIR: "/nonexistent-playground",
      ROOT_DIR: "/nonexistent-root",
      THEME_DIR: "./themes/",
      LLM_API_BASE_URL: "https://example.test",
      LLM_API_MODE: "chat-completions",
      LLM_MODEL: llmDefaults.model,
      LLM_TEMPERATURE: llmDefaults.temperature,
      LLM_FREQUENCY_PENALTY: llmDefaults.frequencyPenalty,
      LLM_PRESENCE_PENALTY: llmDefaults.presencePenalty,
      LLM_TOP_K: llmDefaults.topK,
      LLM_TOP_P: llmDefaults.topP,
      LLM_REPETITION_PENALTY: llmDefaults.repetitionPenalty,
      LLM_MIN_P: llmDefaults.minP,
      LLM_TOP_A: llmDefaults.topA,
      LLM_REASONING_ENABLED: true,
      LLM_REASONING_EFFORT: "high",
      LLM_REASONING_OMIT: false,
      LLM_MAX_COMPLETION_TOKENS: 4096,
      llmDefaults,
    } as unknown as AppConfig,
    safePath: createSafePath("/nonexistent-playground"),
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
  name: "GET /api/llm-defaults requires auth",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    process.env.PASSPHRASE = PASSPHRASE;
    try {
      const app = createTestApp();
      const res = await app.fetch(new Request("http://localhost/api/llm-defaults"));
      assertEquals(res.status, 401);
      await res.body?.cancel();
    } finally {
      delete process.env.PASSPHRASE;
    }
  },
});

test({
  name: "GET /api/llm-defaults returns whitelisted defaults with no-store cache header",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    process.env.PASSPHRASE = PASSPHRASE;
    try {
      const app = createTestApp();
      const res = await app.fetch(
        new Request("http://localhost/api/llm-defaults", {
          headers: { "x-passphrase": PASSPHRASE },
        }),
      );
      assertEquals(res.status, 200);
      assertEquals(res.headers.get("cache-control"), "no-store");
      const body = await res.json();
      // Lock-step: every whitelisted key must appear with the configured default
      for (const key of STORY_LLM_CONFIG_KEYS) {
        assert(key in body, `payload missing key '${key}'`);
        assertEquals(
          (body as Record<string, unknown>)[key],
          (llmDefaults as unknown as Record<string, unknown>)[key],
        );
      }
      // No extra keys
      assertEquals(Object.keys(body).sort(), [...STORY_LLM_CONFIG_KEYS].sort());
      // No secrets
      assert(!("LLM_API_BASE_URL" in body));
      assert(!("LLM_API_MODE" in body));
      assert(!("apiMode" in body));
      assert(!("LLM_API_KEY" in body));
      assert(!("LLM_REASONING_OMIT" in body));
      assert(!("reasoningOmit" in body));
    } finally {
      delete process.env.PASSPHRASE;
    }
  },
});

test({
  name:
    "GET /api/llm-defaults: maxCompletionTokens is null when env LLM_MAX_COMPLETION_TOKENS is unset",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    process.env.PASSPHRASE = PASSPHRASE;
    try {
      const nullDefaults: LlmConfig = { ...llmDefaults, maxCompletionTokens: null };
      const app = createApp({
        config: {
          READER_DIR: "/nonexistent-reader",
          PLAYGROUND_DIR: "/nonexistent-playground",
          ROOT_DIR: "/nonexistent-root",
          THEME_DIR: "./themes/",
          LLM_API_BASE_URL: "https://example.test",
          LLM_API_MODE: "chat-completions",
          LLM_MODEL: nullDefaults.model,
          LLM_TEMPERATURE: nullDefaults.temperature,
          LLM_FREQUENCY_PENALTY: nullDefaults.frequencyPenalty,
          LLM_PRESENCE_PENALTY: nullDefaults.presencePenalty,
          LLM_TOP_K: nullDefaults.topK,
          LLM_TOP_P: nullDefaults.topP,
          LLM_REPETITION_PENALTY: nullDefaults.repetitionPenalty,
          LLM_MIN_P: nullDefaults.minP,
          LLM_TOP_A: nullDefaults.topA,
          LLM_REASONING_ENABLED: true,
          LLM_REASONING_EFFORT: "high",
          LLM_REASONING_OMIT: false,
          LLM_MAX_COMPLETION_TOKENS: null,
          llmDefaults: nullDefaults,
        } as unknown as AppConfig,
        safePath: createSafePath("/nonexistent-playground"),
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
      });
      const res = await app.fetch(
        new Request("http://localhost/api/llm-defaults", {
          headers: { "x-passphrase": PASSPHRASE },
        }),
      );
      assertEquals(res.status, 200);
      const body = await res.json();
      // The key must be present (lock-step with whitelist) AND its value must be JSON null,
      // so the frontend can distinguish "no app-level limit" from "key absent / unknown".
      assert("maxCompletionTokens" in body);
      assertEquals(body.maxCompletionTokens, null);
    } finally {
      delete process.env.PASSPHRASE;
    }
  },
});
