# Design

## Context

- `validateTemplate()` in `writer/lib/template.ts` is the only check. It runs when a template or a lore passage is saved, for a template override, for a custom prompt file and for each lore passage before rendering, for plugin fragments while the plugins load, in the preview and in the lint.
- Vento 2.3.1 compiles `x |> name` to a call of `ventoEnv.filters[name]` when that exists. Otherwise it uses a global function of that name, or a method of the value.
- `VENTO_HELPERS` in `writer/lib/vento-helpers.ts` lists the filters that Vento registers itself. The reader has a copy in `reader-src/src/lib/template.ts`, and `scripts/check-vento-helpers.ts` compares both with the engine.
- The built-in `system.md` is read from the disk and not checked. It contains no filter.

## Goals / Non-Goals

**Goals:** the check accepts exactly the filters of one list, and every place that offers filters uses this list.

**Non-Goals:**

- What a tag may contain apart from filters. The rules for plain variables, `for`, `if` and `message` stay as they are.
- Filters with arguments. The check has never accepted parentheses.
- Registering own filters on `ventoEnv`.
- Checking the built-in `system.md`.

## Decisions

**Allow a string method only when it takes no argument, returns a string and leaves the value unchanged.** The five methods meet this rule and cover what a prompt needs. `trim` was named in the documentation before. Methods of arrays, constructors, conversion functions and `toString` do not meet the rule, or add nothing.

**Keep `VENTO_HELPERS` and add `TEMPLATE_FILTERS`.** `VENTO_HELPERS` has to match the registry of the engine, which the script checks. `TEMPLATE_FILTERS` is `[...VENTO_HELPERS, ...TEMPLATE_STRING_METHODS]`. Registering the five methods as filters of the engine instead would make both lists equal, but it changes the engine for one purpose only.

**Report one error for each expression.** The text is `Unsafe template expression at position N: {{ … }} (filter not allowed: x; allowed: empty, escape, …)`. The first part is unchanged, because the lint reads the position from it.

**Fix the comment rule in the same place.** The check accepted every tag whose trimmed content starts with `#`. Vento treats only the literal `{{#` as a comment, so the check has to do the same, or a tag could avoid the list.

The spec `lore-vento-rendering` demanded that a corpus renders as before a past change, and used the filter `upper`, which does not exist. The spec `vento-error-handling` expected the engine to report a missing filter. Both contradict the new list, and the deltas correct them.

## Risks / Trade-offs

- [A user has a saved template with another filter] → The error in the chat, in the preview and in the lint names the filter and the allowed ones.
- `trim` on a value that is no string still fails while the prompt is rendered, with the error of the engine.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In the user interface: the five descriptions in `HELPER_DOCS` of `cm-vento-complete.ts`.
- In `docs/plugin-dev/security.md`: the list of filters and the paragraph about its source.
- In `docs/author/prompt-template.md`: the three changed lines.

### Patch: tests

````diff
diff --git a/reader-src/src/lib/__tests__/cm-vento-complete.test.ts b/reader-src/src/lib/__tests__/cm-vento-complete.test.ts
index a372c5a..dc4322f 100644
--- a/reader-src/src/lib/__tests__/cm-vento-complete.test.ts
+++ b/reader-src/src/lib/__tests__/cm-vento-complete.test.ts
@@ -1,6 +1,6 @@
 // Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
 import { ventoCompletionSource } from "@/lib/cm-vento-complete";
-import { VENTO_HELPERS } from "@/lib/template";
+import { TEMPLATE_FILTERS } from "@/lib/template";
 import { EditorState } from "@codemirror/state";
 import { CompletionContext } from "@codemirror/autocomplete";
 import type { VariableEntry } from "@/lib/template-api";
