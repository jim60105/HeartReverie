# Design

## Context

- `checkUnknownVariables()` compares every identifier in a tag with the catalog and the names bound by `{{ for x of y }}`. Its regular expression for loops does not know the trimming dash.
- `findMisspelledVariables()` serves the prompt preview and the server log. It skips names tested with `if`, loop variables and comments, and it reports only names that nearly match an existing one.
- `renderSystemPrompt()` adds `chapter_number` to the context of plugin fragments only.

## Goals / Non-Goals

**Goals:** a warning of the lint means that something is wrong.

**Non-Goals:**

- Using only near matches for all variables. A name without any similar one is still a useful warning in the editor, where the plugins are known.
- Other variables that a fragment of a plugin does not receive but the catalog lists, such as `user_input`.
- `fixtureToContext()`, which sets `chapter_number` for every preview.

## Decisions

**Share the scan, not the whole check.** `scanVariables()`, `blankComments()` and `nearestName()` move out of `findMisspelledVariables()`, whose results do not change. The lint keeps its own walk over the identifiers, because it also reports names inside expressions and needs positions.

**Replace comments with spaces.** The remaining characters keep their positions, so line and column stay correct.

**Treat only `lore_*` as possibly absent.** These names depend on the passages of the story. All other names come from the core or from an installed plugin.

### Human review

A maintainer reads the changed list entry about `vento.unknown-variable` in `docs/author/prompt-template.md`. It follows the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

### Patch: tests

