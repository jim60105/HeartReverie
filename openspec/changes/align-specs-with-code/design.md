# Design

## Context

- `createStagingHooks()` in `writer/lib/plugin-loader-staging.ts` builds each handler from `opts.priority ?? 100`, the union of both `dependsOn` lists, and `parallel`, `readOnly` and `concurrency` of the manifest entry. Its comment claimed that the options win.
- `HookDispatcher.register()` accepts the same type `RegisterOptions` and does use `parallel` and `readOnly`. Only the core calls it directly.
- `usePlugins()` imports `/plugins/<name>/frontend.js`. `GET /api/plugins` tells the reader only `hasFrontendModule`.
- `verifyPassphrase()` answers 503 without `PASSPHRASE`. `writer/app.ts` lets `/api/themes`, `/api/themes/*` and `/api/ws` through.
- `chapter:change` has more dispatch sites in `useChapterNav.ts` than the specs named: also `refreshAfterEdit()`, polling and `chapters:updated`.
- `MAX_CHAPTERS` in `writer/lib/story-prompt-builder.ts` is 200.
- `getPromptVariables()` skips a disabled plugin.

## Goals / Non-Goals

**Goals:** the named texts match the code.

**Non-Goals:**

- Any change of behaviour, also no warning for ignored options.
- A complete check of all specs.
- The requirement "Error response sanitization" of `writer-backend`. It forbids forwarding the error text of the provider, while a newer requirement of the same spec and the code forward a shortened form of it. Which of the two is right is a decision about behaviour.
- Suspected defects of the reader. The specs keep what they promise. `story:switch` does not fire for a story without chapters, also not when its first chapter arrives. After such a story, the return to the previous one fires neither `story:switch` nor `chapter:change`. `chapter:change` does not fire when a `chapters:updated` message reports fewer chapters and the index moves back. `pendingKey` holds one button, so a second click releases the first one early.
- Removing `parallel` and `readOnly` from `RegisterOptions`. The dispatcher and its tests use the type.

## Decisions

**Keep `frontend.js` as a fixed name.** Honouring the path would need a new field in the API, a change of the reader and of its tests. Every plugin in both repositories uses the name, and `plugin-core` states it already. The manifest field still tells the server which file it may serve.

**Hold the rule for `register()` with a test.** It passes before and after this change. It fails when an option starts to override the manifest, which would also have to change the spec.

**Keep the names of scenarios.** `openspec` refuses a modified requirement that lacks a scenario of the main spec. Some names therefore fit their new content only loosely, such as "Page load without passphrase required".

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- `docs/plugin-dev/hooks.md`, section 「`register()` options-object 多載」.
- `docs/plugin-dev/manifest.md`, the row `frontendModule`.
- `docs/self-host/helm.md`, the last entry of 「參考」, where only a file name was removed.

### Patch: tests

````diff
diff --git a/tests/writer/lib/plugin-loader-staging_test.ts b/tests/writer/lib/plugin-loader-staging_test.ts
new file mode 100644
index 0000000..0171bd0
--- /dev/null
+++ b/tests/writer/lib/plugin-loader-staging_test.ts
@@ -0,0 +1,36 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import { assertEquals } from "@std/assert";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { createStagingHooks } from "../../../writer/lib/plugin-loader-staging.ts";
+import { test } from "../../_support/harness.ts";
+
+test("a plugin sets the priority in register(), and parallel dispatch in its manifest", () => {
+  const { hooks, staged } = createStagingHooks({
+    pluginName: "p",
+    manifestHookMap: new Map([
+      ["post-response", { priority: 1, parallel: true, readOnly: true, dependsOn: ["b"] }],
+    ]),
+    hookDispatcher: new HookDispatcher(),
+    eventSubscriberUnsubs: new Set(),
+  });
+  const handler = async () => {};
+
+  hooks.register("post-response", handler, {
+    priority: 50,
+    parallel: false,
+    readOnly: false,
+    dependsOn: ["c"],
+  });
+  hooks.register("prompt-assembly", handler, { parallel: true, readOnly: true });
+
+  const [declared, undeclared] = staged;
+  assertEquals(
+    [declared!.priority, declared!.parallel, declared!.readOnly, declared!.dependsOn],
+    [50, true, true, ["b", "c"]],
+  );
+  assertEquals(
+    [undeclared!.priority, undeclared!.parallel, undeclared!.readOnly, undeclared!.dependsOn],
+    [100, false, false, undefined],
+  );
+});
````

### Patch: code

````diff
diff --git a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
index 6f27fc8..8482d01 100644
--- a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
+++ b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
@@ -41,7 +41,7 @@
 |-------|------|-------------|
 | `promptFragments` | `array` | Markdown files to inject as Vento template variables |
 | `backendModule` | `string` | Path to backend module (relative to plugin dir), e.g., `"./handler.js"` or `"./handler.ts"` |