@@ -11,13 +11,13 @@ function makeCtx(doc: string, pos = doc.length, explicit = true): CompletionCont
 }
 
 describe("ventoCompletionSource", () => {
-  it("returns full VENTO_HELPERS list after `|>`", () => {
+  it("offers exactly the allowed filters after `|>`", () => {
     const src = ventoCompletionSource(() => []);
     const ctx = makeCtx("{{ foo |> ");
     const res = src(ctx) as { options: { label: string }[] } | null;
     expect(res).not.toBeNull();
     const labels = res!.options.map((o) => o.label).sort();
-    expect(labels).toEqual([...VENTO_HELPERS].sort());
+    expect(labels).toEqual([...TEMPLATE_FILTERS].sort());
   });
 
   it("returns variable catalog after `{{ `", () => {
diff --git a/tests/writer/lib/template-lint_test.ts b/tests/writer/lib/template-lint_test.ts
index a1c1396..ed686f5 100644
--- a/tests/writer/lib/template-lint_test.ts
+++ b/tests/writer/lib/template-lint_test.ts
@@ -118,3 +118,28 @@ test("lintTemplate: refuses templates over max length", async () => {
     await fs.rm(tmp, { recursive: true });
   }
 });
+
+test("lintTemplate: knows the allowed filters and names a refused one", async () => {
+  const { pm, tmp } = await mkPM();
+  const lint = (source: string) =>
+    lintTemplate({
+      source,
+      templatePath: "system.md",
+      kind: "system",
+      ventoEnv: mkEnv(),
+      pluginManager: pm,
+      playgroundDir: tmp,
+    });
+  try {
+    assertEquals(await lint("{{ user_input |> trim |> toUpperCase }}"), []);
+
+    const refused = (await lint("a\n{{ user_input |> upper }}")).filter(
+      (d) => d.ruleId === "vento.unsafe-expression",
+    );
+    assertEquals(refused.length, 1);
+    assertEquals([refused[0]!.line, refused[0]!.column], [2, 1]);
+    assert(refused[0]!.message.includes("filter not allowed: upper"));
+  } finally {
+    await fs.rm(tmp, { recursive: true });
+  }
+});
diff --git a/tests/writer/lib/template_test.ts b/tests/writer/lib/template_test.ts
index de9b0ec..be8e3bb 100644
--- a/tests/writer/lib/template_test.ts
+++ b/tests/writer/lib/template_test.ts
@@ -16,9 +16,10 @@
 import fs from "node:fs/promises";
 import { join } from "node:path";
 import process from "node:process";
-import { assert, assertEquals, assertExists, assertMatch } from "@std/assert";
+import { assert, assertEquals, assertExists, assertMatch, assertStringIncludes } from "@std/assert";
 import { test } from "../../_support/harness.ts";
 import { createTemplateEngine, validateTemplate } from "../../../writer/lib/template.ts";
+import { TEMPLATE_FILTERS } from "../../../writer/lib/vento-helpers.ts";
 import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
 import { PLAYGROUND_DIR } from "../../../writer/lib/config.ts";
 
@@ -37,7 +38,10 @@ test("validateTemplate", async (t) => {
     });
 
     await t.step("allows pipe filters", () => {
-      assertEquals(validateTemplate("{{ variable |> filter }}"), []);
+      assertEquals(validateTemplate("{{ variable |> trim }}"), []);
+      for (const name of TEMPLATE_FILTERS) {
+        assertEquals(validateTemplate(`{{- variable |>${name}\n|> trim -}}`), [], name);
+      }
     });
 
     await t.step("rejects includes (file-inclusion vector)", () => {
@@ -46,7 +50,8 @@ test("validateTemplate", async (t) => {
     });
 
     await t.step("allows comments", () => {
-      assertEquals(validateTemplate("{{ # this is a comment }}"), []);
+      assertEquals(validateTemplate("{{# this is a comment #}}"), []);
+      assertEquals(validateTemplate("{{#- {{ inside }} -#}}"), []);
     });
 
     await t.step("allows else", () => {
@@ -65,6 +70,22 @@ test("validateTemplate", async (t) => {
   });
 
   await t.step("unsafe expressions rejected", async (t) => {
+    await t.step("rejects a filter that is not on the list, also in a chain", () => {
+      for (const name of ["String", "constructor", "toString", "at", "upper"]) {
+        for (const chain of [name, `trim |> ${name}`, `${name} |> trim`, `\n${name}\n`]) {
+          const errors = validateTemplate(`x {{ variable |> ${chain} }}`);
+          assertEquals(errors.length, 1, chain);
+          assertMatch(errors[0]!, /^Unsafe template expression at position 2: /);
+          assertStringIncludes(errors[0]!, `filter not allowed: ${name}; allowed: empty, `);
+        }
+      }
+    });
+
+    await t.step("rejects a comment that Vento would compile", () => {
+      assertEquals(validateTemplate("{{ # text }}").length, 1);
+      assertEquals(validateTemplate("{{-# text }}").length, 1);
+    });
+
     await t.step("rejects process.env access", () => {
       const errors = validateTemplate("{{ process.env.SECRET }}");
       assertEquals(errors.length, 1);
@@ -552,8 +573,8 @@ test("lore Vento rendering", async (t) => {
       const corpus = [
         "{{ series_name }}",
         "{{ lore_character }}",
-        "{{ lore_character |> upper }}",
-        "{{ lore_character |> upper |> trim }}",
+        "{{ lore_character |> toUpperCase }}",
+        "{{ lore_character |> toUpperCase |> trim }}",
         "{{ for x of items }}{{ x }}{{ /for }}",
         "{{ if enabled }}on{{ else }}off{{ /if }}",
         `{{ message "user" }}hi{{ /message }}`,
````

### Patch: code

````diff
diff --git a/reader-src/src/lib/cm-vento-complete.ts b/reader-src/src/lib/cm-vento-complete.ts
index 0498b01..c887c7a 100644
--- a/reader-src/src/lib/cm-vento-complete.ts
+++ b/reader-src/src/lib/cm-vento-complete.ts
@@ -16,7 +16,7 @@
 /**
  * CodeMirror 6 completion source for Vento templates. Two trigger sites:
  *
- *  • After `|>`  → list every entry of `VENTO_HELPERS` with a short doc.
+ *  • After `|>`  → list every entry of `TEMPLATE_FILTERS` with a short doc.
  *  • After `{{` or `{{-` (in tag opening context) → list the variable catalog
  *    passed in by the caller, each entry attributed to its source
  *    (core / lore / plugin-fragment / plugin-dynamic / vento-helper).
@@ -29,13 +29,18 @@ import {
   type CompletionResult,
   type CompletionSource,
 } from "@codemirror/autocomplete";
-import { VENTO_HELPERS, type VentoHelper } from "@/lib/template";
+import { TEMPLATE_FILTERS, type TemplateFilter } from "@/lib/template";
 import type { VariableEntry } from "@/lib/template-api";
 
-const HELPER_DOCS: Record<VentoHelper, string> = {
+const HELPER_DOCS: Record<TemplateFilter, string> = {
   empty: "若值為 null/undefined/空字串/空陣列/空物件則回傳指定預設值，否則回傳原值。",
   escape: "將值轉換為 HTML 實體（&、<、>、\"、' → &amp; 等）。",
   unescape: "將 HTML 實體還原為原始字元。",
+  trim: "移除字串前後的空白與換行。",
+  trimStart: "移除字串開頭的空白與換行。",
+  trimEnd: "移除字串結尾的空白與換行。",
+  toUpperCase: "將字串中的字母轉為大寫。",
+  toLowerCase: "將字串中的字母轉為小寫。",
 };
 
 const SOURCE_BADGE: Record<VariableEntry["source"], string> = {
@@ -48,7 +53,7 @@ const SOURCE_BADGE: Record<VariableEntry["source"], string> = {
 };
 
 function helperCompletions(): Completion[] {
-  return VENTO_HELPERS.map((name) => ({
+  return TEMPLATE_FILTERS.map((name) => ({
     label: name,
     type: "function",
     detail: "vento-helper",
diff --git a/reader-src/src/lib/template.ts b/reader-src/src/lib/template.ts
index d08fb36..26c648c 100644
--- a/reader-src/src/lib/template.ts
+++ b/reader-src/src/lib/template.ts
@@ -28,3 +28,18 @@ export const VENTO_HELPERS = ["empty", "escape", "unescape"] as const;
 
 /** Union type of valid Vento helper names. */
 export type VentoHelper = (typeof VENTO_HELPERS)[number];
+
+/** Mirror of `TEMPLATE_STRING_METHODS` in `writer/lib/vento-helpers.ts`. */
+export const TEMPLATE_STRING_METHODS = [
+  "trim",
+  "trimStart",
+  "trimEnd",
+  "toUpperCase",
+  "toLowerCase",
+] as const;
+
+/** Every name that the server accepts after `|>`. The editor offers exactly these. */
+export const TEMPLATE_FILTERS = [...VENTO_HELPERS, ...TEMPLATE_STRING_METHODS] as const;
+
+/** Union type of the allowed filter names. */
+export type TemplateFilter = (typeof TEMPLATE_FILTERS)[number];
diff --git a/scripts/check-vento-helpers.ts b/scripts/check-vento-helpers.ts
index a33d72d..957a1e6 100644
--- a/scripts/check-vento-helpers.ts
+++ b/scripts/check-vento-helpers.ts
@@ -4,12 +4,19 @@
 // and the frontend mirror `reader-src/src/lib/template.ts` agree with the
 // actual default filter registry exposed by ventojs at runtime. Exits
 // non-zero if any of the three lists diverge so CI/pre-commit catches
-// upstream changes or mismatched mirrors.
+// upstream changes or mismatched mirrors. The list of filters that templates may
+// use, TEMPLATE_FILTERS, also has to be the same on both sides.
 
 import process from "node:process";
 import vento from "ventojs";
-import { VENTO_HELPERS as BACKEND_HELPERS } from "../writer/lib/vento-helpers.ts";
-import { VENTO_HELPERS as FRONTEND_HELPERS } from "../reader-src/src/lib/template.ts";
+import {
+  TEMPLATE_FILTERS as BACKEND_FILTERS,
+  VENTO_HELPERS as BACKEND_HELPERS,
+} from "../writer/lib/vento-helpers.ts";
+import {
+  TEMPLATE_FILTERS as FRONTEND_FILTERS,
+  VENTO_HELPERS as FRONTEND_HELPERS,
+} from "../reader-src/src/lib/template.ts";
 
 const env = vento();
 const actual = Object.keys(env.filters).sort();
@@ -46,4 +53,13 @@ if (fail) {
   if (mirrorDrift) console.error("  backend vs frontend mirror mismatch");
   process.exit(1);
 }
+
+const allowed = [...BACKEND_FILTERS].sort();
+const offered = [...FRONTEND_FILTERS].sort();
+if (allowed.join(",") !== offered.join(",")) {
+  console.error("TEMPLATE_FILTERS drift detected");
+  console.error("  backend: ", allowed);
+  console.error("  frontend:", offered);
+  process.exit(1);
+}
 console.log(`VENTO_HELPERS in sync (${backend.length} entries):`, backend.join(", "));
diff --git a/writer/lib/template-lint-catalog.ts b/writer/lib/template-lint-catalog.ts
index 5569a0a..9a1c7b8 100644
--- a/writer/lib/template-lint-catalog.ts
+++ b/writer/lib/template-lint-catalog.ts
@@ -33,7 +33,7 @@
  */
 
 import { errorMessage } from "./errors.ts";
-import { VENTO_HELPERS } from "./vento-helpers.ts";
+import { TEMPLATE_FILTERS } from "./vento-helpers.ts";
 import { resolveLoreVariables } from "./lore.ts";
 import type { PluginManager } from "./plugin-manager.ts";
 import type { TemplateKind, VariableRef } from "./template-lint.ts";
@@ -138,10 +138,10 @@ export interface CatalogResult {
  */
 export async function buildVariableCatalog(opts: CatalogBuildOptions): Promise<CatalogResult> {
   const warnings: string[] = [];
-  const helpers: VariableRef[] = VENTO_HELPERS.map((h) => ({
+  const helpers: VariableRef[] = TEMPLATE_FILTERS.map((h) => ({
     name: h,
     source: "vento-helper" as const,
-    description: `Vento built-in pipe filter |> ${h}`,
+    description: `Pipe filter |> ${h}`,
   }));
 
   if (opts.kind === "lore") {
diff --git a/writer/lib/template-lint-check.ts b/writer/lib/template-lint-check.ts
index 8e61ed7..29d643d 100644
--- a/writer/lib/template-lint-check.ts
+++ b/writer/lib/template-lint-check.ts
@@ -123,7 +123,7 @@ export function checkUnknownVariables(
   const known = new Set<string>([...names, ...VENTO_KEYWORDS, ...optionalNames(text)]);
 
   // Walk every tag body — only simple-identifier tokens count. Pipe filters
-  // RHS are already captured as known via VENTO_HELPERS in the catalog.
+  // RHS are already captured as known via TEMPLATE_FILTERS in the catalog.
   const diagnostics: Diagnostic[] = [];
   const seen = new Set<string>();
   for (const m of text.matchAll(TAG)) {
diff --git a/writer/lib/template.ts b/writer/lib/template.ts
index fd5e368..7657800 100644
--- a/writer/lib/template.ts
+++ b/writer/lib/template.ts
@@ -24,6 +24,7 @@ import { PLAYGROUND_DIR, ROOT_DIR } from "./config.ts";
 import { buildVentoError } from "./errors.ts";
 import { generateLoreVariables, resolveLoreVariables } from "./lore.ts";
 import { createLogger } from "./logger.ts";
+import { TEMPLATE_FILTERS } from "./vento-helpers.ts";
 import { findMisspelledVariables } from "./misspelled-variables.ts";
 import {
   assertHasUserMessage,
@@ -35,10 +36,12 @@ import {
 
 const log = createLogger("template");
 
+const ALLOWED_FILTERS: ReadonlySet<string> = new Set(TEMPLATE_FILTERS);
+
 /**
  * Validate a Vento template string — only safe expressions are allowed.
  * Prevents SSTI by whitelisting: simple variables, for/if control flow,
- * pipe filters, includes, and comments.
+ * message tags, the pipe filters in `TEMPLATE_FILTERS`, and comments.
  * @returns {string[]} Array of error messages (empty = valid)
  */
 export function validateTemplate(templateStr: string): string[] {
@@ -58,8 +61,8 @@ export function validateTemplate(templateStr: string): string[] {
     const expr = match[1]!.trim().replace(/^-/, "").replace(/-$/, "").trim();
     if (!expr) continue;
 
-    // Vento comments
-    if (expr.startsWith("#")) continue;
+    // Vento comments. Vento knows them only by the literal `{{#`; it compiles `{{ # … }}`.
+    if (match[1]!.startsWith("#")) continue;
 
     // Reject any identifier token starting with `__` (reserved for internal
     // side-channel state such as `__messageState`). This prevents user
@@ -87,7 +90,19 @@ export function validateTemplate(templateStr: string): string[] {
     // Simple variable: <ident>
     if (/^[a-zA-Z_]\w*$/.test(expr)) continue;
     // Variable with pipe filters: <ident> |> <filter> (one or more)
-    if (/^[a-zA-Z_]\w*(\s*\|>\s*[a-zA-Z_]\w*)+$/.test(expr)) continue;
+    if (/^[a-zA-Z_]\w*(\s*\|>\s*[a-zA-Z_]\w*)+$/.test(expr)) {
+      const refused = expr
+        .split("|>")
+        .slice(1)
+        .map((name) => name.trim())
+        .filter((name) => !ALLOWED_FILTERS.has(name));
+      if (refused.length === 0) continue;
+      errors.push(
+        `Unsafe template expression at position ${match.index}: {{ ${expr} }} ` +
+          `(filter not allowed: ${refused.join(", ")}; allowed: ${TEMPLATE_FILTERS.join(", ")})`,
+      );
+      continue;
+    }
     // Include: disallowed — potential file-inclusion vector in user templates
 
     errors.push(`Unsafe template expression at position ${match.index}: {{ ${expr} }}`);
diff --git a/writer/lib/vento-helpers.ts b/writer/lib/vento-helpers.ts
index dd9ca26..ae8cc22 100644
--- a/writer/lib/vento-helpers.ts
+++ b/writer/lib/vento-helpers.ts
@@ -31,3 +31,19 @@ export const VENTO_HELPERS = ["empty", "escape", "unescape"] as const;
 
 /** Union type of valid Vento helper names. */
 export type VentoHelper = (typeof VENTO_HELPERS)[number];
+
+/**
+ * String methods that a template may use as a filter. Vento passes a filter name that is not in
+ * `ventoEnv.filters` on to a global function or to a method of the value, so a method belongs here
+ * only when it takes no argument, returns a string and leaves the value unchanged.
+ */
+export const TEMPLATE_STRING_METHODS = [
+  "trim",
+  "trimStart",
+  "trimEnd",
+  "toUpperCase",
+  "toLowerCase",
+] as const;
+
+/** Every name that `validateTemplate()` accepts after `|>`. */
+export const TEMPLATE_FILTERS = [...VENTO_HELPERS, ...TEMPLATE_STRING_METHODS] as const;
````

### Patch: docs

````diff
diff --git a/AGENTS.md b/AGENTS.md
index 349e853..2255d44 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -451,7 +451,7 @@ Key files:
 - **Authentication**: Passphrase via `X-Passphrase` header (HTTP) or first-message auth (WebSocket), timing-safe comparison (`timingSafeEqual` from `node:crypto`)
 - **Rate limiting**: Global 300 req/min, auth 30 req/min, chat 30 req/min, preview-prompt 60 req/min (WebSocket bypasses rate limiting)
 - **Path traversal prevention**: `isValidParam()`, `safePath()`, `isPathContained()`, `isValidPluginName()` — all enforce directory boundaries
-- **SSTI prevention**: `validateTemplate()` whitelist-only parser for user-submitted Vento templates — blocks function calls, property access, `process.env`
+- **SSTI prevention**: `validateTemplate()` whitelist-only parser for user-submitted Vento templates — blocks function calls, property access, `process.env`, and every pipe filter that is not in `TEMPLATE_FILTERS` (`writer/lib/vento-helpers.ts`)
 - **Frontend security**: DOMPurify on all rendered HTML, CSP via `<meta>` tag with SRI hashes
 - **HTTP hardening**: Hono secureHeaders middleware
 
diff --git a/docs/author/prompt-template.md b/docs/author/prompt-template.md
index 7d491a5..7c8aaa8 100644
--- a/docs/author/prompt-template.md
+++ b/docs/author/prompt-template.md
@@ -167,7 +167,7 @@ Vento 的 `set` / `/set` / `include` 區塊指令在本專案中**已被 SSTI 
 
 - **抽出一段 Markdown 重用** → 由外掛在 `promptFragments` 宣告該檔案，指定 `variable` 名稱，模板中以 `{{ my_instructions }}` 引用。
 - **根據資料動態組裝字串** → 由外掛後端模組匯出 `getDynamicVariables()`，把計算好的字串回傳；模板僅做純插值。
-- **暫存中間結果** → 改在資料來源端處理；模板層僅允許 `|> trim` 之類的管道過濾器。
+- **暫存中間結果** → 改在資料來源端處理；模板層只能使用 `empty`、`escape`、`unescape`、`trim`、`trimStart`、`trimEnd`、`toUpperCase`、`toLowerCase` 這幾個管道過濾器。
 
 範例：
 
@@ -270,7 +270,7 @@ Vento 會把不存在的變數渲染成空白，而且不會報錯。「預覽 P
 頁面採三欄佈局：
 
 1. **左欄 — 檔案樹**：列出可編輯的 `system.md`、所有外掛的 `promptFragments[].file`、以及三層 lore 篇章（global／series／story）。外掛 fragment 節點旁顯示**唯讀**徽章。
-2. **中欄 — CodeMirror 6 編輯器**：內建 Vento tokenizer 與自動完成（從 `VENTO_HELPERS` const 取得 filter 列表）。`set` / `/set` / `include` / `{{> jsExpression }}` token 會被標為紅色錯誤。
+2. **中欄 — CodeMirror 6 編輯器**：內建 Vento tokenizer 與自動完成（從 `TEMPLATE_FILTERS` const 取得 filter 列表）。`set` / `/set` / `include` / `{{> jsExpression }}` token 會被標為紅色錯誤。
 3. **右欄 — 預覽**：對主模板與外掛片段依序列出最終的 messages 陣列；對 lore 條目回退為純 Markdown 區塊。
 
 <!-- screenshot-recipe
@@ -294,7 +294,7 @@ app_commit: 4534325
 
 每次編輯後，前端會把當前緩衝送到 `POST /api/templates/lint`，後端走 `ventoEnv.compile()` AST 路徑收集：
 
-- `vento.unsafe-expression`：碰到 `set` / `/set` / `include` / `{{> jsExpression }}` 等被白名單拒絕的 token。
+- `vento.unsafe-expression`：碰到 `set` / `/set` / `include` / `{{> jsExpression }}` 等被白名單拒絕的 token，或清單以外的管道過濾器。
 - `vento.unknown-variable`：模板引用了不在 catalog 內的變數名稱。Lint 不會回報模板以 `{{ if }}` 檢查過的變數，也不會回報 `{{ for }}` 的迴圈變數。故事可能沒有使用某個標籤的篇章，因此對於不在 catalog 內的 `lore_*` 變數，Lint 只在名稱與現有變數非常接近時回報。
 - `vento.message-nested` / `vento.message-invalid-role`：`{{ message }}` 多訊息標籤的編譯期錯誤。
 
diff --git a/docs/plugin-dev/security.md b/docs/plugin-dev/security.md
index 52ca85a..e20be40 100644
--- a/docs/plugin-dev/security.md
+++ b/docs/plugin-dev/security.md
@@ -17,10 +17,12 @@ Plugin 系統在多個層面實施安全防護：
 - 簡單變數引用（`{{ variable_name }}`）
 - `for ... of` 迴圈
 - `if` / `else` 條件判斷
-- Pipe filter（`|> trim`）
+- Pipe filter：`empty`、`escape`、`unescape`、`trim`、`trimStart`、`trimEnd`、`toUpperCase`、`toLowerCase`
 - 註解（`{{# comment #}}`）
 
-函式呼叫、屬性存取（`.`）、`process.env` 等運算式一律被拒絕，模板大小限制為 500KB。
+函式呼叫、屬性存取（`.`）、`process.env` 等運算式，以及清單以外的 filter，一律被拒絕。模板大小限制為 500KB。
+
+filter 清單的來源是 `writer/lib/vento-helpers.ts` 的 `TEMPLATE_FILTERS`，驗證、模板檢查與編輯器的自動完成都使用它。字串方法必須不接受引數、回傳字串，並且不改變原值，才可加入這份清單。
 
 ## 前端模組靜態服務
 
````
