# Design

## Context

- `checkUnknownVariables()` compares every identifier in a tag with the catalog and the names bound by `{{ for x of y }}`. Its regular expression for loops knows neither the trimming dash nor the form `for key, value of`.
- `findMisspelledVariables()` serves the prompt preview and the server log. It skips names tested with `if`, loop variables and comments, and it reports only names that nearly match an existing one.
- `renderSystemPrompt()` adds `chapter_number` to the context of plugin fragments only.

## Goals / Non-Goals

**Goals:** a warning of the lint means that something is wrong.

**Non-Goals:**

- Using only near matches for all variables. A name without any similar one is still a useful warning in the editor, where the plugins are known.
- Other variables that a fragment of a plugin does not receive but the catalog lists, such as `user_input`.
- `fixtureToContext()`, which sets `chapter_number` for every preview.
- Names of properties and methods, such as `slice` in `previous_context.slice(-3)`, which the lint reports today.

## Decisions

**Share only the comments and the near match.** `blankComments()` and `nearestName()` move out of `findMisspelledVariables()`, whose results do not change. The lint keeps its own search for tags: `VARIABLE_TAG` of the hint matches only tags with a single name, such as `{{ if name }}`, but the lint also reports names inside expressions. If it took the loop variables from `VARIABLE_TAG`, a loop over an expression, `{{ for item of items || [] }}`, would cause a new false warning. Names of loops and conditions are taken from the same tags that the lint scans, up to the first `}}`. Only a tag with `}}` inside an object or a string is cut short; `validateTemplate()` refuses such a tag anyway.

**Treat every name in a condition as optional.** A template that tests `!status` or `status == "x"` handles the missing variable as well. The hint does the same for a condition with a single name. A misspelled name in a condition is therefore not reported, and neither is a property such as `length` if a condition contains it.

**Leave `vento.unsafe-expression` alone.** The lint also runs `validateTemplate()`, which accepts only `if <name>` and `for <name> of <name>`. A longer condition, `else if` and `for key, value of` still cause this error, but no additional warning about their names.

**Replace comments with spaces.** The remaining characters keep their positions, so line and column stay correct.

**Treat only `lore_*` as possibly absent.** These names depend on the passages of the story. All other names come from the core or from an installed plugin. Without a selected story the catalog has no lore variables of a story, so a misspelled one is not reported there. The rule of the hint also tolerates only one edit, and none in a tag shorter than six characters, so `lore_hreo` for `lore_hero` is not reported.

### Human review

A maintainer reads the changed list entry about `vento.unknown-variable` in `docs/author/prompt-template.md`. It follows the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

### Patch: tests