-| `frontendModule` | `string` | Path to frontend ES module, relative to plugin dir. The backend resolves the declared path inside the plugin directory and serves it at `/plugins/<name>/<path>`. **However, the reader currently auto-imports `/plugins/<name>/frontend.js`** — so for the frontend module to actually load you must use `"./frontend.js"`. The declared path field is honored by the static server but not yet by the auto-loader. |
+| `frontendModule` | `string` | Path to the frontend ES module, relative to the plugin dir. Always `"./frontend.js"`: the server serves the declared path, but the reader imports `/plugins/<name>/frontend.js` whatever the path says. |
 | `frontendStyles` | `array<string>` | Relative paths to CSS files injected into the frontend `<head>` as `<link rel="stylesheet">` elements. Each entry must end with `.css`, must not be absolute, and must not contain `..` segments. |
 | `frontendImports` | `array<string>` | Relative paths to sibling `.js` modules that `frontendModule` statically imports. Required for the static-server allowlist: the wildcard `.js` route only serves files declared in `frontendModule` ∪ `frontendImports`. See [Frontend Imports (allowlist)](#frontend-imports-allowlist). |
 | `tags` | `array<string>` | XML tag names managed by this plugin (used for metadata/API response) |
diff --git a/docs/plugin-dev/hooks.md b/docs/plugin-dev/hooks.md
index 34c5b26..af839d3 100644
--- a/docs/plugin-dev/hooks.md
+++ b/docs/plugin-dev/hooks.md
@@ -282,20 +282,18 @@ Manifest validator 在 `parallel:true && priority < 100` 時會 `log.warn` 提
 
 #### `register()` options-object 多載
 
-除了既有的 `register(stage, handler, priority?)` 簽章外，第三參數現在也接受 options object，用於 per-handler 覆蓋 manifest 預設：
+`register()` 的第三個參數可以是數字，也可以是 options object：
 
 ```ts
 hooks.register("post-response", handler, {
   priority: 50,
-  parallel: true,
-  readOnly: true,
   dependsOn: ["state"],
 });
 ```
 
-- 傳入 `number` 等同 `{ priority: number }`（零行為差異，舊呼叫不受影響）
-- options 仍受 allowlist + `readOnly` 契約校驗；違反者 coerce 並 log warn
+- 傳入 `number` 等同 `{ priority: number }`，省略時 `priority` 為 `100`
-- `dependsOn` 與 manifest 宣告取 **union**（不取代）
+- `dependsOn` 與 manifest 宣告取 **union**（不取代），只影響並行 bucket 內的順序
+- `parallel`、`readOnly` 與 `concurrency` 只看 manifest 的 `hooks[]`，寫在這裡會被忽略
 
 #### 前端排除
 
diff --git a/docs/plugin-dev/manifest.md b/docs/plugin-dev/manifest.md
index 6766edb..4766601 100644
--- a/docs/plugin-dev/manifest.md
+++ b/docs/plugin-dev/manifest.md
@@ -15,7 +15,7 @@
 | `type` | `string` | ❌ | Plugin 類型，見下方說明 |
 | `promptFragments` | `array` | ❌ | 提示詞片段宣告，見「提示詞片段」章節 |
 | `backendModule` | `string` | ❌ | 後端模組路徑（相對於 plugin 目錄） |
-| `frontendModule` | `string` | ❌ | 前端模組路徑（相對於 plugin 目錄） |
+| `frontendModule` | `string` | ❌ | 前端模組路徑（相對於 plugin 目錄）。檔名固定為 `./frontend.js`，閱讀器只會載入這個檔案 |
 | `tags` | `array` | ❌ | 此 plugin 管理的 XML 標籤名稱列表 |
 | `promptStripTags` | `array` | ❌ | 組建提示詞時從 previousContext 中移除的標籤或正規表達式 |
 | `displayStripTags` | `array` | ❌ | 前端顯示時移除的標籤或正規表達式 |
diff --git a/docs/self-host/helm.md b/docs/self-host/helm.md
index 0f6a1f1..d2bbdbe 100644
--- a/docs/self-host/helm.md
+++ b/docs/self-host/helm.md
@@ -171,4 +171,4 @@ serviceAccount:
 
 - 完整 values 表：[`helm/heart-reverie/README.md`](https://github.com/jim60105/HeartReverie/blob/master/helm/heart-reverie/README.md)
 - 環境變數總表：專案根目錄的 `AGENTS.md` 「Environment Variables」章節
-- 應用本身的設定載入邏輯：`writer/lib/config.ts`、`writer/server.ts`、`scripts/serve.sh`
+- 應用本身的設定載入邏輯：`writer/lib/config.ts`、`writer/server.ts`
diff --git a/writer/lib/plugin-loader-staging.ts b/writer/lib/plugin-loader-staging.ts
index f60fb46..87bbbb2 100644
--- a/writer/lib/plugin-loader-staging.ts
+++ b/writer/lib/plugin-loader-staging.ts
@@ -114,9 +114,8 @@ export function createStagingHooks(args: CreateStagingHooksArgs): StagingHooksRe
           ? { priority: priorityOrOptions }
           : (priorityOrOptions ?? {});
 
-      // Merge manifest-derived parallel dispatch options (runtime opts
-      // union with manifest: dependsOn arrays are concatenated, explicit
-      // runtime fields take precedence for scalar values).
+      // `priority` comes from the call, `parallel`, `readOnly` and
+      // `concurrency` from the manifest only, `dependsOn` from both.
       const manifestDecl = manifestHookMap.get(stage);
       const manifestDeps = (manifestDecl?.dependsOn as readonly string[] | undefined) ?? [];
       const runtimeDeps = opts.dependsOn ?? [];
diff --git a/writer/types/plugin.ts b/writer/types/plugin.ts
index 2c52807..f3ab0bc 100644
--- a/writer/types/plugin.ts
+++ b/writer/types/plugin.ts
@@ -88,24 +88,18 @@ export interface PluginManifest {
    */
   readonly settingsSchema?: Record<string, unknown>;
   /**
-   * Optional declarative hook subscriptions used by the engine to cross-check
-   * which stages the plugin actually registers at load time. Each entry names
-   * a stage (backend or frontend) plus optional metadata (`reads`, `writes`,
-   * `priority`, `note`) consumed by the hook-inspector developer tool.
+   * Optional declarative hook subscriptions, at most one entry per stage.
+   * The dispatcher takes `parallel`, `readOnly`, `concurrency` and `dependsOn`
+   * from here; the hook-inspector developer tool shows the other metadata.
    *
-   * Constraints (enforced by `PluginManager.#validateManifest`):
-   * - `stage === "strip-tags"` is REJECTED. Use `promptStripTags` /
-   *   `displayStripTags` instead.
-   * - Duplicate `stage` values within the same array are REJECTED. The
-   *   engine guarantees at most one handler per `(plugin, stage)` pair.
-   * - Unknown stages (not in `KNOWN_BACKEND_STAGES ∪ KNOWN_FRONTEND_STAGES`)
-   *   log a warn but do NOT block load; they are excluded from the strict
-   *   declare-vs-register cross-check.
+   * `validateHookDeclarations` refuses the whole plugin when an entry has a
+   * wrong type, repeats a stage or names `strip-tags` (use `promptStripTags` /
+   * `displayStripTags` instead). It does not check whether a stage exists.
    *
-   * When the field is absent, the plugin is treated as "undeclared" and the
-   * strict cross-check is skipped (legacy behaviour). An empty array (`[]`)
-   * is treated as "explicitly declares no hooks" and the cross-check still
-   * runs (any register call from such a plugin is a load error).
+   * The declared stages in `PARALLEL_ALLOWED` must match the stages of that
+   * set that `register()` subscribes to, otherwise the backend module fails
+   * to load. Without this field the check is skipped; an empty array declares
+   * that the plugin registers none of these stages.
    */
   readonly hooks?: readonly PluginHookDeclaration[];
 }
@@ -114,17 +108,21 @@ export interface PluginManifest {
  * Declarative hook subscription entry in `PluginManifest.hooks`.
  *
  * @property stage     Hook stage name. Backend and frontend stages share the
- *                     same namespace; the engine validates each entry against
- *                     `KNOWN_BACKEND_STAGES ∪ KNOWN_FRONTEND_STAGES`.
- * @property priority  Optional render order (lower runs first). Engine
- *                     defaults to 100 when the plugin's `register()` call
- *                     omits the priority.
+ *                     same namespace.
+ * @property priority  Informational. The order comes from the priority that
+ *                     the plugin passes to `register()`, 100 by default.
  * @property reads     Optional list of context fields the handler reads.
  *                     Used by the hook-inspector C2 stale-read heuristic.
  * @property writes    Optional list of context fields the handler writes.
  *                     Used by the hook-inspector C1 multi-write heuristic.
  * @property note      Optional free-form note (≤ 200 chars) surfaced in the
  *                     inspector UI.
+ * @property parallel  Run in the parallel bucket; needs `readOnly: true`.
+ * @property readOnly  The handler does not write to the context. Alone, it
+ *                     also turns on `parallel` where the stage allows it.
+ * @property concurrency Upper limit for the parallel bucket of the stage.
+ * @property dependsOn Plugins whose handlers run first within the parallel
+ *                     bucket of the stage.
  */
 export interface PluginHookDeclaration {
   readonly stage: string;
@@ -250,7 +248,11 @@ export interface DynamicVariableContext {
   readonly getSettings?: () => Promise<Record<string, unknown>>;
 }
 
-/** Options for the register() overload accepting an options object. */
+/**
+ * Options of `HookDispatcher.register()`. For a plugin that calls
+ * `hooks.register()`, only `priority` and `dependsOn` count: `parallel` and
+ * `readOnly` come from `hooks[]` in its manifest.
+ */
 export interface RegisterOptions {
   readonly priority?: number;
   readonly parallel?: boolean;
````
