# Design

## Context

- `compileStripTagEntry()` in `writer/lib/plugin-strip-tags.ts` and `compileDisplayStripPatterns()` in `reader-src/src/composables/usePlugins.ts` cut the flags off and join all patterns with `|` into one `RegExp` with the flags `gi`. The backend uses the result for the prompt (`promptStripTags`) and for the export (both fields).
- The reader skipped unusable entries without a message. The backend logs "Plugin has invalid regex stripTag — skipping"; a test matches `invalid regex stripTag`.
- The plugins below `plugins/` only declare plain names.

## The contract

An entry of `promptStripTags` or `displayStripTags` is one of these:

| Entry | Meaning |
|---|---|
| `name` | Removes `<name>…</name>`, shortest match, in any letter case |
| `/pattern/flags` | Removes every match of `pattern`. The last `/` separates the flags |

| Flag | Meaning |
|---|---|
| `i` | The pattern ignores the letter case. Without `i` it does not |
| `m` | `^` and `$` match at every line |
| `s` | `.` also matches line breaks |
| `g` | Allowed and without effect. Every match is removed, with or without it |

- A flag applies to its own entry only.
- An entry is skipped with a warning, and the others still work, when the pattern is empty, the closing `/` is missing, the pattern is no valid regular expression, a flag is repeated, or a flag other than `g`, `i`, `m` and `s` is present. The reader also skips a pattern that needs more than 100 ms for its probe text.
- A back-reference needs a named group, such as `(?<tag>a|b)` with `\k<tag>`. Entries may use the same name, because each is an alternative of its own. An entry with `\k<tag>` but without that group is skipped with a warning. A number such as `\1` is not supported: the backend joins all entries, so it counts the groups of the others too.
- What changes: `/<Task>.*?<\/Task>/g` used to remove `<task>` too and now does not. `/…/` without flags behaves like `/…/g`. `/…/gi` behaves as before. `m` and `s`, which had no effect, have one now.

## Goals / Non-Goals

**Goals:** the prompt, the export and the reader follow the flags that a plugin author writes, by the same rules.

**Non-Goals:**

- The flags `u`, `v`, `y` and `d`. They change the syntax of the pattern or the position of the match, and no plugin uses them.
- Numbered back-references. They did not work in the backend before either.
- A probe for slow patterns in the backend.
- Manifests of the separate plugin repository.

## Decisions

**The backend keeps one expression and puts the flags into it.** `getStripTagPatterns()` returns one `RegExp`, and its callers rely on that. An entry becomes `(?i:…)`, `(?ims:…)` or `(?:…)`, which Bun 1.4.4 supports. The combined expression only has the flag `g`.

**The reader keeps a list of expressions.** Flags inside a pattern need Chrome 125, Firefox 132 or Safari 26, and the reader supports older browsers. It applies the expressions one after another.

**Both sides compile an entry next to a named group before they accept it.** A pattern with `\k<tag>` but without that group is valid on its own and matches the text `k<tag>`. Next to an entry with a named group it is a syntax error, so it would break the combined expression of the backend for every plugin. This check, its tests and a test of the flags in `getCombinedStripTagPatterns()` were added during implementation; the patches below do not contain them.

### Patch: tests

````diff
diff --git a/reader-src/src/composables/__tests__/usePlugins.test.ts b/reader-src/src/composables/__tests__/usePlugins.test.ts
index ab6a16d..5f13381 100644
--- a/reader-src/src/composables/__tests__/usePlugins.test.ts
+++ b/reader-src/src/composables/__tests__/usePlugins.test.ts
@@ -88,6 +88,39 @@ describe("usePlugins", () => {
     expect(result).toBe("before  after");
   });
 
