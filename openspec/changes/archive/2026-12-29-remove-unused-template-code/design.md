# Design

## Context

- `filterEmptyMessages()` runs after every rendering, then `assertHasUserMessage()`. `assertNoEmptyMessages()` is imported only by its own test. A comment in `story-prompt-builder.ts` claimed that it rejects an empty prefill; the code avoids adding one.
- The sources of `ventojs` contain no message of the form `Variable '…' is not defined`. `renderSystemPrompt()` passes data that Vento reads as properties, so a missing name gives `undefined`.
- `PromptPreview.vue` requests `/preview-prompt` itself. The type `PromptPreviewResult` stays, because this component uses it.
- `RESERVED_VARIABLE_NAMES` protects variables that the core sets. No code of the core sets `status_data`.

## Goals / Non-Goals

**Goals:** the code and the specs describe one behaviour.

**Non-Goals:**

- Refusing a prompt with an empty message. A template that wraps a condition or an empty list in `{{ message }}` would fail on the first round.
- The errors of the `{{ message }}` tag, which work and stay.

## Decisions

**Remove the function instead of keeping it as an option.** Nobody can call it: templates cannot, and plugins have no access.

**Remove both requirements about suggestions.** `findMisspelledVariables()` in the preview and the log gives the hint that they describe, for all kinds of variables.

**Correct the purpose of `prompt-editor-message-cards` directly.** A delta cannot change the text of a purpose, so the patch `code` edits the main spec.

**Correct the spec of a continued chapter without a user message.** It spoke of an empty user turn, but this turn is dropped like every empty message. The built-in `system.md` puts the text `<user_intent>` around `user_input`, so its user message is never empty.

### Human review

A maintainer reads the changed sentence about reserved names in `docs/plugin-dev/action-buttons.md`. It follows the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PromptEditor.test.ts b/reader-src/src/components/__tests__/PromptEditor.test.ts
index 5ee3ff0..21d7922 100644
--- a/reader-src/src/components/__tests__/PromptEditor.test.ts
+++ b/reader-src/src/components/__tests__/PromptEditor.test.ts
@@ -75,7 +75,6 @@ vi.mock("@/composables/usePromptEditor", () => ({
     moveCardDown: moveCardDownMock,
     serializeCurrent: () => "",
     dismissParseError: dismissParseErrorMock,
-    previewTemplate: vi.fn(),
   }),
 }));
 
diff --git a/reader-src/src/components/__tests__/PromptEditorPage.scroll-isolation.test.ts b/reader-src/src/components/__tests__/PromptEditorPage.scroll-isolation.test.ts
index ff3f9fa..6accd3e 100644
--- a/reader-src/src/components/__tests__/PromptEditorPage.scroll-isolation.test.ts
+++ b/reader-src/src/components/__tests__/PromptEditorPage.scroll-isolation.test.ts
@@ -49,7 +49,6 @@ vi.mock("@/composables/usePromptEditor", () => ({
     moveCardDown: vi.fn(),
     serializeCurrent: vi.fn(() => ""),
     dismissParseError: vi.fn(),
-    previewTemplate: vi.fn(),
   }),
 }));
 
diff --git a/reader-src/src/components/__tests__/PromptEditorPage.test.ts b/reader-src/src/components/__tests__/PromptEditorPage.test.ts
index dadcbf4..2ee768c 100644
--- a/reader-src/src/components/__tests__/PromptEditorPage.test.ts
+++ b/reader-src/src/components/__tests__/PromptEditorPage.test.ts
@@ -36,7 +36,6 @@ vi.mock("@/composables/usePromptEditor", () => ({
     moveCardDown: vi.fn(),
     serializeCurrent: vi.fn(() => ""),
     dismissParseError: vi.fn(),
-    previewTemplate: vi.fn(),
   }),
 }));
 
diff --git a/reader-src/src/composables/__tests__/usePromptEditor.test.ts b/reader-src/src/composables/__tests__/usePromptEditor.test.ts
index 11bff5c..c940c10 100644
--- a/reader-src/src/composables/__tests__/usePromptEditor.test.ts
+++ b/reader-src/src/composables/__tests__/usePromptEditor.test.ts
@@ -88,14 +88,6 @@ function makeFetch(
         headers: new Headers(),
       });
     }
-    if (typeof url === "string" && url.includes("/preview-prompt")) {
-      return Promise.resolve({
-        ok: true,
-        status: 200,
-        json: () => Promise.resolve({ messages: [] }),
-        headers: new Headers(),
-      });
-    }
     return Promise.resolve({
       ok: true,
       status: 200,
@@ -501,7 +493,7 @@ describe("usePromptEditor — card actions", () => {
   });
 });
 