````diff
diff --git a/tests/writer/lib/template-lint-branches_test.ts b/tests/writer/lib/template-lint-branches_test.ts
index 08096dd..d66296c 100644
--- a/tests/writer/lib/template-lint-branches_test.ts
+++ b/tests/writer/lib/template-lint-branches_test.ts
@@ -282,3 +282,54 @@ test("lintTemplate: catalog build failure is swallowed with warn log", async ()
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
+  assertEquals(reported('{{ if !status || mood == "sad" }}{{ status }}{{ mood }}{{ /if }}'), []);
+  assertEquals(reported("{{ if items }}{{ else if mood }}{{ mood }}{{ /if }}"), []);
+  // The variables of a loop, with and without trim markers.
+  assertEquals(reported("{{ for item of items }}{{ item }}{{ /for }}"), []);
+  assertEquals(reported("{{- for item of items -}}{{ item }}{{- /for -}}"), []);
+  assertEquals(reported("{{ for i, item of items || [] }}{{ i }}{{ item }}{{ /for }}"), []);
+  assertEquals(reported("{{ for {a, b} of items }}{{ a }}{{ b }}{{ /for }}"), []);
+  // Braces and quotes inside the strings of a condition.
+  assertEquals(reported(`{{ if mood == "}" && x == '"' && y == '"' }}{{ x }}{{ y }}{{ /if }}`), []);
+  // The collection of a loop is not optional.
+  assertEquals(reported("{{ for item of itms || items }}{{ item }}{{ /for }}"), [["itms", 1, 16]]);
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
index 08049ff..7b8a2a0 100644
--- a/docs/author/prompt-template.md
+++ b/docs/author/prompt-template.md
@@ -295,7 +295,7 @@ app_commit: 4534325
 每次編輯後，前端會把當前緩衝送到 `POST /api/templates/lint`，後端走 `ventoEnv.compile()` AST 路徑收集：
 
 - `vento.unsafe-expression`：碰到 `set` / `/set` / `include` / `{{> jsExpression }}` 等被白名單拒絕的 token。
-- `vento.unknown-variable`：AST walk 發現引用了不在 catalog 內的變數名稱。
+- `vento.unknown-variable`：模板引用了不在 catalog 內的變數名稱。Lint 不會回報模板以 `{{ if }}` 檢查過的變數，也不會回報 `{{ for }}` 的迴圈變數。故事可能沒有使用某個標籤的篇章，因此對於不在 catalog 內的 `lore_*` 變數，Lint 只在名稱與現有變數非常接近時回報。
 - `vento.message-nested` / `vento.message-invalid-role`：`{{ message }}` 多訊息標籤的編譯期錯誤。
 
 `POST /api/templates/lint` 支援兩種請求型態：
diff --git a/writer/lib/misspelled-variables.ts b/writer/lib/misspelled-variables.ts
index 3867180..10d4371 100644
--- a/writer/lib/misspelled-variables.ts
+++ b/writer/lib/misspelled-variables.ts
@@ -16,7 +16,12 @@ const VARIABLE_TAG =
 /** What Vento skips as a comment: from `{{#` to the first `#}}`, or to the end of the template. */
 const COMMENT = /\{\{#[\s\S]*?(?:#\}\}|$)/g;
 
-const LORE_PREFIX = "lore_";
+export const LORE_PREFIX = "lore_";
+
+/** Replaces the comments with spaces, so every other character keeps its position. */
+export function blankComments(template: string): string {
+  return template.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, " "));
+}
 
 function withoutDigits(name: string): string {
   return name.replace(/\d+/g, "");
@@ -38,6 +43,20 @@ function misspellingDistance(name: string, existing: string): number | null {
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
@@ -49,22 +68,14 @@ export function findMisspelledVariables(
 ): MisspelledVariable[] {
   const read = new Set<string>();
   const skipped = new Set([...existing, "else"]);
-  for (const [, tested, binder, name] of template.replace(COMMENT, " ").matchAll(VARIABLE_TAG)) {
+  for (const [, tested, binder, name] of blankComments(template).matchAll(VARIABLE_TAG)) {
     if (binder) skipped.add(binder);
     (tested ? skipped : read).add(name!);
   }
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
index 83e644e..8e61ed7 100644
--- a/writer/lib/template-lint-check.ts
+++ b/writer/lib/template-lint-check.ts
@@ -29,6 +29,7 @@
  */
 
 import type { Template as VentoTemplate } from "ventojs/core/environment.js";
+import { blankComments, LORE_PREFIX, nearestName } from "./misspelled-variables.ts";
 import type { Diagnostic, VariableRef } from "./template-lint.ts";
 
 /** Vento keywords that AST identifier walking should never flag as unknown vars. */
@@ -48,6 +49,24 @@ const VENTO_KEYWORDS: ReadonlySet<string> = new Set([
   "__messageState",
 ]);
 
+/** A tag of a template, with its content. */
+const TAG = /\{\{([\s\S]*?)\}\}/g;
+
+/** The identifiers of an expression, without those in its string literals. */
+function identifiers(expression: string): string[] {
+  // Vento string syntax matches JS-style quoting, so `{{ message "user" }}` does not name `user`.
+  const code = expression.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "");
+  return code.match(/\b[A-Za-z_]\w*\b/g) ?? [];
+}
+
+/** Every name that the template binds in a `for` tag or tests in an `if` or `else if` tag. */
+function optionalNames(text: string): string[] {
+  return [...text.matchAll(TAG)].flatMap(([, tag]) => {
+    const match = tag!.match(/^-?\s*(?:for\s([\s\S]*?)\bof\s|(?:else\s+)?if\s([\s\S]*))/);
+    return identifiers(match?.[1] ?? match?.[2] ?? "");
+  });
+}
+
 /**
  * Map a Vento `SourceError.message` containing a `multi-message:nested` /
  * `multi-message:invalid-role` tag to the corresponding lint diagnostic
@@ -99,40 +118,27 @@ export function checkUnknownVariables(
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
+  const text = blankComments(source);
+  const known = new Set<string>([...names, ...VENTO_KEYWORDS, ...optionalNames(text)]);
 
   // Walk every tag body — only simple-identifier tokens count. Pipe filters
   // RHS are already captured as known via VENTO_HELPERS in the catalog.
-  const tagRe = /\{\{([\s\S]*?)\}\}/g;
   const diagnostics: Diagnostic[] = [];
   const seen = new Set<string>();
-  let m: RegExpExecArray | null;
-  // biome-ignore lint/suspicious/noAssignInExpressions: the condition finds the next match
-  while ((m = tagRe.exec(source)) !== null) {
+  for (const m of text.matchAll(TAG)) {
     const raw = m[1]!.trim();
-    if (!raw || raw.startsWith("#")) continue;
+    if (!raw) continue;
     if (raw === "else" || /^\/(for|if|message)$/.test(raw)) continue;
 
-    // Strip string literals (single and double quoted) before identifier
-    // extraction so e.g. `{{ message "user" }}` does not flag `user` as
-    // unknown. Vento string syntax matches JS-style quoting.
-    const expr = raw.replace(/"(?:[^"\\]|\\.)*"/g, "").replace(/'(?:[^'\\]|\\.)*'/g, "");
-
-    const idents = expr.match(/\b[A-Za-z_]\w*\b/g) ?? [];
-    for (const id of idents) {
+    for (const id of identifiers(raw)) {
       if (known.has(id) || VENTO_KEYWORDS.has(id)) continue;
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