+  it("applies the flags of each displayStripTags entry to that entry only", async () => {
+    mockFetch([
+      {
+        name: "flags",
+        hasFrontendModule: false,
+        displayStripTags: ["plain", "/exact/g", "/loose/i", "/^line$/gm", "/dot.all/s"],
+      },
+    ]);
+    const p = await getPlugins();
+    await p.initPlugins();
+    expect(p.applyDisplayStrip("<PLAIN>x</plain>-exact-Exact-exact")).toBe("--Exact-");
+    expect(p.applyDisplayStrip("loose-LOOSE")).toBe("-");
+    expect(p.applyDisplayStrip("a\nline\nLINE")).toBe("a\n\nLINE");
+    expect(p.applyDisplayStrip("dot\nall Dot\nall")).toBe(" Dot\nall");
+  });
+
+  it.each([
+    ["an empty pattern", "//g"],
+    ["a pattern without an end", "/kept"],
+    ["an invalid pattern", "/[kept/"],
+    ["an unsupported flag", "/kept/u"],
+    ["a repeated flag", "/kept/gg"],
+    ["a pattern that takes too long", "/(a+)+(b+)+c|kept/"],
+  ])("skips %s in displayStripTags with a warning", async (_kind, tag) => {
+    mockFetch([{ name: "bad", hasFrontendModule: false, displayStripTags: [tag, "good"] }]);
+    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
+    const p = await getPlugins();
+    await p.initPlugins();
+    expect(p.applyDisplayStrip("kept<good>x</good>")).toBe("kept");
+    expect(warnSpy).toHaveBeenCalled();
+    warnSpy.mockRestore();
+  });
+
   it("handles plugins with no displayStripTags", async () => {
     mockFetch([{ name: "no-strip", hasFrontendModule: false }]);
     const p = await getPlugins();
diff --git a/tests/writer/lib/plugin-manager_test.ts b/tests/writer/lib/plugin-manager_test.ts
index 36f4bd2..5522ef6 100644
--- a/tests/writer/lib/plugin-manager_test.ts
+++ b/tests/writer/lib/plugin-manager_test.ts
@@ -134,6 +134,43 @@ test("PluginManager", async (t) => {
 
         assertEquals(pm.getStripTagPatterns(), null);
       });
+
+      await t.step("applies the flags of each entry to that entry only", async () => {
+        const pluginDir = join(tmpDir, "flags");
+        const pDir = join(pluginDir, "flags-plugin");
+        await fs.mkdir(pDir, { recursive: true });
+        await fs.writeFile(
+          join(pDir, "plugin.json"),
+          JSON.stringify({
+            name: "flags-plugin",
+            displayName: "flags-plugin",
+            version: "1.0.0",
+            promptStripTags: [
+              "plain",
+              "/exact/g",
+              "/loose/i",
+              "/^line$/gm",
+              "/dot.all/s",
+              "/(?<tag>P|Q)-\\k<tag>/",
+              "/(?<tag>R|S)-\\k<tag>/",
+              "/twice/gg",
+              "/sticky/y",
+            ],
+          }),
+        );
+
+        const hd = new HookDispatcher();
+        const pm = new PluginManager(pluginDir, undefined, hd, makeTempDirSync());
+        await pm.init();
+
+        const strip = (text: string) => text.replace(pm.getStripTagPatterns()!, "_");
+        assertEquals(strip("<PLAIN>x</plain> exact Exact exact"), "_ _ Exact _");
+        assertEquals(strip("loose LOOSE"), "_ _");
+        assertEquals(strip("a\nline\nLINE"), "a\n_\nLINE");
+        assertEquals(strip("dot\nall Dot\nall"), "_ Dot\nall");
+        assertEquals(strip("P-P P-Q R-R S-R"), "_ P-Q _ S-R");
+        assertEquals(strip("twice sticky"), "twice sticky");
+      });
     });
 
     await t.step("getCombinedStripTagPatterns", async (t) => {
````

### Patch: code

````diff
diff --git a/reader-src/src/composables/usePlugins.ts b/reader-src/src/composables/usePlugins.ts
index 1bc47a5..d40a1c3 100644
--- a/reader-src/src/composables/usePlugins.ts
+++ b/reader-src/src/composables/usePlugins.ts
@@ -15,7 +15,7 @@ export const settingsRevision = ref(0);
 
 let initPromise: Promise<void> | null = null;
 
-let displayStripRegex: RegExp | null = null;
+let displayStripPatterns: RegExp[] = [];
 let settingsChangeSubscribed = false;
 let reRenderTimer: ReturnType<typeof setTimeout> | null = null;
 
@@ -79,54 +79,46 @@ function escapeRegex(s: string): string {
   return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
 }
 
-function isRegexSafe(pattern: string): boolean {
+function isRegexSafe(regex: RegExp): boolean {
   const probe = "a".repeat(25) + "!";
-  try {
-    const re = new RegExp(pattern);
-    const start = performance.now();
-    re.test(probe);
-    return performance.now() - start < 100;
-  } catch {
-    return false;
+  const start = performance.now();
+  regex.test(probe);
+  return performance.now() - start < 100;
+}
+
+/** Compiles one `displayStripTags` entry and throws when it cannot be used. */
+function compileDisplayStripTag(tag: string): RegExp {
+  if (!tag.startsWith("/")) {
+    return new RegExp(`<${escapeRegex(tag)}>[\\s\\S]*?</${escapeRegex(tag)}>`, "gi");
   }
+  const lastSlash = tag.lastIndexOf("/");
+  const inner = tag.slice(1, lastSlash);
+  // Every match is removed, so `g` makes no difference.
+  const flags = tag.slice(lastSlash + 1).replace("g", "");
+  if (inner.length === 0) throw new Error("the pattern or the closing / is missing");
+  if (!/^[ims]*$/.test(flags)) throw new Error("only the flags g, i, m and s are supported");
+  const regex = new RegExp(inner, `${flags}g`);
+  if (!isRegexSafe(regex)) throw new Error("the pattern takes too long to match");
+  return regex;
 }
 
 function compileDisplayStripPatterns(pluginList: PluginDescriptor[]): void {
-  const patterns: string[] = [];
-
+  displayStripPatterns = [];
   for (const p of pluginList) {
     if (!Array.isArray(p.displayStripTags)) continue;
     for (const tag of p.displayStripTags) {
       if (typeof tag !== "string" || tag.length === 0) continue;
-
-      if (tag.startsWith("/")) {
-        // Regex pattern: extract inner pattern from /pattern/flags
-        const lastSlash = tag.lastIndexOf("/");
-        if (lastSlash <= 0) continue;
-        const inner = tag.slice(1, lastSlash);
-        if (inner.length === 0) continue;
-        try {
-          new RegExp(inner);
-          if (!isRegexSafe(inner)) continue;
-          patterns.push(inner);
-        } catch {
-          // Invalid regex — skip
-        }
-      } else {
-        // Plain tag name: auto-wrap
-        patterns.push(`<${escapeRegex(tag)}>[\\s\\S]*?</${escapeRegex(tag)}>`);
+      try {
+        displayStripPatterns.push(compileDisplayStripTag(tag));
+      } catch (err: unknown) {
+        console.warn(`Skipping displayStripTags entry of ${p.name}: ${tag}`, errorMessage(err));
       }
     }
   }
-
-  if (patterns.length > 0) {
-    displayStripRegex = new RegExp(patterns.join("|"), "gi");
-  }
 }
 
 function applyDisplayStrip(text: string): string {
-  if (!displayStripRegex) return text;
-  return text.replace(displayStripRegex, "");
+  return displayStripPatterns.reduce((result, regex) => result.replace(regex, ""), text);
 }
 
 function injectPluginStyles(pluginList: PluginDescriptor[]): void {
diff --git a/writer/lib/chapter-paragraphs.ts b/writer/lib/chapter-paragraphs.ts
index ebac9de..8399a8c 100644
--- a/writer/lib/chapter-paragraphs.ts
+++ b/writer/lib/chapter-paragraphs.ts
@@ -55,7 +55,7 @@ export interface ChapterParagraph {
  * SAME length (and SAME UTF-16 code-unit count) as `rawContent`.
  *
  * `stripRegex` MUST be a global RegExp (the engine's `getStripTagPatterns()`
- * returns a `/.../gi` pattern). When `null`, the raw content is returned
+ * returns a `/.../g` pattern). When `null`, the raw content is returned
  * unchanged (it is already its own mask).
  */
 export function buildMaskedView(rawContent: string, stripRegex: RegExp | null): string {
diff --git a/writer/lib/plugin-strip-tags.ts b/writer/lib/plugin-strip-tags.ts
index ec6bb47..e2a9bd8 100644
--- a/writer/lib/plugin-strip-tags.ts
+++ b/writer/lib/plugin-strip-tags.ts
@@ -48,41 +48,29 @@ function escapeRegex(str: string): string {
  * Compile a single tag entry (plain name or `/regex/flags`) into a regex
  * source fragment, or `null` when the entry is invalid. Shared by both
  * {@link getStripTagPatterns} and {@link getCombinedStripTagPatterns}.
+ * The fragment carries its own flags, so entries can be joined with `|`.
  */
 function compileStripTagEntry(tag: unknown, pluginName: string): string | null {
   if (typeof tag !== "string" || tag.length === 0) return null;
-
-  if (tag.startsWith("/")) {
-    const lastSlash = tag.lastIndexOf("/");
-    if (lastSlash <= 0) {
-      log.warn("Plugin has invalid regex stripTag — skipping", {
-        plugin: pluginName,
-        tag,
-      });
-      return null;
-    }
-    const inner = tag.slice(1, lastSlash);
-    if (inner.length === 0) {
-      log.warn("Plugin has empty regex stripTag — skipping", {
-        plugin: pluginName,
-        tag,
-      });
-      return null;
-    }
-    try {
-      new RegExp(inner);
-      return inner;
-    } catch (err: unknown) {
-      log.warn("Plugin has invalid regex in stripTag — skipping", {
-        plugin: pluginName,
-        tag,
-        error: errorMessage(err),
-      });
-      return null;
-    }
+  if (!tag.startsWith("/")) return `(?i:<${escapeRegex(tag)}>[\\s\\S]*?</${escapeRegex(tag)}>)`;
+
+  const lastSlash = tag.lastIndexOf("/");
+  const inner = tag.slice(1, lastSlash);
+  // Every match is removed, so `g` makes no difference.
+  const flags = tag.slice(lastSlash + 1).replace("g", "");
+  try {
+    if (inner.length === 0) throw new Error("the pattern or the closing / is missing");
+    if (!/^[ims]*$/.test(flags)) throw new Error("only the flags g, i, m and s are supported");
+    new RegExp(inner, flags);
+    return `(?${flags}:${inner})`;
+  } catch (err: unknown) {
+    log.warn("Plugin has invalid regex stripTag — skipping", {
+      plugin: pluginName,
+      tag,
+      error: errorMessage(err),
+    });
+    return null;
   }
-
-  return `<${escapeRegex(tag)}>[\\s\\S]*?</${escapeRegex(tag)}>`;
 }
 
 /**
@@ -134,7 +122,7 @@ export function getStripTagPatterns(plugins: ReadonlyMap<string, StripTagsEntry>
 
   if (patterns.length === 0) return null;
 
-  return new RegExp(patterns.join("|"), "gi");
+  return new RegExp(patterns.join("|"), "g");
 }
 
 /**
@@ -171,5 +159,5 @@ export function getCombinedStripTagPatterns(
 
   if (patterns.length === 0) return null;
 
-  return new RegExp(patterns.join("|"), "gi");
+  return new RegExp(patterns.join("|"), "g");
 }
````

### Patch: documentation

````diff
diff --git a/.agents/skills/heartreverie-create-plugin/references/hook-api.md b/.agents/skills/heartreverie-create-plugin/references/hook-api.md
index 644e20c..8d3013d 100644
--- a/.agents/skills/heartreverie-create-plugin/references/hook-api.md
+++ b/.agents/skills/heartreverie-create-plugin/references/hook-api.md
@@ -314,7 +314,8 @@ export function register(hooks, context) {
 - `register` MAY be `async`. The loader awaits all plugins via `Promise.allSettled` before flipping `pluginsReady` to true.
 - `hooks.register(stage, handler, priority?)` — `originPluginName` is auto-curried by the per-plugin proxy; do NOT pass it manually.
 - Most stages are synchronous; `action-button:click` is the lone async stage.
-- Shared utilities live under `/plugins/_shared/`. Import via relative paths: `import { escapeHtml } from '../_shared/utils.js';`. The server only serves files under `_shared/` plus each plugin's declared `frontendModule` and `frontendStyles`.
+- Shared utilities live under `/plugins/_shared/`. Import via relative paths: `import { escapeHtml } from '../_shared/utils.js';`. The server only serves files under `_shared/` plus each plugin's declared `frontendModule`, `frontendStyles` and `frontendImports`.
+- Declare every sibling module that `frontend.js` imports, directly or through another module, in `frontendImports`, for example `"frontendImports": ["./helper.js"]` for `import { foo } from './helper.js';`. Otherwise the browser gets a `404` for it and the plugin does not load. See [Frontend Imports](manifest-schema.md#frontend-imports-allowlist).
 
 ### `chat:send:before` Pipeline Contract
 
@@ -543,7 +544,7 @@ For the WebSocket envelope (`plugin-action:run` / `:delta` / `:done` / `:error`
 ## Security Notes
 
 - **Module path containment**: `backendModule` and `frontendModule` paths must resolve within the plugin directory. Paths with `../` traversal are rejected.
-- **Frontend module serving**: Only files declared as `frontendModule` in the manifest are served via `/plugins/:name/:file`. No other files in the plugin directory are accessible from the browser.
+- **Frontend file serving**: Only the files that the manifest declares in `frontendModule`, `frontendImports` and `frontendStyles` are served below `/plugins/<name>/`. No other files in the plugin directory are accessible from the browser.
 - **Backend imports**: Backend modules are loaded via dynamic `import()` with `file://` URLs on Bun. The resolved path is validated before import.
 
 ## Code Style
diff --git a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
index 9459401..6f27fc8 100644
--- a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
+++ b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
@@ -90,7 +90,7 @@ Both `promptStripTags` and `displayStripTags` accept the same two formats:
 
 ### Plain Text (Simple Tags)
 
-Provide the tag name as a string. The system auto-wraps it as `<tagname>[\s\S]*?</tagname>`:
+Provide the tag name as a string. The system auto-wraps it as `<tagname>[\s\S]*?</tagname>` and ignores case:
 
 ```json
 {
@@ -103,7 +103,7 @@ Use for tags without attributes (e.g., `<options>...</options>`).
 
 ### Regex (Tags with Attributes)
 
-Start the pattern with `/` and end with `/flags`. The system parses it as a `RegExp`:
+Start the pattern with `/` and end with `/flags`:
 
 ```json
 {
@@ -114,10 +114,13 @@ Start the pattern with `/` and end with `/flags`. The system parses it as a `Reg
 
 Use when tags may have attributes (e.g., `<T-task type="think">`).
 
+The supported flags are `i`, `m`, `s` and `g`. Each flag applies only to the pattern that declares it, in the prompt and in the reader. A pattern without `i` is case-sensitive, so the example above keeps `<t-task …>`; write `/gi` to remove both. `g` is optional, because every match is removed either way.
+
+Use a named group for a back-reference, for example `/<(?<tag>a|b)>[\\s\\S]*?<\\/\\k<tag>>/g`. Numbered ones such as `\\1` point to the wrong group, because the backend joins all patterns into one.
+
 **Safety notes:**
-- Empty patterns (`//g`) are skipped with a warning
-- Invalid regex syntax is caught and skipped
-- Frontend `displayStripTags` undergo ReDoS safety checks; dangerous patterns are skipped
+- Empty patterns (`//g`), invalid regex syntax, repeated flags and any other flag (such as `u` or `y`) are skipped with a warning
+- Frontend `displayStripTags` undergo ReDoS safety checks; dangerous patterns are skipped with a warning
 
 ### When to Use Each
 
diff --git a/docs/plugin-dev/hooks.md b/docs/plugin-dev/hooks.md
index 8a42ae7..34c5b26 100644
--- a/docs/plugin-dev/hooks.md
+++ b/docs/plugin-dev/hooks.md
@@ -209,7 +209,7 @@ export function register({ hooks, logger }) {
 
 | 欄位 | 型別 | 必填 | 說明 |
 |------|------|:----:|------|
-| `stage` | `string` | ✅ | 目標階段。枚舉：`prompt-assembly`、`post-response`、`response-stream`、`pre-llm-fetch` |
+| `stage` | `string` | ✅ | 目標階段。能平行執行的有：`prompt-assembly`、`post-response`、`response-stream`、`pre-llm-fetch` |
 | `parallel` | `boolean` | ❌ | 是否啟用並行分派。預設 `false`（但見下方 Track B） |
 | `readOnly` | `boolean` | ❌ | 宣告 handler 不寫入 context（並行安全契約） |
 | `concurrency` | `integer` | ❌ | 並行上限。取同 stage 內所有宣告值的 `Math.min`；未設則無上限。register-time 偵測到異質宣告會 `log.warn`（見下方） |
@@ -227,7 +227,7 @@ export function register({ hooks, logger }) {
 ```
 
 > [!NOTE]
-> `hooks[]` 的 `stage` 列舉接受 **`PARALLEL_ALLOWED`** 白名單中的四個值：`prompt-assembly`、`post-response`、`response-stream`、`pre-llm-fetch`。`pre-write` 與 `strip-tags` 一律為序列，不可出現在 `hooks[]` 宣告中。所有前端 stage 名稱在 schema 中被排除。
+> `hooks[]` 的 `stage` 可以是 `strip-tags` 以外的任何階段名稱，每個階段只能宣告一次；違反時會記錄錯誤，整個 plugin 不會載入。只有 **`PARALLEL_ALLOWED`** 白名單中的四個階段能平行執行：`prompt-assembly`、`post-response`、`response-stream`、`pre-llm-fetch`。其他階段（例如 `pre-write` 與所有前端階段）寫上 `parallel: true` 時，系統會記錄警告並改為 `false`。
 
 #### Stage 白名單與特殊條件
 
diff --git a/docs/plugin-dev/strip-tags.md b/docs/plugin-dev/strip-tags.md
index 3e5c692..b7880c5 100644
--- a/docs/plugin-dev/strip-tags.md
+++ b/docs/plugin-dev/strip-tags.md
@@ -18,7 +18,7 @@ LLM 回應中包含 plugin 定義的 XML 標籤，這些標籤會隨回應一同
 }
 ```
 
-系統會自動將每個名稱包裝為正規表達式 `<tagname>[\\s\\S]*?</tagname>`，進行非貪婪比對。
+系統會自動將每個名稱包裝為正規表達式 `<tagname>[\\s\\S]*?</tagname>`，進行非貪婪比對，且不分大小寫。
 
 ## 正規表達式模式
 
@@ -31,10 +31,20 @@ LLM 回應中包含 plugin 定義的 XML 標籤，這些標籤會隨回應一同
 }
 ```
 
-系統會擷取 `/` 與結尾 `/flags` 之間的 pattern 字串，並建立 `RegExp` 物件。所有 plugin 的 pattern 最終以 `|` 合併為單一正規表達式，以 `g` flag 執行全域替換。
+結尾的 `/` 後面可以加上旗標。前端與後端支援相同的旗標，每個旗標只影響宣告它的 pattern：
+
+| 旗標 | 作用 |
+|------|------|
+| `i` | 比對時不分大小寫。沒有 `i` 就會區分大小寫 |
+| `m` | `^` 與 `$` 比對每一行的開頭與結尾 |
+| `s` | `.` 也能比對換行字元 |
+| `g` | 可省略。無論有沒有寫，符合的內容都會全部移除 |
+
+因此上例只會移除 `<task …>`，不會移除 `<Task …>`。兩者都要移除時，請把結尾寫成 `/gi`。
+
+pattern 需要反向參照時，請使用具名群組，例如 `/<(?<tag>a|b)>[\\s\\S]*?<\\/\\k<tag>>/g`。後端會把所有 pattern 合併成單一正規表達式，因此 `\\1` 這類以編號表示的反向參照會指向錯誤的群組。
 
 正規表達式模式具有以下防護：
 
-- 空 pattern（例如 `//g`）會被記錄警告並跳過
-- 無效的正規表達式語法會被 try-catch 捕捉並跳過，不影響其餘 pattern
-- 前端的 `displayStripTags` 會額外執行 ReDoS 安全檢測，自動跳過可能造成效能問題的 pattern
+- 空 pattern（例如 `//g`）、無效的正規表達式語法、重複的旗標與上表以外的旗標，都會被記錄警告並跳過，不影響其餘 pattern
+- 前端的 `displayStripTags` 會額外執行 ReDoS 安全檢測，記錄警告並跳過可能造成效能問題的 pattern
````


## Human review

A person reviews wording and tone of these texts; no test checks them:

- `docs/plugin-dev/strip-tags.md` and `docs/plugin-dev/hooks.md` in Traditional Chinese as used in Taiwan (full-width punctuation, a space between Chinese and alphanumeric characters).
- `.agents/skills/heartreverie-create-plugin/references/manifest-schema.md` and `references/hook-api.md`.

## Risks / Trade-offs

- [A plugin outside this repository relies on the ignored letter case] → the changelog names the change and the fix (`/gi`). Tag names in LLM answers usually keep the letter case of the prompt.
- [Expressions applied one after another can differ from one combined expression when matches overlap] → an entry then removes its match from the text that the earlier ones left. Overlapping tags of two plugins were never defined.
