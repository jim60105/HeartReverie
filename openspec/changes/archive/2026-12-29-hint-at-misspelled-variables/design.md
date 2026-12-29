# Design

## Context

- Vento 2.3.1 raises no error for an undefined variable. `buildVentoError()` contains a branch for such an error, which only its unit tests reach.
- `POST /api/templates/lint` reports `vento.unknown-variable`, and `VentoCodeEditor.vue` shows it in the cards of the prompt editor and in the template editor. The raw-text mode of the prompt editor is a plain `<textarea>` without lint, and a file edited outside the reader is never checked.
- The preview is the last look of an author at the result, whichever way the template was edited, and `renderSystemPrompt()` knows every variable that really exists for the story.
- `preview-prompt` returned `errors: []` and `variables.scenario: "(loaded)"` in every response. Neither the reader nor the plugin repository reads them.
- For a story that does not exist the endpoint answers 200 and creates nothing; the old spec said 404.
- `resolveTemplatePath()` in `writer/routes/templates-path.ts` found the directory of `PROMPT_FILE` with `parentDir()`, which also treated `\` as a separator, while `atomicWriteWithBackup()` uses `dirname()`. With `PROMPT_FILE=/data/a\b.md` the allowed directory was `/data/a`, and saving `system.md` answered 400.

## Goals / Non-Goals

**Goals:** an author sees a probable typing error where the result of the template is shown; no false alarm for a variable that is absent on purpose; one correct description of the preview.

**Non-Goals:**

- A hint in the prompt itself, a blocked save or a blocked request.
- Fragments of plugins and lore passages. They are checked by the lint of their editors.
- Changes of the lint, its catalog or `VentoCodeEditor.vue`.
- A display of template errors in the chat. A failed chat request still shows a short line in the chat input.
- The branch for undefined variables in `buildVentoError()`.

## Decisions

**Only near matches.** A list of all unknown variables would name every variable of a plugin that is not installed. The comparison ignores the letter case and underscores, so `is_first_round` leads to `isFirstRound`. It then allows two edits for names from 8 characters, one from 4, none below. For two lore variables only the tag is compared, with one edit from 6 characters. Names that differ only in digits are never reported, and the underscore is ignored there, too: `lore_chapter_2` is no misspelling of `lore_chapter`. Of the variable names that this repository and the plugin repository used, only `lore_character` and `lore_characters` are close enough to be reported, and that hint is right; see the next decision.

**The documentation uses `lore_character`.** `docs/author/lore-codex.md` put character passages into `_lore/characters/`, which yields `lore_characters`, while the shipped `system.md` and `docs/author/prompt-template.md` read `lore_character`. The passages of a reader who followed the page were missing from the default prompt. The page now uses `_lore/character/` and names the reason. The rules stay: a story that still has `_lore/characters/` and no tag `character` gets the hint, which names the mistake.

**`if` silences the hint.** A template that tests a variable expects that it can be absent.

**A regular expression finds the names.** It reads the tags in which Vento reads a variable directly: `name`, `name |> filter`, `if name`, `for x of name` and `message name`. The allow-list of `validateTemplate()` permits little more, and an overlooked variable only means a missing hint. Comments are blanked first, because Vento skips a tag inside `{{# … #}}`.

**The log warning comes from `renderSystemPrompt()`.** Every generation, continuation and plugin action passes through it. The preview reads the same result, so both always agree.

**`dirname()` for the prompt file.** The write function uses it, too, and a backslash is an ordinary character in file names on Linux.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PromptPreview.test.ts b/reader-src/src/components/__tests__/PromptPreview.test.ts
index 61fd0b2..38eaf55 100644
--- a/reader-src/src/components/__tests__/PromptPreview.test.ts
+++ b/reader-src/src/components/__tests__/PromptPreview.test.ts
@@ -54,6 +54,29 @@ describe("PromptPreview", () => {
     expect(wrapper.find(".preview-meta").text()).toContain("Chapters: 4");
   });
 
+  it("names misspelt variables until the next preview without any", async () => {
+    let misspelledVariables = [{ name: "user_inptu", suggestion: "user_input" }];
+    vi.stubGlobal("fetch", async () => ({
+      ok: true,
+      json: async () => ({
+        messages: [{ role: "user", content: "body" }],
+        fragments: [],
+        variables: { previous_context: "0 chapters", user_input: "hi", isFirstRound: true },
+        misspelledVariables,
+      }),
+    }));
+
+    const wrapper = mount(PromptPreview, { props: { series: "s", story: "t", message: "hi" } });
+    await flushPromises();
+    expect(wrapper.find(".preview-hints").text()).toContain("user_inptu");
+    expect(wrapper.find(".preview-hints").text()).toContain("user_input");
+    expect(wrapper.findAll(".message-card")).toHaveLength(1);
+
+    misspelledVariables = [];
+    await wrapper.vm.fetchPreview();
+    expect(wrapper.find(".preview-hints").exists()).toBe(false);
+  });
+
   it("renders a single auto-rolled system message", async () => {
     const fetchMock = vi.fn().mockResolvedValue({
       ok: true,
diff --git a/tests/writer/lib/misspelled-variables_test.ts b/tests/writer/lib/misspelled-variables_test.ts
new file mode 100644
index 0000000..42f1a9d
--- /dev/null
+++ b/tests/writer/lib/misspelled-variables_test.ts
@@ -0,0 +1,89 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import { assertEquals } from "@std/assert";
+import { stub } from "@std/testing/mock";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { findMisspelledVariables } from "../../../writer/lib/misspelled-variables.ts";
+import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+import { createStoryEngine } from "../../../writer/lib/story.ts";
+import { createTemplateEngine } from "../../../writer/lib/template.ts";
+
+const existing = ["user_input", "previous_context", "isFirstRound", "status", "lore_character"];
+const names = (template: string, known = existing) =>
+  findMisspelledVariables(template, known).map(({ name, suggestion }) => `${name}>${suggestion}`);
+
+test("findMisspelledVariables", async (t) => {
+  await t.step("suggests the existing variable for a near match", () => {
+    assertEquals(names("{{ user_inptu }} {{ user_inptu }}"), ["user_inptu>user_input"]);
+    assertEquals(names("{{- lore_charcter |> trim -}}"), ["lore_charcter>lore_character"]);
+    assertEquals(names("{{ for x of previus_context }}{{ x }}{{ /for }}"), [
+      "previus_context>previous_context",
+    ]);
+    assertEquals(names("{{ is_first_round }}"), ["is_first_round>isFirstRound"]);
+  });
+
+  await t.step("ignores existing names, keywords, comments and loop variables", () => {
+    assertEquals(
+      names(
+        '{{ user_input }}{{ for statu of status }}{{ statu }}{{ /for }}{{# user_inptu #}}{{ if status }}a{{ else }}b{{ /if }}{{ message "user" }}c{{ /message }}',
+      ),
+      [],
+    );
+  });
+
+  await t.step("ignores tags inside a comment, which Vento skips", () => {
+    assertEquals(names("{{# {{ user_inptu }} #}}{{#- {{ user_inptu }} -#}}"), []);
+    assertEquals(names("{{# never closed {{ user_inptu }}"), []);
+    assertEquals(names("{{# {{ if user_inptu }} #}}{{ user_inptu }}"), ["user_inptu>user_input"]);
+  });
+
+  await t.step("ignores names without a near match", () => {
+    assertEquals(names("{{ options }}{{ state }}{{ t_task }}"), []);
+  });
+
+  await t.step("ignores a name that the template tests with if", () => {
+    assertEquals(names("{{ if user_inptu }}{{ user_inptu }}{{ /if }}"), []);
+  });
+
+  await t.step("ignores short or numbered names that differ by design", () => {
+    assertEquals(names("{{ abd }}", ["abc"]), []);
+    assertEquals(names("{{ lore_hall }}", ["lore_all"]), []);
+    assertEquals(names("{{ lore_female }}", ["lore_male"]), []);
+    assertEquals(names("{{ lore_chapter_2 }}", ["lore_chapter_1"]), []);
+    assertEquals(names("{{ lore_chapter_2 }}{{ chapter_2 }}", ["lore_chapter", "chapter"]), []);
+  });
+});
+
+test("a misspelt variable is reported and logged and leaves the prompt alone", async () => {
+  const pluginManager = {
+    getPromptVariables: async () => ({ variables: {}, fragments: [] }),
+    getDynamicVariables: async () => ({}),
+    getStripTagPatterns: () => null,
+  } as unknown as PluginManager;
+  const { renderSystemPrompt } = createTemplateEngine(pluginManager);
+  const engine = createStoryEngine(
+    pluginManager,
+    (path) => path,
+    renderSystemPrompt,
+    new HookDispatcher(),
+  );
+  const warnings: string[] = [];
+  using _warn = stub(console, "warn", (...args: unknown[]) => {
+    warnings.push(args.join(" "));
+  });
+  const result = await engine.buildPromptFromStory(
+    "series",
+    "story",
+    await makeTempDir(),
+    "hello",
+    '{{ message "user" }}[{{ user_inptu }}{{ from_a_missing_plugin }}]{{ /message }}',
+  );
+  assertEquals(result.ventoError, null);
+  assertEquals(result.messages, [{ role: "user", content: "[]" }]);
+  assertEquals(result.misspelledVariables, [{ name: "user_inptu", suggestion: "user_input" }]);
+  const logged = warnings.filter((line) => line.includes("user_inptu"));
+  assertEquals(logged.length, 1);
+  assertEquals(logged[0]!.includes("user_input"), true);
+  assertEquals(warnings.join().includes("from_a_missing_plugin"), false);
+});
diff --git a/tests/writer/routes/prompt_test.ts b/tests/writer/routes/prompt_test.ts
index d5b0b3f..7f2f90a 100644
--- a/tests/writer/routes/prompt_test.ts
+++ b/tests/writer/routes/prompt_test.ts
@@ -90,6 +90,7 @@ test({
           previousContext: [{ content: "ch1" }],
           isFirstRound: false,
           ventoError: null,
+          misspelledVariables: [{ name: "user_inptu", suggestion: "user_input" }],
         }) as unknown as BuildPromptResult,
       buildContinuePromptFromStory: (async () => ({
         messages: [],
@@ -430,7 +431,9 @@ test({
         assert(res.body.fragments.includes("testVar"));
         assertEquals(res.body.variables.isFirstRound, false);
         assertEquals(res.body.variables.previous_context, "1 chapters");
-        assertEquals(res.body.errors.length, 0);
+        assertEquals(res.body.misspelledVariables, [
+          { name: "user_inptu", suggestion: "user_input" },
+        ]);
       });
 
       await t.step("POST preview-prompt prefers request template override", async () => {
@@ -480,6 +483,7 @@ test({
         });
         assertEquals(res.status, 200);
         assertEquals(capturedTemplate, "custom override");
+        assertEquals(res.body.misspelledVariables, []);
       });
 
       await t.step("POST preview-prompt returns 400 for empty message", async () => {
diff --git a/tests/writer/routes/templates_test.ts b/tests/writer/routes/templates_test.ts
index e140683..036202d 100644
--- a/tests/writer/routes/templates_test.ts
+++ b/tests/writer/routes/templates_test.ts
@@ -53,12 +53,12 @@ async function makeRequest(
   };
 }
 
-async function buildApp() {
+async function buildApp(promptName = "system.md") {
   const tmpDir = await makeTempDir({ prefix: "tpl-route-test-" });
   const pluginsDir = await makeTempDir();
   process.env.PASSPHRASE = "test-pass";
   const safePath = createSafePath(tmpDir);
-  const promptFile = join(tmpDir, "_prompts", "system.md");
+  const promptFile = join(tmpDir, "_prompts", promptName);
   await fs.mkdir(join(tmpDir, "_prompts"), { recursive: true });
   await fs.writeFile(promptFile, "You are a writer.");
 
@@ -371,3 +371,18 @@ test({
     }
   },
 });
+
+test("PUT /api/templates saves a PROMPT_FILE whose name has a backslash", async () => {
+  const { app, tmpDir, promptFile } = await buildApp("a\\b.md");
+  try {
+    const res = await makeRequest(app, "PUT", "/api/templates", {
+      templatePath: "system.md",
+      source: "Revision A",
+    });
+    assertEquals(res.status, 200);
+    assertEquals(await fs.readFile(promptFile, "utf8"), "Revision A");
+    assertEquals((await fs.readdir(join(tmpDir, "_prompts"))).sort(), ["a\\b.md", "a\\b.md.bak"]);
+  } finally {
+    await fs.rm(tmpDir, { recursive: true });
+  }
+});
````

### Patch: server

````diff
diff --git a/writer/lib/misspelled-variables.ts b/writer/lib/misspelled-variables.ts
new file mode 100644
index 0000000..3867180
--- /dev/null
+++ b/writer/lib/misspelled-variables.ts
@@ -0,0 +1,71 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+/**
+ * Vento renders an undefined variable as empty text without an error. A name
+ * that is unknown may be correct, for example when its plugin is not
+ * installed, so only names that nearly match an existing one are reported.
+ */
+
+import { levenshtein } from "./errors.ts";
+import type { MisspelledVariable } from "../types.ts";
+
+/** A tag that reads a variable: `name`, `name |> filter`, `if name`, `for x of name`, `message name`. */
+const VARIABLE_TAG =
+  /\{\{-?\s*(?:(if)\s+|for\s+(\w+)\s+of\s+|message\s+)?([A-Za-z_]\w*)\s*(?:\|>[^{}]*)?-?\}\}/g;
+
+/** What Vento skips as a comment: from `{{#` to the first `#}}`, or to the end of the template. */
+const COMMENT = /\{\{#[\s\S]*?(?:#\}\}|$)/g;
+
+const LORE_PREFIX = "lore_";
+
+function withoutDigits(name: string): string {
+  return name.replace(/\d+/g, "");
+}
+
+/** Number of edits between two names, or `null` when they are too different. */
+function misspellingDistance(name: string, existing: string): number | null {
+  const lore = name.startsWith(LORE_PREFIX) && existing.startsWith(LORE_PREFIX);
+  const [a, b] = [name, existing].map((full) =>
+    (lore ? full.slice(LORE_PREFIX.length) : full).toLowerCase().replaceAll("_", ""),
+  ) as [string, string];
+  // `scene_1` and `scene_2` are two names, not a name and its misspelling.
+  if (a !== b && withoutDigits(a) === withoutDigits(b)) return null;
+  const length = Math.min(a.length, b.length);
+  // A tag that this story lacks can be a word close to one that it has.
+  const limit = lore ? Number(length >= 6) : length >= 8 ? 2 : Number(length >= 4);
+  if (Math.abs(a.length - b.length) > limit) return null;
+  const distance = levenshtein(a, b);
+  return distance <= limit ? distance : null;
+}
+
+/**
+ * Lists the variables that `template` reads, that are not in `existing`, and
+ * that nearly match a name in it. A variable that the template tests with
+ * `if` is expected to be absent at times and is never listed.
+ */
+export function findMisspelledVariables(
+  template: string,
+  existing: readonly string[],
+): MisspelledVariable[] {
+  const read = new Set<string>();
+  const skipped = new Set([...existing, "else"]);
+  for (const [, tested, binder, name] of template.replace(COMMENT, " ").matchAll(VARIABLE_TAG)) {
+    if (binder) skipped.add(binder);
+    (tested ? skipped : read).add(name!);
+  }
+  const found: MisspelledVariable[] = [];
+  for (const name of read) {
+    if (skipped.has(name)) continue;
+    let suggestion: string | null = null;
+    let best = Infinity;
+    for (const candidate of existing) {
+      const distance = misspellingDistance(name, candidate);
+      if (distance !== null && distance < best) {
+        suggestion = candidate;
+        best = distance;
+      }
+    }
+    if (suggestion !== null) found.push({ name, suggestion });
+  }
+  return found;
+}
diff --git a/writer/lib/story-prompt-builder.ts b/writer/lib/story-prompt-builder.ts
index 88c4d4e..0a316d1 100644
--- a/writer/lib/story-prompt-builder.ts
+++ b/writer/lib/story-prompt-builder.ts
@@ -95,7 +95,7 @@ async function loadChaptersForPrompt(storyDir: string): Promise<{
  * chapters, strips tags, detects first-round, renders prompt.
  *
  * @returns build result containing `{ messages, previousContext,
- * isFirstRound, ventoError, chapterFiles, chapters }`.
+ * isFirstRound, ventoError, misspelledVariables, chapterFiles, chapters }`.
  */
 export async function buildPromptFromStory(
   deps: PromptDeps,
@@ -163,7 +163,7 @@ export async function buildPromptFromStory(
   // may be empty if a chapter consisted only of stripped tags)
   const filteredContext = previousContext.filter((c) => c.length > 0);
 
-  const { messages, error: ventoError } = await renderSystemPrompt(series, name, {
+  const rendered = await renderSystemPrompt(series, name, {
     previousContext: filteredContext,
     userInput: message,
     isFirstRound,
@@ -176,10 +176,11 @@ export async function buildPromptFromStory(
   });
 
   return {
-    messages: ventoError ? [] : messages,
+    messages: rendered.messages,
     previousContext: filteredContext,
     isFirstRound,
-    ventoError,
+    ventoError: rendered.error,
+    misspelledVariables: rendered.error ? undefined : rendered.misspelledVariables,
     chapterFiles,
     chapters,
   };
diff --git a/writer/lib/template.ts b/writer/lib/template.ts
index b02410a..a1c99e1 100644
--- a/writer/lib/template.ts
+++ b/writer/lib/template.ts
@@ -24,6 +24,7 @@ import { PLAYGROUND_DIR, ROOT_DIR } from "./config.ts";
 import { buildVentoError } from "./errors.ts";
 import { generateLoreVariables, resolveLoreVariables } from "./lore.ts";
 import { createLogger } from "./logger.ts";
+import { findMisspelledVariables } from "./misspelled-variables.ts";
 import {
   assertHasUserMessage,
   filterEmptyMessages,
@@ -263,7 +264,7 @@ export function createTemplateEngine(pluginManager: PluginManager): TemplateEngi
 
     try {
       const startTime = performance.now();
-      const result = await ventoEnv.runString(systemTemplate, {
+      const variables = {
         ...dynamicVars,
         previous_context: previousContext || [],
         user_input: userInput || "",
@@ -274,6 +275,9 @@ export function createTemplateEngine(pluginManager: PluginManager): TemplateEngi
         ...renderedPluginVariables,
         plugin_fragments: pluginVars.fragments || [],
         ...(extraVariables ?? {}),
+      };
+      const result = await ventoEnv.runString(systemTemplate, {
+        ...variables,
         __messageState: messageState,
       });
       const rawMessages: ChatMessage[] = splitRenderedMessages(
@@ -313,7 +317,13 @@ export function createTemplateEngine(pluginManager: PluginManager): TemplateEngi
         messageCount: messages.length,
         roleCounts,
       });
-      return { messages, error: null };
+      const misspelledVariables = findMisspelledVariables(systemTemplate, Object.keys(variables));
+      if (misspelledVariables.length > 0) {
+        log.warn("Template variables do not exist and render as empty text", {
+          misspelledVariables,
+        });
+      }
+      return { messages, error: null, misspelledVariables };
     } catch (err: unknown) {
       log.error("Template rendering failed", {
         error: errorMessage(err),
diff --git a/writer/routes/prompt.ts b/writer/routes/prompt.ts
index 3ad754d..0eb00f1 100644
--- a/writer/routes/prompt.ts
+++ b/writer/routes/prompt.ts
@@ -157,13 +157,8 @@ export function registerPromptRoutes(
         }
       }
 
-      const { messages, previousContext, isFirstRound, ventoError } = await buildPromptFromStory(
-        series,
-        name,
-        storyDir,
-        message,
-        templateOverride,
-      );
+      const { messages, previousContext, isFirstRound, ventoError, misspelledVariables } =
+        await buildPromptFromStory(series, name, storyDir, message, templateOverride);
 
       if (ventoError) {
         return c.json({ type: "vento-error", ...ventoError }, 422);
@@ -174,12 +169,11 @@ export function registerPromptRoutes(
         messages,
         fragments: Object.keys(pluginVars.variables),
         variables: {
-          scenario: "(loaded)",
           previous_context: `${previousContext.length} chapters`,
           user_input: message,
           isFirstRound,
         },
-        errors: [],
+        misspelledVariables: misspelledVariables ?? [],
       });
     } catch (err: unknown) {
       log.error("Preview prompt error", { error: errorMessage(err), path: c.req.path });
diff --git a/writer/routes/templates-path.ts b/writer/routes/templates-path.ts
index 441f22c..530f865 100644
--- a/writer/routes/templates-path.ts
+++ b/writer/routes/templates-path.ts
@@ -29,7 +29,7 @@
  * contained in.
  */
 
-import { join, resolve } from "node:path";
+import { dirname, join, resolve } from "node:path";
 import type { AppDeps } from "../types.ts";
 import { isPathContained } from "../lib/path-safety.ts";
 import type { TemplateKind } from "../lib/template-lint.ts";
@@ -178,7 +178,7 @@ export function resolveTemplatePath(
   const { config, pluginManager } = deps;
   if (parsed.kind === "system") {
     const target = config.PROMPT_FILE;
-    return { ok: true, value: { absolute: target, allowedBase: parentDir(target) } };
+    return { ok: true, value: { absolute: target, allowedBase: dirname(target) } };
   }
   if (parsed.kind === "plugin-fragment") {
     if (!parsed.pluginName || !parsed.relativeFile) {
@@ -246,8 +246,3 @@ export function resolveTemplatePath(
   }
   return { ok: true, value: { absolute: abs, allowedBase: scopeRoot } };
 }
-
-export function parentDir(p: string): string {
-  const idx = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
-  return idx > 0 ? p.slice(0, idx) : ".";
-}
diff --git a/writer/types.ts b/writer/types.ts
index 3f1c96f..90d48bc 100644
--- a/writer/types.ts
+++ b/writer/types.ts
@@ -56,6 +56,7 @@ export type {
   ChapterRewindResponse,
   ChatMessage,
   ContinuePromptResult,
+  MisspelledVariable,
   RenderOptions,
   RenderResult,
   StateDiffEntry,
diff --git a/writer/types/story.ts b/writer/types/story.ts
index dcd9e94..22bba1e 100644
--- a/writer/types/story.ts
+++ b/writer/types/story.ts
@@ -44,6 +44,12 @@ export interface VentoError {
   expressions?: string[];
 }
 
+/** A template variable that does not exist but nearly matches one that does. */
+export interface MisspelledVariable {
+  readonly name: string;
+  readonly suggestion: string;
+}
+
 /** A single entry in a state diff between consecutive chapters. */
 export interface StateDiffEntry {
   path: string;
@@ -93,7 +99,12 @@ export interface RenderOptions {
  * is empty and `error` carries an RFC 9457-shaped `VentoError`.
  */
 export type RenderResult =
-  { messages: ChatMessage[]; error: null } | { messages: []; error: VentoError };
+  | {
+      messages: ChatMessage[];
+      error: null;
+      misspelledVariables?: readonly MisspelledVariable[];
+    }
+  | { messages: []; error: VentoError };
 
 /**
  * Result of `buildPromptFromStory()`. The legacy `prompt: string` field has
@@ -105,6 +116,7 @@ export interface BuildPromptResult {
   previousContext: string[];
   isFirstRound: boolean;
   ventoError: VentoError | null;
+  misspelledVariables?: readonly MisspelledVariable[];
   chapterFiles: string[];
   chapters: ChapterEntry[];
 }
````

### Patch: reader

````diff
diff --git a/reader-src/src/components/PromptPreview.vue b/reader-src/src/components/PromptPreview.vue
index 3c0dff3..8192ef7 100644
--- a/reader-src/src/components/PromptPreview.vue
+++ b/reader-src/src/components/PromptPreview.vue
@@ -9,6 +9,7 @@ const loading = ref(false);
 const messages = ref<ChatMessage[]>([]);
 const metaInfo = ref("");
 const errorText = ref("");
+const misspelledVariables = ref<PromptPreviewResult["misspelledVariables"]>([]);
 
 const ROLE_LABELS: Record<ChatMessage["role"], string> = {
   system: "系統",
@@ -31,6 +32,7 @@ async function fetchPreview() {
   loading.value = true;
   errorText.value = "";
   messages.value = [];
+  misspelledVariables.value = [];
   metaInfo.value = "載入中…";
 
   try {
@@ -72,6 +74,7 @@ async function fetchPreview() {
     if (data.fragments?.length) metaParts.push(`Plugins: ${data.fragments.join(", ")}`);
     if (data.variables) metaParts.push(`Chapters: ${data.variables.previous_context ?? ""}`);
     metaInfo.value = metaParts.join(" | ");
+    misspelledVariables.value = data.misspelledVariables ?? [];
   } catch (err) {
     messages.value = [];
     metaInfo.value = "";
@@ -89,6 +92,11 @@ async function fetchPreview() {
     </div>
     <div v-if="metaInfo" class="preview-meta">{{ metaInfo }}</div>
     <div v-if="errorText" class="preview-error">{{ errorText }}</div>
+    <ul v-if="misspelledVariables.length" class="preview-hints" role="status">
+      <li v-for="{ name, suggestion } in misspelledVariables" :key="name">
+        變數 <code>{{ name }}</code> 不存在，會輸出空白。是否要寫成 <code>{{ suggestion }}</code>？
+      </li>
+    </ul>
     <div class="preview-content">
       <div
         v-for="(msg, idx) in messages"
@@ -139,6 +147,14 @@ async function fetchPreview() {
   font-size: 0.85em;
 }
 
+.preview-hints {
+  margin: 0;
+  padding: 8px 16px;
+  list-style: none;
+  color: #b07d2b;
+  font-size: 0.85em;
+}
+
 .preview-content {
   flex: 1;
   min-height: 0;
diff --git a/reader-src/src/types/index.ts b/reader-src/src/types/index.ts
index add3b5e..d09b61e 100644
--- a/reader-src/src/types/index.ts
+++ b/reader-src/src/types/index.ts
@@ -511,9 +511,10 @@ export interface ChatMessage {
  */
 export interface PromptPreviewResult {
   messages: ChatMessage[];
-  fragments?: string[];
-  variables?: Record<string, string>;
-  errors?: VentoErrorCardProps[];
+  fragments: string[];
+  variables: { previous_context: string; user_input: string; isFirstRound: boolean };
+  /** Variables of the template that do not exist but nearly match one that does. */
+  misspelledVariables: { name: string; suggestion: string }[];
 }
 
 // ── Prompt Editor Message Cards ──
````

### Patch: documentation

````diff
diff --git a/docs/author/lore-codex.md b/docs/author/lore-codex.md
index 6f80c8d..835286e 100644
--- a/docs/author/lore-codex.md
+++ b/docs/author/lore-codex.md
@@ -12,7 +12,7 @@
 playground/
 ├── _lore/                          # 全域篇章 — 套用於所有故事
 │   ├── world-rules.md
-│   └── characters/                 # 子目錄即為隱式標籤
+│   └── character/                  # 子目錄即為隱式標籤
 │       ├── hero.md
 │       └── villain.md
 ├── <series>/
@@ -25,6 +25,8 @@ playground/
 │       └── 02.md
 ```
 
+內建的 `system.md` 透過 `{{ lore_character }}` 讀取角色篇章，因此角色篇章要放在 `_lore/character/` 目錄下，或是加上 `character` 標籤。
+
 | 作用域 | 目錄 | 套用範圍 |
 |--------|------|---------|
 | global | `playground/_lore/` | 所有故事 |
@@ -69,7 +71,7 @@ Frontmatter 為選填。若省略，篇章以預設值載入（無標籤、prior
 2. **目錄隱式標籤**：篇章所在子目錄名稱。
 3. **檔名隱式標籤**：檔名（去除 `.md` 副檔名後）正規化結果。
 
-例如：`_lore/characters/hero.md` 篇章，frontmatter 為 `tags: [protagonist]`，有效標籤為 `[protagonist, characters, hero]`。
+例如：`_lore/character/hero.md` 篇章，frontmatter 為 `tags: [protagonist]`，有效標籤為 `[protagonist, character, hero]`。
 
 檔名隱式標籤的額外規則：純 CJK 字元的檔名正規化後為空字串，不會產生標籤。保留名稱（`all`、`tags`）同樣不會產生標籤。
 
@@ -103,10 +105,10 @@ Frontmatter 為選填。若省略，篇章以預設值載入（無標籤、prior
 ```vento
 {{ lore_scenario }}
 
-{{ if lore_characters }}
-<characters>
-{{ lore_characters }}
-</characters>
+{{ if lore_character }}
+<character>
+{{ lore_character }}
+</character>
 {{ /if }}
 ```
 
diff --git a/docs/author/prompt-template.md b/docs/author/prompt-template.md
index 8307ed2..08049ff 100644
--- a/docs/author/prompt-template.md
+++ b/docs/author/prompt-template.md
@@ -225,7 +225,7 @@ Vento 的 `set` / `/set` / `include` 區塊指令在本專案中**已被 SSTI 
 載入時，前端解析器將 `system.md` 拆解為訊息卡片清單；每個 `{{ message "<role>" }}…{{ /message }}` 區塊對應一張卡片。每張卡片包含：
 
 - **傳送者** `<select>`（系統 / 使用者 / 助理；底層值為英文 `system` / `user` / `assistant`）。
-- **內容編輯區** — `<textarea>`，內容即訊息區塊的原始 Vento 來源，隨內容自動伸縮（最少 3 行）。
+- **內容編輯區** — `VentoCodeEditor`（見下文），內容即訊息區塊的原始 Vento 來源，隨內容自動伸縮。
 - **「插入變數」輔助選單** — 從現有變數列表中選一個，以 `{{ var_name }}` 形式插入游標位置。
 - **上移／下移／刪除** 按鈕。刪除採卡片內聯確認。
 
@@ -241,6 +241,17 @@ Vento 的 `set` / `/set` / `include` 區塊指令在本專案中**已被 SSTI 
 
 使用者亦可隨時手動點選「進階：純文字模式」切換；於純文字模式下則改顯示「結構化模式」按鈕，再次點選以當前 textarea 內容重新解析。
 
+### 預覽與拼錯的變數
+
+Vento 會把不存在的變數渲染成空白，而且不會報錯。「預覽 Prompt」會找出模板用到、但不存在的變數，若名稱與某個現有變數非常接近，就在預覽上方提示可能的正確名稱。生成時若有同樣的情況，伺服器會寫入一筆警告日誌。提示不會改變提示詞，也不會阻止送出。
+
+下列變數不會觸發提示：
+
+- 沒有相近名稱的變數，例如尚未安裝的外掛所提供的變數。
+- 模板中以 `{{ if <變數> }}` 檢查過的變數。
+
+典籍變數會隨故事而不同。如果另一個故事的標籤恰好只差一個字元（例如 `lore_mountain` 與 `lore_fountain`），可能會出現多餘的提示。用 `{{ if }}` 檢查該變數，提示就會消失。
+
 ### 有損正規化警告
 
 卡片模式只能表達 `{{ message }}` 區塊；位於所有區塊**之外**的頂層內容處理規則：
@@ -260,7 +271,7 @@ Vento 的 `set` / `/set` / `include` 區塊指令在本專案中**已被 SSTI 
 
 1. **左欄 — 檔案樹**：列出可編輯的 `system.md`、所有外掛的 `promptFragments[].file`、以及三層 lore 篇章（global／series／story）。外掛 fragment 節點旁顯示**唯讀**徽章。
 2. **中欄 — CodeMirror 6 編輯器**：內建 Vento tokenizer 與自動完成（從 `VENTO_HELPERS` const 取得 filter 列表）。`set` / `/set` / `include` / `{{> jsExpression }}` token 會被標為紅色錯誤。
-3. **右欄 — 預覽**：對主模板與外掛片段以 `PromptPreview.vue` 渲染最終 messages 陣列；對 lore 條目回退為純 Markdown 區塊。
+3. **右欄 — 預覽**：對主模板與外掛片段依序列出最終的 messages 陣列；對 lore 條目回退為純 Markdown 區塊。
 
 <!-- screenshot-recipe
 schema: v1
@@ -312,12 +323,22 @@ CodeMirror 6 + Vento 編輯器以 `VentoCodeEditor.vue` 形式釋出，三處消
 
 `PUT /api/templates` 對 `system.md` 與 lore 篇章採 atomic write：
 
-1. 先呼叫 `validateTemplate()`；含非白名單 token → 回 `422`。
-2. `fs.lstat` 拒收 symlink target；若已存在則先複製到 `<target>.bak`（若 `.bak` 也存在則改用 `.bak.<timestamp>`）。
-3. 寫入暫存檔 `<parent>/.<basename>.tmp.<uuid>`。
-4. `fs.rename` 至最終路徑（同 device 內 atomic）。
-
-任何環節失敗都會在 `try/finally` 中清掉暫存檔。
+1. 檢查請求與路徑，不合格就拒絕（見下表）。
+2. 建立缺少的上層目錄。
+3. 若目標檔案已存在，先複製到 `<target>.bak`。原有的 `.bak` 會先改名為 `.bak.<timestamp>`。
+4. 寫入暫存檔 `<parent>/.<basename>.tmp.<uuid>`。
+5. `fs.rename` 至最終路徑（同 device 內 atomic）。
+
+任何環節失敗都會在 `try/finally` 中清掉暫存檔。被拒絕的寫入不會改動現有檔案：
+
+| 狀態碼 | 原因 |
+|--------|------|
+| `400` | 請求不是合法的 JSON、`source` 不是字串或超過 500,000 個字元 |
+| `400` | `templatePath` 格式錯誤，例如典籍路徑含有 `..`、以 `.` 開頭的路徑段，或副檔名不是 `.md` |
+| `400` | 目標是 symlink，或上層目錄經由 symlink 指到允許範圍之外 |
+| `403` | `templatePath` 指向外掛的 fragment |
+| `409` | 已有同名的目錄 |
+| `422` | 內容含有白名單以外的 token |
 
 ### 外掛 fragment 為何 read-only？
 
````


## Human review

A person reviews wording and tone of these texts; no test checks them:

- `docs/author/prompt-template.md` in Traditional Chinese as used in Taiwan (full-width punctuation, a space between Chinese and alphanumeric characters).
- The sentence below the directory tree in `docs/author/lore-codex.md`: "內建的 `system.md` 透過 `{{ lore_character }}` 讀取角色篇章，因此角色篇章要放在 `_lore/character/` 目錄下，或是加上 `character` 標籤。"
- The hint in `PromptPreview.vue`: "變數 … 不存在，會輸出空白。是否要寫成 …？"

## Risks / Trade-offs

- [Two lore tags of different stories differ in one letter, such as `lore_mountain` and `lore_fountain`] → one unnecessary hint in the preview and one warning per generation. An `if` around the variable silences it; the documentation says so.
- [An absent variable is by chance two edits away from an existing one, such as `story_date` from `story_name`] → one unnecessary hint; no variable of the two repositories is affected. An `if` silences it.
- [The warning is logged at every generation] → it names a mistake that affects every prompt, and it ends when the template is corrected.