-describe("usePromptEditor — preview & misc", () => {
+describe("usePromptEditor — misc", () => {
   beforeEach(() => {
     vi.resetModules();
     stubSessionStorage();
@@ -510,54 +502,6 @@ describe("usePromptEditor — preview & misc", () => {
   });
   afterEach(() => vi.unstubAllGlobals());
 
-  it("previewTemplate sends serialised template when dirty", async () => {
-    const fetchMock = makeFetch({ content: PARSEABLE });
-    const e = await freshEditor();
-    await e.loadTemplate();
-    e.cards.value[1]!.body = "dirty";
-    const result = await e.previewTemplate("s", "t", "");
-    expect(result).toEqual({ messages: [] });
-    const previewCall = fetchMock.mock.calls.find((c) => String(c[0]).includes("/preview-prompt"));
-    const body = JSON.parse((previewCall![1] as FetchInit).body!) as {
-      message: string;
-      template?: string;
-    };
-    expect(body.message).toBe("(preview)");
-    expect(body.template).toContain('{{ message "user" }}\ndirty\n{{ /message }}');
-  });
-
-  it("previewTemplate throws backend message on failure", async () => {
-    vi.stubGlobal(
-      "fetch",
-      vi.fn((url: string, _init?: FetchInit) => {
-        if (url.includes("/api/plugins/parameters")) {
-          return Promise.resolve({
-            ok: true,
-            status: 200,
-            json: () => Promise.resolve([]),
-            headers: new Headers(),
-          });
-        }
-        if (url.includes("/preview-prompt")) {
-          return Promise.resolve({
-            ok: false,
-            status: 422,
-            json: () => Promise.resolve({ message: "bad preview" }),
-            headers: new Headers(),
-          });
-        }
-        return Promise.resolve({
-          ok: true,
-          status: 200,
-          json: () => Promise.resolve({ content: PARSEABLE, source: "default" }),
-          headers: new Headers(),
-        });
-      }),
-    );
-    const e = await freshEditor();
-    await expect(e.previewTemplate("s", "t", "msg")).rejects.toThrow("bad preview");
-  });
-
   it("dismissParseError clears the parseError ref", async () => {
     makeFetch({ content: UNPARSEABLE });
     const e = await freshEditor();
diff --git a/tests/writer/lib/errors_test.ts b/tests/writer/lib/errors_test.ts
index 6edcc5d..1e30adf 100644
--- a/tests/writer/lib/errors_test.ts
+++ b/tests/writer/lib/errors_test.ts
@@ -93,43 +93,21 @@ test("problemJson", async (t) => {
 test("buildVentoError", async (t) => {
   await t.step("extracts line number from error message", () => {
     const err = new Error("Something failed at line 42");
-    const result = buildVentoError(err, "/path/to/template.md", {
-      variables: {},
-    });
+    const result = buildVentoError(err, "/path/to/template.md");
     assertEquals(result.line, 42);
     assertEquals(result.source, "template.md");
   });
 
-  await t.step("generates variable suggestion for undefined variable", () => {
-    const err = new Error("Variable 'series_nme' is not defined");
-    const result = buildVentoError(err, "/path/to/system.md", {
-      variables: {},
-    });
-    assertEquals(result.suggestion, "Did you mean 'series_name'?");
-  });
-
   await t.step("handles missing line info", () => {
     const err = new Error("Some generic error");
-    const result = buildVentoError(err, "/path/to/template.md", {
-      variables: {},
-    });
+    const result = buildVentoError(err, "/path/to/template.md");
     assertEquals(result.line, null);
   });
 
   await t.step("sets type and stage correctly", () => {
     const err = new Error("test");
-    const result = buildVentoError(err, "/path/to/file.md", {
-      variables: {},
-    });
+    const result = buildVentoError(err, "/path/to/file.md");
     assertEquals(result.type, "vento-error");
     assertEquals(result.stage, "prompt-assembly");
   });
-
-  await t.step("returns null suggestion when no close match", () => {
-    const err = new Error("Variable 'xyzabc' is not defined");
-    const result = buildVentoError(err, "/path/to/file.md", {
-      variables: {},
-    });
-    assertEquals(result.suggestion, null);
-  });
 });
diff --git a/tests/writer/lib/story_test.ts b/tests/writer/lib/story_test.ts
index c88603c..d98e3fe 100644
--- a/tests/writer/lib/story_test.ts
+++ b/tests/writer/lib/story_test.ts
@@ -16,6 +16,7 @@
 import fs from "node:fs/promises";
 import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
 import { makeTempDir, test } from "../../_support/harness.ts";
+import { createTemplateEngine } from "../../../writer/lib/template.ts";
 import {
   ContinuePromptError,
   createStoryEngine,
@@ -385,13 +386,12 @@ test("buildContinuePromptFromStory: previousContext built from chapters 1..n-1 (
   }
 });
 
-test("buildContinuePromptFromStory: isFirstRound=true when no priors exist (regression: avoids multi-message:empty-message)", async () => {
+test("buildContinuePromptFromStory: isFirstRound=true when no priors exist", async () => {
   const storyDir = await makeTempDir({ prefix: "hr_test_continue_first_round_" });
   try {
     // Single chapter case: continuing chapter 1 has no prior chapters at all,
     // so previousContext is []. Without isFirstRound=true a custom system.md
-    // gated on !isFirstRound would emit an empty assistant message and
-    // assertNoEmptyMessages would throw `multi-message:empty-message`.
+    // gated on !isFirstRound would present a previous context that is empty.
     await fs.writeFile(
       `${storyDir}/001.md`,
       "<user_message>continue please</user_message>\n\nstart of one",
@@ -414,3 +414,44 @@ test("buildContinuePromptFromStory: isFirstRound=true when no priors exist (regr
     await fs.rm(storyDir, { recursive: true });
   }
 });
+
+test("buildContinuePromptFromStory: chapter without a user message", async () => {
+  const storyDir = await makeTempDir({ prefix: "hr_test_continue_no_user_message_" });
+  try {
+    await fs.writeFile(`${storyDir}/001.md`, "prose only");
+    const pluginManagerStub = {
+      getStripTagPatterns: () => null,
+      getPromptVariables: async () => ({ variables: {}, fragments: [] }),
+      getDynamicVariables: async () => ({}),
+    } as unknown as PluginManager;
+    const engine = createStoryEngine(
+      pluginManagerStub,
+      (p: string) => p,
+      createTemplateEngine(pluginManagerStub).renderSystemPrompt,
+      makeContinueDeps().hookDispatcherStub,
+    );
+
+    const refused = await engine.buildContinuePromptFromStory(
+      "s",
+      "n",
+      storyDir,
+      '{{ message "system" }}sys{{ /message }}{{ message "user" }}{{ user_input }}{{ /message }}',
+    );
+    assertEquals(refused.ventoError?.type, "multi-message:no-user-message");
+    assertEquals(refused.messages, []);
+
+    const continued = await engine.buildContinuePromptFromStory(
+      "s",
+      "n",
+      storyDir,
+      '{{ message "user" }}<user_intent>{{ user_input }}</user_intent>{{ /message }}',
+    );
+    assertEquals(continued.ventoError, null);
+    assertEquals(continued.messages, [
+      { role: "user", content: "<user_intent></user_intent>" },
+      { role: "assistant", content: "prose only" },
+    ]);
+  } finally {
+    await fs.rm(storyDir, { recursive: true });
+  }
+});
diff --git a/tests/writer/lib/string-utils_test.ts b/tests/writer/lib/string-utils_test.ts
index d2cc702..9d122d5 100644
--- a/tests/writer/lib/string-utils_test.ts
+++ b/tests/writer/lib/string-utils_test.ts
@@ -15,7 +15,7 @@
 
 import { assert as assertTrue, assertEquals } from "@std/assert";
 import { test } from "../../_support/harness.ts";
-import { findClosestMatch, levenshtein } from "../../../writer/lib/errors.ts";
+import { levenshtein } from "../../../writer/lib/errors.ts";
 
 test("levenshtein", async (t) => {
   await t.step("returns 0 for identical strings", () => {
@@ -42,25 +42,3 @@ test("levenshtein", async (t) => {
     assertEquals(levenshtein("a", "a"), 0);
   });
 });
-
-test("findClosestMatch", async (t) => {
-  await t.step("returns exact match", () => {
-    assertEquals(findClosestMatch("hello", ["hello", "world"]), "hello");
-  });
-
-  await t.step("returns close match within threshold", () => {
-    assertEquals(findClosestMatch("scnario", ["scenario", "status"]), "scenario");
-  });
-
-  await t.step("returns null when no match within threshold", () => {
-    assertEquals(findClosestMatch("xyz", ["abcdef", "ghijkl"]), null);
-  });
-
-  await t.step("returns null for empty candidates", () => {
-    assertEquals(findClosestMatch("hello", []), null);
-  });
-
-  await t.step("picks the closest among multiple candidates", () => {
-    assertEquals(findClosestMatch("cat", ["car", "dog", "bat"]), "car");
-  });
-});
diff --git a/tests/writer/lib/vento_message_tag_test.ts b/tests/writer/lib/vento_message_tag_test.ts
index d844bf0..f3a6fcd 100644
--- a/tests/writer/lib/vento_message_tag_test.ts
+++ b/tests/writer/lib/vento_message_tag_test.ts
@@ -19,7 +19,6 @@ import { createTemplateEngine, validateTemplate } from "../../../writer/lib/temp
 import {
   ALLOWED_MESSAGE_ROLES,
   assertHasUserMessage,
-  assertNoEmptyMessages,
   filterEmptyMessages,
   splitRenderedMessages,
 } from "../../../writer/lib/vento-message-tag.ts";
@@ -646,22 +645,4 @@ test("vento-message-tag: empty / whitespace-only message content silently droppe
     assertEquals(result.kept[0]?.content, "hi");
     assertEquals(result.kept[1]?.content, "ok");
   });
-
-  await t.step(
-    "direct unit: assertNoEmptyMessages still throws for empty content (opt-in strict check)",
-    () => {
-      assertThrows(
-        () => assertNoEmptyMessages([{ role: "user", content: "   " }]),
-        Error,
-        "multi-message:empty-message",
-      );
-    },
-  );
-
-  await t.step("direct unit: assertNoEmptyMessages passes for non-empty content", () => {
-    assertNoEmptyMessages([
-      { role: "user", content: "hi" },
-      { role: "system", content: "ok" },
-    ]);
-  });
 });
diff --git a/tests/writer/routes/chat_test.ts b/tests/writer/routes/chat_test.ts
index 4245ddb..fd3908c 100644
--- a/tests/writer/routes/chat_test.ts
+++ b/tests/writer/routes/chat_test.ts
@@ -382,47 +382,6 @@ test({
       },
     );
 
-    await t.step(
-      "returns 422 with multi-message:empty-message variant when template emits whitespace-only message",
-      async () => {
-        const tmpDir = await makeTempDir({ prefix: "chat-empty-msg-" });
-        process.env.PASSPHRASE = "test-pass";
-        process.env.LLM_API_KEY = "test-key";
-        try {
-          const app = createApp(
-            makeDeps({
-              _tmpDir: tmpDir,
-              buildPromptFromStory: async () => ({
-                messages: [],
-                ventoError: {
-                  type: "multi-message:empty-message",
-                  stage: "prompt-assembly",
-                  message:
-                    "multi-message:empty-message: message at index 1 (role: assistant) has empty or whitespace-only content",
-                  source: "system.md",
-                  line: null,
-                  suggestion:
-                    "Every {{ message }} block must contain non-whitespace content. Either add content or remove the block.",
-                  title: "Empty Message Content",
-                },
-                chapterFiles: [],
-                chapters: [],
-              }),
-            }),
-          );
-          await fs.mkdir(join(tmpDir, "s1", "n1"), { recursive: true });
-          const res = await makeRequest(app, "POST", "/api/stories/s1/n1/chat", {
-            message: "Hello",
-          });
-          assertEquals(res.status, 422);
-          assertEquals(res.body.type, "multi-message:empty-message");
-        } finally {
-          delete process.env.LLM_API_KEY;
-          await fs.rm(tmpDir, { recursive: true });
-        }
-      },
-    );
-
     await t.step("returns 500 when buildPromptFromStory throws", async () => {
       const tmpDir = await makeTempDir({ prefix: "chat-throw-" });
       process.env.PASSPHRASE = "test-pass";
diff --git a/tests/writer/routes/plugin_actions_test.ts b/tests/writer/routes/plugin_actions_test.ts
index 3b42822..00dba62 100644
--- a/tests/writer/routes/plugin_actions_test.ts
+++ b/tests/writer/routes/plugin_actions_test.ts
@@ -497,6 +497,51 @@ test({
       }
     });
 
+    await t.step(
+      "extraVariables may use the name of a variable that no core code sets",
+      async () => {
+        const { app, cleanup } = await makeScenario({
+          promptContent: '{{ message "user" }}{{ status_data }}{{ /message }}',
+          extraPluginFiles: {
+            "../provider/plugin.json": JSON.stringify({
+              name: "provider",
+              displayName: "provider",
+              version: "1.0.0",
+              backendModule: "./handler.js",
+            }),
+            "../provider/handler.js":
+              'export const getDynamicVariables = () => ({ status_data: "from plugin" });\n',
+          },
+        });
+        const sent: unknown[] = [];
+        mockLLMFetch("ok");
+        const answer = globalThis.fetch;
+        globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
+          sent.push(JSON.parse(String(init?.body)).messages);
+          return await answer(url, init);
+        }) as typeof globalThis.fetch;
+        try {
+          for (const extraVariables of [undefined, { status_data: "from action" }]) {
+            const res = await callRoute(app, "tester", {
+              series: "s1",
+              name: "n1",
+              promptFile: "prompts/summary.md",
+              append: false,
+              extraVariables,
+            });
+            assertEquals(res.status, 200);
+          }
+          assertEquals(sent, [
+            [{ role: "user", content: "from plugin" }],
+            [{ role: "user", content: "from action" }],
+          ]);
+        } finally {
+          globalThis.fetch = originalFetch;
+          await cleanup();
+        }
+      },
+    );
+
     await t.step("extraVariables key collision returns 400", async () => {
       const { app, cleanup } = await makeScenario();
       try {
````

### Patch: code

````diff
diff --git a/.agents/skills/heartreverie-create-plugin/SKILL.md b/.agents/skills/heartreverie-create-plugin/SKILL.md
index 439af9b..e7573ef 100644
--- a/.agents/skills/heartreverie-create-plugin/SKILL.md
+++ b/.agents/skills/heartreverie-create-plugin/SKILL.md
@@ -412,7 +412,7 @@ Notes:
 
 - `pluginName` for `runPluginPrompt` is auto-curried — the handler MUST NOT pass it.
 - Action buttons are also gated by the universal `enabled` setting at the API level (`/api/plugins/action-buttons` filters out disabled plugins) and the click path re-checks settings to no-op stale clicks. The explicit `getSettings().enabled === false` check above is still recommended as a safety net.
-- `extraVariables` accepts only scalar values (string / number / boolean) and MUST NOT clash with reserved names (`previousContext`, any `lore_*`, `status_data`, `draft`).
+- `extraVariables` accepts only scalar values (string / number / boolean) and MUST NOT clash with reserved names (`previousContext`, any `lore_*`, `user_input`, `draft`).
 - For the full append/replace lifecycle (WS envelope, `post-response` dispatch, rate limit, concurrency lock), see [`docs/plugin-dev/action-buttons.md`](../../../docs/plugin-dev/action-buttons.md).
 
 ### 8c. Stub prompt file
diff --git a/.agents/skills/heartreverie-create-plugin/references/hook-api.md b/.agents/skills/heartreverie-create-plugin/references/hook-api.md
index 8d3013d..c393d87 100644
--- a/.agents/skills/heartreverie-create-plugin/references/hook-api.md
+++ b/.agents/skills/heartreverie-create-plugin/references/hook-api.md
@@ -531,7 +531,7 @@ Behaviour:
 - Shares the global `isLoading` / `streamingContent` / `errorMessage` / `abortCurrentRequest` with normal chat — the user's "⏹ Stop" button can interrupt a plugin action mid-stream.
 - Rejects when another generation (chat or plugin action) holds the per-story lock (HTTP 409).
 - WebSocket path streams progress via `streamingContent`; HTTP fallback returns the final JSON only.
-- `replace: true` injects the pre-write chapter content as the reserved Vento variable `{{ draft }}` (after `promptStripTags` cleanup). `extraVariables` MUST NOT clash with `previousContext`, any `lore_*`, `status_data`, `draft`, or other reserved names.
+- `replace: true` injects the pre-write chapter content as the reserved Vento variable `{{ draft }}` (after `promptStripTags` cleanup). `extraVariables` MUST NOT clash with `previousContext`, any `lore_*`, `user_input`, `draft`, or other reserved names.
 - The prompt template MUST emit at least one `{{ message "user" }}…{{ /message }}` block — `user_input` defaults to `""` for plugin actions but the engine still requires a user-role message (returns HTTP 422 `multi-message:no-user-message` otherwise).
 - Per-route rate limit: 30/min/client (shared with normal chat); global 300/min still applies.
 
diff --git a/.containerignore b/.containerignore
index cc47046..dcd4476 100644
--- a/.containerignore
+++ b/.containerignore
@@ -17,7 +17,6 @@ docs/
 tests/
 .agents/
 .github/
-serve.sh
 AGENTS.md
 
 # Editor / OS
diff --git a/docs/plugin-dev/action-buttons.md b/docs/plugin-dev/action-buttons.md
index a07397c..ab84615 100644
--- a/docs/plugin-dev/action-buttons.md
+++ b/docs/plugin-dev/action-buttons.md
@@ -131,7 +131,7 @@ runPluginPrompt(
 - 與一般 `chat:send` 共用 `isLoading` / `streamingContent` / `errorMessage` / `abortCurrentRequest`，因此使用者按下「⏹ 停止」可以中斷正在跑的 plugin action。
 - 當 `isLoading.value === true`（一般 send 或另一個 plugin action 正在進行）時，呼叫會以 reject 回應，避免重疊。
 - 當 WebSocket 已連線時走 WS 路徑並把進度餵入 `streamingContent`；HTTP fallback 一次性回傳最終 JSON，不提供逐字串流。
-- 後端會以同一 Vento engine、同一 dynamic-variable 管線渲染 `promptFile`；`extraVariables` 必須為純量且不得撞到保留變數名（`previousContext`、任何 `lore_*`、`status_data`、`draft` 等）。`user_input` 在 plugin action 預設為空字串，但範本本身**仍須**至少 emit 一個 `{{ message "user" }}…{{ /message }}` 區塊，否則回 422 `multi-message:no-user-message`。
+- 後端會以同一 Vento engine、同一 dynamic-variable 管線渲染 `promptFile`；`extraVariables` 必須為純量且不得撞到保留變數名（`previousContext`、任何 `lore_*`、`user_input`、`draft` 等）。`user_input` 在 plugin action 預設為空字串，但範本本身**仍須**至少 emit 一個 `{{ message "user" }}…{{ /message }}` 區塊，否則回 422 `multi-message:no-user-message`。
 - `replace` 與 `append` 互斥：同時設定 `replace: true` 與 `append: true` 會被拒絕（HTTP 400）。`replace: true` 加上 `appendTag`（含顯式 `null`）也會被拒絕。
 - `appendTag` 在 append 模式為**選填**：只有**完全省略**該欄位才會進入「無標籤附加」（tagless append）。提供格式錯誤的標籤（不符 `^[a-zA-Z][a-zA-Z0-9_-]{0,30}$`、空字串）或顯式傳 `null` 仍會以 HTTP 400 `plugin-action:invalid-append-tag` 拒絕。此設計與 `replace` 模式對稱：兩種模式都只能以「省略欄位」表示不使用標籤。
 - `insert` 與 `append`、`replace` 三者互斥；`insert: true` 同時帶 `append: true`、`replace: true` 或任何非 `undefined` 的 `appendTag`（含顯式 `null`）會以 HTTP 400 `plugin-action:invalid-insert-combo` 拒絕。詳見下方「Insert 行為」。
diff --git a/openspec/specs/prompt-editor-message-cards/spec.md b/openspec/specs/prompt-editor-message-cards/spec.md
index 86defd2..c034edb 100644
--- a/openspec/specs/prompt-editor-message-cards/spec.md
+++ b/openspec/specs/prompt-editor-message-cards/spec.md
@@ -2,7 +2,7 @@
 
 ## Purpose
 
-Defines the structured "cards" UI for the Prompt Editor — a per-message visual editor that parses the `system.md` Vento source into one card per `{{ message "<role>" }}…{{ /message }}` block, lets the user edit each card's role and body independently, and serialises back to a canonical Vento source on save. This capability covers the `MessageCard` data type, the parser, the serialiser, the per-card SFC, the card-list manipulation helpers, the per-card delete-confirmation flow, and the pre-save validity guard that mirrors the backend's `multi-message:no-user-message` / `multi-message:empty-message` rules.
+Defines the structured "cards" UI for the Prompt Editor — a per-message visual editor that parses the `system.md` Vento source into one card per `{{ message "<role>" }}…{{ /message }}` block, lets the user edit each card's role and body independently, and serialises back to a canonical Vento source on save. This capability covers the `MessageCard` data type, the parser, the serialiser, the per-card SFC, the card-list manipulation helpers, the per-card delete-confirmation flow, and the pre-save validity guard, which requires a user message as the backend does and refuses empty messages.
 ## Requirements
 ### Requirement: Message card model
 
diff --git a/reader-src/src/composables/usePromptEditor.ts b/reader-src/src/composables/usePromptEditor.ts
index ad24ba0..cbb8890 100644
--- a/reader-src/src/composables/usePromptEditor.ts
+++ b/reader-src/src/composables/usePromptEditor.ts
@@ -36,12 +36,7 @@
  */
 
 import { computed, ref, watch } from "vue";
-import type {
-  MessageCard,
-  ParameterPill,
-  PromptPreviewResult,
-  UsePromptEditorReturn,
-} from "@/types";
+import type { MessageCard, ParameterPill, UsePromptEditorReturn } from "@/types";
 import { useStorySelector } from "@/composables/useStorySelector";
 import { apiFetch } from "@/lib/api";
 import { parseSystemTemplate, serializeMessageCards } from "@/lib/template-parser";
@@ -335,40 +330,6 @@ function ensureInit(): Promise<void> {
   return initPromise;
 }
 
-async function previewTemplate(
-  series: string,
-  story: string,
-  message: string,
-): Promise<PromptPreviewResult> {
-  const body: Record<string, string> = { message: message || "(preview)" };
-
-  // Send current editor content for preview if it differs from saved.
-  if (isDirty.value) {
-    body["template"] = serializeCurrent();
-  }
-
-  const res = await apiFetch(
-    `/api/stories/${encodeURIComponent(series)}/${encodeURIComponent(story)}/preview-prompt`,
-    {
-      method: "POST",
-      headers: { "Content-Type": "application/json" },
-      body: JSON.stringify(body),
-      throwOnError: false,
-    },
-  );
-
-  if (!res.ok) {
-    const err = await res.json().catch(() => ({}));
-    throw new Error(
-      (err as { message?: string; detail?: string }).message ??
-        (err as { detail?: string }).detail ??
-        "Unknown error",
-    );
-  }
-
-  return res.json() as Promise<PromptPreviewResult>;
-}
-
 let watcherInitialized = false;
 function initStoryWatcher(): void {
   if (watcherInitialized) return;
@@ -412,6 +373,5 @@ export function usePromptEditor(): UsePromptEditorReturn {
     moveCardDown,
     serializeCurrent,
     dismissParseError,
-    previewTemplate,
   };
 }
diff --git a/reader-src/src/types/index.ts b/reader-src/src/types/index.ts
index d09b61e..fe27b60 100644
--- a/reader-src/src/types/index.ts
+++ b/reader-src/src/types/index.ts
@@ -306,8 +306,6 @@ export interface UsePromptEditorReturn {
   moveCardDown: (id: string) => void;
   serializeCurrent: () => string;
   dismissParseError: () => void;
-
-  previewTemplate: (series: string, story: string, message: string) => Promise<PromptPreviewResult>;
 }
 
 export interface UseMarkdownRendererReturn {
diff --git a/writer/lib/errors.ts b/writer/lib/errors.ts
index 4a1fd00..05cf108 100644
--- a/writer/lib/errors.ts
+++ b/writer/lib/errors.ts
@@ -152,12 +152,7 @@ export const pluginActionProblems = {
   },
 } as const;
 
-export function buildVentoError(
-  err: Error,
-  templatePath: string,
-  knownVariables: { variables?: Record<string, string> },
-  extraKnownVars?: string[],
-): VentoError {
+export function buildVentoError(err: Error, templatePath: string): VentoError {
   const error: VentoError = {
     type: "vento-error",
     stage: "prompt-assembly",
@@ -178,25 +173,6 @@ export function buildVentoError(
     error.type = multiMessageTag;
     error.title = multiMessageTitle(multiMessageTag);
     error.suggestion = multiMessageSuggestion(multiMessageTag, err.message);
-    return error;
-  }
-
-  const varMatch = err.message.match(/(?:Variable|variable) ['"]?(\w+)['"]? (?:is )?not defined/i);
-  if (varMatch) {
-    const missing = varMatch[1]!;
-    const allVarNames = Object.keys(knownVariables.variables || {}).concat(
-      [
-        "previous_context",
-        "user_input",
-        "isFirstRound",
-        "series_name",
-        "story_name",
-        "plugin_fragments",
-      ],
-      extraKnownVars || [],
-    );
-    const closest = findClosestMatch(missing, allVarNames);
-    if (closest) error.suggestion = `Did you mean '${closest}'?`;
   }
 
   return error;
@@ -206,7 +182,6 @@ const MULTI_MESSAGE_TAGS = [
   "multi-message:invalid-role",
   "multi-message:nested",
   "multi-message:no-user-message",
-  "multi-message:empty-message",
   "multi-message:assembly-corrupt",
 ] as const;
 
@@ -227,8 +202,6 @@ function multiMessageTitle(tag: MultiMessageTag): string {
       return "Nested Message Block";
     case "multi-message:no-user-message":
       return "Missing User Message";
-    case "multi-message:empty-message":
-      return "Empty Message Content";
     case "multi-message:assembly-corrupt":
       return "Message Assembly Error";
   }
@@ -247,26 +220,11 @@ function multiMessageSuggestion(tag: MultiMessageTag, message: string): string {
       return "Split the inner {{ message }} block out to the top level — nested message blocks are not supported.";
     case "multi-message:no-user-message":
       return 'Add a {{ message "user" }}{{ user_input }}{{ /message }} block (typically at the end of the template) so the request ends on a user turn.';
-    case "multi-message:empty-message":
-      return "Every {{ message }} block must contain non-whitespace content. Either add content or remove the block.";
     case "multi-message:assembly-corrupt":
       return "Internal error assembling the rendered messages. Please report this with the template that triggered it.";
   }
 }
 
-export function findClosestMatch(target: string, candidates: string[]): string | null {
-  let best: string | null = null;
-  let bestDist: number = Infinity;
-  for (const c of candidates) {
-    const d = levenshtein(target, c);
-    if (d < bestDist && d <= 3) {
-      best = c;
-      bestDist = d;
-    }
-  }
-  return best;
-}
-
 export function levenshtein(a: string, b: string): number {
   const m = a.length;
   const n = b.length;
diff --git a/writer/lib/story-prompt-builder.ts b/writer/lib/story-prompt-builder.ts
index 0a316d1..53c8e51 100644
--- a/writer/lib/story-prompt-builder.ts
+++ b/writer/lib/story-prompt-builder.ts
@@ -194,8 +194,7 @@ export async function buildPromptFromStory(
  * prefill is non-empty, an extra `{ role: "assistant", content: prefill }`
  * entry is appended after the rendered messages so the upstream LLM
  * continues from where the chapter left off; otherwise the rendered array
- * is returned unchanged (an empty assistant message would be rejected by
- * `assertNoEmptyMessages` and by some providers).
+ * is returned unchanged (some providers reject an empty assistant message).
  */
 export async function buildContinuePromptFromStory(
   deps: PromptDeps,
@@ -264,11 +263,10 @@ export async function buildContinuePromptFromStory(
   // `isFirstRound` mirrors the semantics of `buildPromptFromStory`: it is
   // true when there is no previous narrative context to display. Custom
   // system.md templates commonly gate the "previous context" assistant
-  // message on `!isFirstRound`; without this flag the template would emit
-  // an empty assistant message (e.g. when continuing the very first
+  // message on `!isFirstRound`; without this flag they would present a
+  // context that is empty (e.g. when continuing the very first
   // chapter, or when all prior chapters contain only stripped-away tags
-  // like `<user_message>`). `assertNoEmptyMessages` would then reject the
-  // render with `multi-message:empty-message`.
+  // like `<user_message>`).
   const isFirstRound = filteredContext.length === 0;
 
   const { messages: renderedMessages, error: ventoError } = await renderSystemPrompt(series, name, {
@@ -293,9 +291,8 @@ export async function buildContinuePromptFromStory(
     };
   }
 
-  // Append trailing assistant prefill ONLY when non-empty — empty
-  // assistant messages are rejected by `assertNoEmptyMessages` and by
-  // strict providers.
+  // Append trailing assistant prefill ONLY when non-empty, because strict
+  // providers reject empty assistant messages.
   const messages: ChatMessage[] =
     assistantPrefill.trim().length > 0
       ? [...renderedMessages, { role: "assistant", content: assistantPrefill }]
diff --git a/writer/lib/template.ts b/writer/lib/template.ts
index a1c99e1..fd5e368 100644
--- a/writer/lib/template.ts
+++ b/writer/lib/template.ts
@@ -334,8 +334,6 @@ export function createTemplateEngine(pluginManager: PluginManager): TemplateEngi
         error: buildVentoError(
           err instanceof Error ? err : new Error(String(err)),
           systemTemplatePath,
-          pluginVars,
-          [...Object.keys(loreVars), ...Object.keys(dynamicVars)],
         ),
       };
     }
diff --git a/writer/lib/vento-message-tag.ts b/writer/lib/vento-message-tag.ts
index 3e27bde..f2df959 100644
--- a/writer/lib/vento-message-tag.ts
+++ b/writer/lib/vento-message-tag.ts
@@ -251,8 +251,7 @@ export function assertHasUserMessage(messages: ChatMessage[]): void {
  * conditional or `{{ for }}` body — when the iteration produces zero output
  * (e.g. an empty `previous_context`), the message renders to whitespace.
  * Keeping such messages would waste tokens and confuse upstream chat APIs
- * (some treat them as malformed), so we silently drop them. Authors who want
- * a strict check can call `assertNoEmptyMessages` directly.
+ * (some treat them as malformed), so we silently drop them.
  *
  * @returns {{ kept: ChatMessage[]; droppedCount: number }}
  */
@@ -271,22 +270,3 @@ export function filterEmptyMessages(messages: ChatMessage[]): {
   }
   return { kept, droppedCount: dropped };
 }
-
-/**
- * Throw a tagged error if any message has whitespace-only or empty content.
- * Author-emitted `{{ message }}` blocks that render to nothing waste tokens
- * and confuse upstream chat APIs (some treat them as malformed). The thrown
- * `Error.message` begins with `multi-message:empty-message` so
- * `buildVentoError()` can recognise and translate it to the public error
- * variant.
- */
-export function assertNoEmptyMessages(messages: ChatMessage[]): void {
-  for (let i = 0; i < messages.length; i++) {
-    const m = messages[i]!;
-    if (m.content.trim().length === 0) {
-      throw new Error(
-        `multi-message:empty-message: message at index ${i} (role: ${m.role}) has empty or whitespace-only content`,
-      );
-    }
-  }
-}
diff --git a/writer/routes/plugin-actions-shared.ts b/writer/routes/plugin-actions-shared.ts
index aa18b7c..13169ea 100644
--- a/writer/routes/plugin-actions-shared.ts
+++ b/writer/routes/plugin-actions-shared.ts
@@ -26,7 +26,6 @@ export const RESERVED_VARIABLE_NAMES: readonly string[] = [
   "previous_context",
   "user_input",
   "userInput",
-  "status_data",
   "isFirstRound",
   "series_name",
   "story_name",
````