````diff
diff --git a/tests/writer/lib/template-lint-branches_test.ts b/tests/writer/lib/template-lint-branches_test.ts
index 08096dd..c736b11 100644
--- a/tests/writer/lib/template-lint-branches_test.ts
+++ b/tests/writer/lib/template-lint-branches_test.ts
@@ -282,3 +282,46 @@ test("lintTemplate: catalog build failure is swallowed with warn log", async ()
 // Pull in `join` so the import isn't unused in environments where the tests above
 // don't actually need it on this branch.
 void join;
+
+test("buildVariableCatalog: chapter_number exists only in a plugin fragment", async () => {
+  const tmp = await makeTempDir({ prefix: "tl-chapter-" });
+  try {
+    const kinds = ["system", "plugin-fragment", "lore", "prompt-message-body"] as const;
+    const listed: string[] = [];
+    for (const kind of kinds) {
+      const options = { kind, pluginManager: fakePM(), playgroundDir: tmp };
+      const { variables } = await buildVariableCatalog(options);
+      if (variables.some((v) => v.name === "chapter_number")) listed.push(kind);
+    }
+    assertEquals(listed, ["plugin-fragment"]);
+  } finally {
+    await fs.rm(tmp, { recursive: true });
+  }
+});
+
+test("checkUnknownVariables: names that may be absent are not reported", () => {
+  const catalog = ["items", "lore_character", "lore_scene_1"].map(
+    (name): VariableRef => ({ name, source: "core" }),
+  );
+  const reported = (source: string) =>
+    // biome-ignore lint/suspicious/noExplicitAny: the check does not read the compiled template
+    checkUnknownVariables({} as any, source, catalog).map((d) => [
+      d.message.split(" ").at(-1),
+      d.line,
+      d.column,
+    ]);
+
+  // A plugin that is not installed, tested with `if`.
+  assertEquals(reported("{{ if status }}{{ status }}{{ /if }}"), []);
+  assertEquals(reported("{{- if status -}}{{- status -}}{{- /if -}}"), []);
+  // The variable of a loop, with and without trim markers.
+  assertEquals(reported("{{ for item of items }}{{ item }}{{ /for }}"), []);
+  assertEquals(reported("{{- for item of items -}}{{ item }}{{- /for -}}"), []);
+  // A lore tag that this story lacks, unless it looks like a misspelling.
+  assertEquals(reported("{{ lore_weapon }}{{ lore_scene_2 }}"), []);
+  assertEquals(reported("\n {{ lore_charcter }}"), [["lore_charcter", 2, 5]]);
+  // Comments, whatever they contain.
+  assertEquals(reported("{{# {{ one }}\n{{ two }} #}}{{ three }}"), [["three", 2, 17]]);
+
+  assertEquals(reported("{{ status }}"), [["status", 1, 4]]);
+});
````

### Patch: code

````diff
diff --git a/docs/author/prompt-template.md b/docs/author/prompt-template.md
index 08049ff..5a8c60f 100644
--- a/docs/author/prompt-template.md
+++ b/docs/author/prompt-template.md
@@ -295,7 +295,7 @@ app_commit: 4534325
 每次編輯後，前端會把當前緩衝送到 `POST /api/templates/lint`，後端走 `ventoEnv.compile()` AST 路徑收集：
 
 - `vento.unsafe-expression`：碰到 `set` / `/set` / `include` / `{{> jsExpression }}` 等被白名單拒絕的 token。
-- `vento.unknown-variable`：AST walk 發現引用了不在 catalog 內的變數名稱。
+- `vento.unknown-variable`：模板引用了不在 catalog 內的變數名稱。模板以 `{{ if }}` 檢查過的變數與 `{{ for }}` 的迴圈變數不會回報。故事可能沒有使用某個標籤的篇章，因此 `lore_*` 變數的名稱與現有變數非常接近時才會回報。
 - `vento.message-nested` / `vento.message-invalid-role`：`{{ message }}` 多訊息標籤的編譯期錯誤。
 
 `POST /api/templates/lint` 支援兩種請求型態：
diff --git a/writer/lib/misspelled-variables.ts b/writer/lib/misspelled-variables.ts
index 3867180..9c9b1c1 100644
--- a/writer/lib/misspelled-variables.ts
+++ b/writer/lib/misspelled-variables.ts
@@ -16,7 +16,26 @@ const VARIABLE_TAG =
 /** What Vento skips as a comment: from `{{#` to the first `#}}`, or to the end of the template. */
 const COMMENT = /\{\{#[\s\S]*?(?:#\}\}|$)/g;
 
-const LORE_PREFIX = "lore_";
+export const LORE_PREFIX = "lore_";
+
+/** Replaces the comments with spaces, so every other character keeps its position. */
+export function blankComments(template: string): string {
+  return template.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, " "));
+}
+
+/**
+ * Lists the variables that `template` reads and those that may be absent: a
+ * name that it tests with `if` and a name that a `for` tag binds.
+ */
+export function scanVariables(template: string): { read: Set<string>; optional: Set<string> } {
+  const read = new Set<string>();
+  const optional = new Set<string>();
+  for (const [, tested, binder, name] of blankComments(template).matchAll(VARIABLE_TAG)) {
+    if (binder) optional.add(binder);
+    (tested ? optional : read).add(name!);
+  }
+  return { read, optional };
+}
 
 function withoutDigits(name: string): string {
   return name.replace(/\d+/g, "");
@@ -38,6 +57,20 @@ function misspellingDistance(name: string, existing: string): number | null {
   return distance <= limit ? distance : null;
 }
 
+/** Returns the name in `existing` that `name` nearly matches, or `null`. */
+export function nearestName(name: string, existing: Iterable<string>): string | null {
+  let nearest: string | null = null;
+  let best = Infinity;
+  for (const candidate of existing) {
+    const distance = misspellingDistance(name, candidate);
+    if (distance !== null && distance < best) {
+      nearest = candidate;
+      best = distance;
+    }
+  }
+  return nearest;
+}
+
 /**
  * Lists the variables that `template` reads, that are not in `existing`, and
  * that nearly match a name in it. A variable that the template tests with
@@ -47,24 +80,12 @@ export function findMisspelledVariables(
   template: string,
   existing: readonly string[],
 ): MisspelledVariable[] {
-  const read = new Set<string>();
-  const skipped = new Set([...existing, "else"]);
-  for (const [, tested, binder, name] of template.replace(COMMENT, " ").matchAll(VARIABLE_TAG)) {
-    if (binder) skipped.add(binder);
-    (tested ? skipped : read).add(name!);
-  }
+  const { read, optional } = scanVariables(template);
+  const skipped = new Set([...existing, ...optional, "else"]);
   const found: MisspelledVariable[] = [];
   for (const name of read) {
     if (skipped.has(name)) continue;
-    let suggestion: string | null = null;
-    let best = Infinity;
-    for (const candidate of existing) {
-      const distance = misspellingDistance(name, candidate);
-      if (distance !== null && distance < best) {
-        suggestion = candidate;
-        best = distance;
-      }
-    }
+    const suggestion = nearestName(name, existing);
     if (suggestion !== null) found.push({ name, suggestion });
   }
   return found;
diff --git a/writer/lib/template-lint-catalog.ts b/writer/lib/template-lint-catalog.ts
index 0bd9ef6..5569a0a 100644
--- a/writer/lib/template-lint-catalog.ts
+++ b/writer/lib/template-lint-catalog.ts
@@ -69,13 +69,6 @@ const CORE_VARIABLES: ReadonlyArray<VariableRef> = [
     source: "core",
     description: "Display name of the current story",
   },
-  {
-    name: "chapter_number",
-    type: "number",
-    source: "core",
-    description:
-      "1-based index of the chapter being generated (injected when rendering plugin promptFragments)",
-  },
   {
     name: "plugin_fragments",
     type: "array",
@@ -84,6 +77,14 @@ const CORE_VARIABLES: ReadonlyArray<VariableRef> = [
   },
 ];
 
+/** The engine sets this one only when it renders a fragment of a plugin. */
+const CHAPTER_NUMBER: VariableRef = {
+  name: "chapter_number",
+  type: "number",
+  source: "core",
+  description: "1-based index of the chapter being generated",
+};
+
 const CORE_LORE_SNAPSHOT_VARS: ReadonlyArray<VariableRef> = [
   {
     name: "series_name",
@@ -129,7 +130,7 @@ export interface CatalogResult {
 /**
  * Build a variable catalog according to the templatePath kind:
  *   - `system`: core + plugin-fragment-vars + plugin-parameters + (if series/story) plugin-dynamic + lore + helpers
- *   - `plugin-fragment`: core + this plugin's fragment vars + lore (if series/story) + helpers
+ *   - `plugin-fragment`: core + chapter_number + this plugin's fragment vars + lore (if series/story) + helpers
  *   - `lore`: snapshot (lore_* + series_name + story_name) + helpers
  *
  * Each plugin's `getDynamicVariables()` is wrapped in try/catch — on throw a
@@ -156,6 +157,7 @@ export async function buildVariableCatalog(opts: CatalogBuildOptions): Promise<C
   }
 
   const out: VariableRef[] = [...CORE_VARIABLES];
+  if (opts.kind === "plugin-fragment") out.push(CHAPTER_NUMBER);
 
   for (const p of opts.pluginManager.getParameters()) {
     if (p.source === "core") continue;
diff --git a/writer/lib/template-lint-check.ts b/writer/lib/template-lint-check.ts
index 83e644e..63c5ff5 100644
--- a/writer/lib/template-lint-check.ts
+++ b/writer/lib/template-lint-check.ts
@@ -29,6 +29,7 @@
  */
 
 import type { Template as VentoTemplate } from "ventojs/core/environment.js";
+import { blankComments, LORE_PREFIX, nearestName, scanVariables } from "./misspelled-variables.ts";
 import type { Diagnostic, VariableRef } from "./template-lint.ts";
 
 /** Vento keywords that AST identifier walking should never flag as unknown vars. */
@@ -99,16 +100,9 @@ export function checkUnknownVariables(
   source: string,
   catalog: ReadonlyArray<VariableRef>,
 ): Diagnostic[] {
-  const known = new Set<string>([...catalog.map((v) => v.name), ...VENTO_KEYWORDS]);
-
-  // Collect for-of binders from the source itself (cheap, no AST needed):
-  // pattern: {{ for <ident> of <iter> }}
-  const binderRe = /\{\{\s*for\s+([a-zA-Z_]\w*)\s+of\s+([a-zA-Z_]\w*)/g;
-  let binderMatch: RegExpExecArray | null;
-  // biome-ignore lint/suspicious/noAssignInExpressions: the condition finds the next match
-  while ((binderMatch = binderRe.exec(source)) !== null) {
-    known.add(binderMatch[1]!);
-  }
+  const names = catalog.map((v) => v.name);
+  const known = new Set<string>([...names, ...VENTO_KEYWORDS, ...scanVariables(source).optional]);
+  const text = blankComments(source);
 
   // Walk every tag body — only simple-identifier tokens count. Pipe filters
   // RHS are already captured as known via VENTO_HELPERS in the catalog.
@@ -117,9 +111,9 @@ export function checkUnknownVariables(
   const seen = new Set<string>();
   let m: RegExpExecArray | null;
   // biome-ignore lint/suspicious/noAssignInExpressions: the condition finds the next match
-  while ((m = tagRe.exec(source)) !== null) {
+  while ((m = tagRe.exec(text)) !== null) {
     const raw = m[1]!.trim();
-    if (!raw || raw.startsWith("#")) continue;
+    if (!raw) continue;
     if (raw === "else" || /^\/(for|if|message)$/.test(raw)) continue;
 
     // Strip string literals (single and double quoted) before identifier
@@ -133,6 +127,9 @@ export function checkUnknownVariables(
       if (id.startsWith("__")) continue;
       if (seen.has(id)) continue;
       seen.add(id);
+      // A lore variable exists only while the story has a passage with its tag, so it is reported
+      // only when it looks like a misspelling of one that exists.
+      if (id.startsWith(LORE_PREFIX) && nearestName(id, names) === null) continue;
       const offset = m.index + m[0].indexOf(id);
       const pos = positionFromOffset(source, offset);
       diagnostics.push({
````
