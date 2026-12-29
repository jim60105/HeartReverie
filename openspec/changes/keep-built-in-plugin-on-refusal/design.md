# Design

## Context

- `PluginLoader.scanDir()` reads the built-in directory first and the one in `PLUGIN_DIR` second, and writes both into one map. An external plugin overwrites the entry of the built-in one. A manifest that is refused inside `scanDir()` never reaches the map, so the built-in entry stays.
- Two checks run later: `validatePluginFragments()` before any module is loaded, and `loadBackendModule()`. Both deleted the entry.
- `loadBackendModule()` collects the hook handlers and registers them only after the whole module has loaded. It removes the event subscriptions of a failed module. The routes of a module are mounted later, in `initPluginRoutes()`, and the settings, styles, fragments and tags are read from the entry when they are needed.

## Goals / Non-Goals

**Goals:** a refused external plugin has the same effect as one that is not installed.

**Non-Goals:**

- A failure of `registerRoutes()`. It happens in `writer/app.ts` after all plugins have loaded and stops the start of the server; this change does not alter it.
- Undoing what the refused module did outside the plugin interface, such as a timer or a changed global. The server cannot know about it. The documentation tells authors to do such work at the end of `register()`.
- Two plugins of the same name in one directory. The name has to match the directory, so this cannot happen.

## Decisions

**Remember the replaced entry in the loader.** `scanDir()` stores it in `#replaced` right before it overwrites it, that is after the external manifest has passed its checks. `refuse(name)` removes the current entry and its provider of dynamic variables, puts the replaced one back and returns it. The alternative, checking the fragments and loading the module while the directory is read, would load modules before all manifests are known.

**The manager decides what happens next.** `loadBackendModule()` returns whether the module was loaded and no longer deletes the entry. `#refusePlugin()` calls `refuse()`, checks the fragments of the built-in plugin, because the check before only saw those of the external one, and logs the warning. `init()` then loads the module of the restored entry in the same loop, so it is loaded once, and only when it is needed.

**Load a restored plugin at the position of its name.** The map keeps the position of a key, so the order of the handlers with equal priority does not change.

**Rename the function of the fragment check.** `findPluginsWithUnsafeFragments()` returns the names and changes nothing. Its error log is unchanged apart from the words "refusing plugin".

The spec `plugin-core` had a scenario that demanded the old behaviour. A changed requirement cannot drop a scenario, so the delta removes "Registry of loaded plugins" and adds "Registry and precedence of plugins".

## Risks / Trade-offs

- [The user does not notice that the external plugin is missing] → The log has the error of the external plugin and the warning about the built-in one. The list in the reader shows the version and the description of the built-in plugin.
- The settings file of the plugin belongs to the name, so the built-in plugin reads what the external one saved. This is the same as after removing the external plugin.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In `docs/plugin-dev/discovery-and-loading.md`: the two new paragraphs.
- In `docs/plugin-dev/authoring-guide.md`, `external-plugins.md` and `prompt-fragments.md`: the added sentences.

### Patch: tests

````diff
diff --git a/tests/writer/lib/plugin-manager_refusal_test.ts b/tests/writer/lib/plugin-manager_refusal_test.ts
new file mode 100644
index 0000000..b427edc
--- /dev/null
+++ b/tests/writer/lib/plugin-manager_refusal_test.ts
@@ -0,0 +1,134 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// SPDX-License-Identifier: AGPL-3.0-or-later
+//
+// BREAKING: SSTI enforcement on plugin promptFragments. A plugin whose
+// fragment contains a forbidden Vento construct ({{> ... }}, {{ set }},
+// {{ include }}, {{ import }}) is removed entirely at PluginManager.init()
+// — no hooks, no settings, no parameters, no listing.
+
+import fs from "node:fs/promises";
+import { join } from "node:path";
+import { assertEquals } from "@std/assert";
+import { stub } from "@std/testing/mock";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+
+const NAME = "same";
+
+/** Files of a plugin directory; `plugin.json` holds the manifest without its fixed fields. */
+type PluginFiles = Record<string, string> & { "plugin.json": string };
+
+async function load(builtin: PluginFiles, external: PluginFiles) {
+  const root = await makeTempDir({ prefix: "pm-refusal-" });
+  for (const [source, files] of Object.entries({ builtin, external })) {
+    const dir = join(root, source, NAME);
+    await fs.mkdir(dir, { recursive: true });
+    for (const [file, content] of Object.entries(files)) {
+      const text =
+        file === "plugin.json"
+          ? JSON.stringify({ name: NAME, displayName: source, ...JSON.parse(content) })
+          : content;
+      await fs.writeFile(join(dir, file), text);
+    }
+  }
+  const hooks = new HookDispatcher();
+  const pm = new PluginManager(
+    join(root, "builtin"),
+    join(root, "external"),
+    hooks,
+    join(root, "playground"),
+  );
+  await pm.init();
+  return { pm, hooks };
+}
+
+/** Backend module whose handler appends `label` to `ctx.seen`. */
+const moduleWithHook = (label: string, after = "") =>
+  `export function register({ hooks }) {
+    hooks.register("post-response", (ctx) => { globalThis.refusalSeen.push("${label}"); });
+    ${after}
+  }
+  export const getDynamicVariables = () => ({ from: "${label}" });
+  export const registerRoutes = () => {};`;
+
+const withModule = JSON.stringify({ backendModule: "handler.js" });
+const withFragment = JSON.stringify({ promptFragments: [{ file: "a.md", variable: "a" }] });
+
+test("a built-in plugin stays loaded when the external one is refused", async (t) => {
+  const seen: string[] = [];
+  (globalThis as Record<string, unknown>).refusalSeen = seen;
+  const warnStub = stub(console, "warn", () => {});
+  const errorStub = stub(console, "error", () => {});
+  const keptWarnings = () =>
+    warnStub.calls.filter((c) => String(c.args[0]).includes("the built-in plugin stays loaded"));
+
+  const cases: Record<string, PluginFiles> = {
+    "its register() throws": {
+      "plugin.json": withModule,
+      "handler.js": moduleWithHook("external", 'throw new Error("broken");'),
+    },
+    "its module cannot be imported": {
+      "plugin.json": withModule,
+      "handler.js": 'import "./missing.js";',
+    },
+    "its module lies outside its directory": {
+      "plugin.json": JSON.stringify({ backendModule: "../handler.js" }),
+    },
+    "its fragment is unsafe": { "plugin.json": withFragment, "a.md": '{{ include "b" }}' },
+    "its fragment is missing": { "plugin.json": withFragment },
+  };
+
+  try {
+    for (const [reason, external] of Object.entries(cases)) {
+      await t.step(reason, async () => {
+        seen.length = 0;
+        const before = keptWarnings().length;
+        const { pm, hooks } = await load(
+          { "plugin.json": withModule, "handler.js": moduleWithHook("built-in") },
+          external,
+        );
+        assertEquals(
+          pm.getPlugins().map((p) => p.displayName),
+          ["builtin"],
+        );
+        await hooks.dispatch("post-response", {});
+        assertEquals(seen, ["built-in"]);
+        assertEquals(
+          pm.getPluginRouteRegistrars().map((r) => r.name),
+          [NAME],
+        );
+        assertEquals(keptWarnings().length, before + 1);
+      });
+    }
+
+    await t.step("no plugin is left when both are refused", async () => {
+      const broken = { "plugin.json": withModule, "handler.js": 'throw new Error("broken");' };
+      const unsafe = { "plugin.json": withFragment, "a.md": '{{ include "b" }}' };
+      for (const [builtin, external] of [
+        [broken, broken],
+        [unsafe, broken],
+        [broken, unsafe],
+      ] as const) {
+        const { pm } = await load(builtin, external);
+        assertEquals(pm.getPlugins(), []);
+      }
+    });
+
+    await t.step("the module of a replaced built-in plugin does not run", async () => {
+      seen.length = 0;
+      const { pm, hooks } = await load(
+        { "plugin.json": withModule, "handler.js": moduleWithHook("built-in") },
+        { "plugin.json": withModule, "handler.js": moduleWithHook("external") },
+      );
+      assertEquals(pm.getPlugins()[0]!.displayName, "external");
+      await hooks.dispatch("post-response", {});
+      assertEquals(seen, ["external"]);
+    });
+  } finally {
+    warnStub.restore();
+    errorStub.restore();
+    delete (globalThis as Record<string, unknown>).refusalSeen;
+  }
+});
diff --git a/tests/writer/lib/plugin-manager_test.ts b/tests/writer/lib/plugin-manager_test.ts
index 443c6d5..a2886be 100644
--- a/tests/writer/lib/plugin-manager_test.ts
+++ b/tests/writer/lib/plugin-manager_test.ts
@@ -662,7 +662,7 @@ test("PluginManager", async (t) => {
         await pm.init();
 
         // BREAKING: a plugin whose fragment is unreadable during init is removed
-        // entirely (validatePluginFragments runs before backend loading).
+        // entirely (the fragments are checked before backend loading).
         const pv = await pm.getPromptVariables();
         assertEquals(pv.fragments.length, 0);
         assertEquals(pm.hasPlugin("miss-frag-plugin"), false);
````

### Patch: code

````diff
diff --git a/writer/lib/plugin-loader.ts b/writer/lib/plugin-loader.ts
index fa8d745..920075d 100644
--- a/writer/lib/plugin-loader.ts
+++ b/writer/lib/plugin-loader.ts
@@ -17,7 +17,7 @@
  * Plugin discovery + backend-module loader extracted from
  * {@link PluginManager}.
  *
- * Two operations live here:
+ * Three operations live here:
  *
  * 1. {@link PluginLoader.scanDir} — walk a directory, parse each
  *    `plugin.json`, validate manifests, audit settings schemas, and
@@ -30,10 +30,13 @@
  *    per-plugin buffer, validated against manifest declarations, and
  *    committed to the live {@link HookDispatcher} only when the plugin's
  *    full `register()` callback resolves successfully. On any failure
- *    (`register()` throws, declaration mismatch, invalid stage), the
- *    plugin is purged from `#plugins` and `#dynamicVarProviders`, and
- *    any handler-event subscriptions opened during the failed call are
- *    torn down so the dispatcher retains no dangling references.
+ *    (`register()` throws, declaration mismatch, invalid stage), any
+ *    handler-event subscriptions opened during the failed call are torn
+ *    down so the dispatcher retains no dangling references.
+ *
+ * 3. {@link PluginLoader.refuse} — remove a plugin from `#plugins` and
+ *    `#dynamicVarProviders`, and put back the built-in plugin that it
+ *    replaced.
  *
  * The bulk of each operation is delegated to focused helper modules:
  *
@@ -112,14 +115,16 @@ export function isValidPluginName(name: unknown): name is string {
  * Encapsulates plugin manifest discovery and backend-module loading.
  *
  * Holds mutable references to the manager-owned state maps; mutations are
- * always confined to `scanDir` / `loadBackendModule` (insertions and the
- * `loadBackendModule` failure-path deletions).
+ * always confined to `scanDir` / `loadBackendModule` (insertions) and
+ * `refuse` (deletions).
  */
 export class PluginLoader {
   readonly #plugins: Map<string, PluginEntry>;
   readonly #hookDispatcher: HookDispatcher;
   readonly #dynamicVarProviders: Map<string, DynamicVarProvider>;
   readonly #getSettings: GetSettingsFn;
+  /** Built-in plugins that an external plugin of the same name replaced while scanning. */
+  readonly #replaced: Map<string, PluginEntry> = new Map();
 
   constructor(
     plugins: Map<string, PluginEntry>,
@@ -186,6 +191,7 @@ export class PluginLoader {
           source,
           overriddenDir: existing.dir,
         });
+        this.#replaced.set(manifest.name, existing);
       }
 
       // Validate and normalize frontendStyles
@@ -219,13 +225,30 @@ export class PluginLoader {
     }
   }
 
+  /**
+   * Remove a plugin that a check after the scan refuses, and put the plugin that it replaced back
+   * in its place.
+   *
+   * @returns The plugin that is registered under `name` again, if there is one.
+   */
+  refuse(name: string): PluginEntry | undefined {
+    const replaced = this.#replaced.get(name);
+    this.#replaced.delete(name);
+    this.#dynamicVarProviders.delete(name);
+    if (replaced) this.#plugins.set(name, replaced);
+    else this.#plugins.delete(name);
+    return replaced;
+  }
+
   /**
    * Dynamically import a plugin's backend module and call its
-   * `register()` (or default export). Transactional: any failure leaves
-   * the manager state untouched apart from the failing plugin being
-   * removed entirely from `#plugins` and `#dynamicVarProviders`.
+   * `register()` (or default export). Transactional: a failure leaves no hook
+   * handler, event subscription or dynamic variable provider behind. The
+   * caller then has to {@link refuse} the plugin.
+   *
+   * @returns Whether the module was loaded.
    */
-  async loadBackendModule(name: string, entry: PluginEntry): Promise<void> {
+  async loadBackendModule(name: string, entry: PluginEntry): Promise<boolean> {
     const modulePath: string = resolve(entry.dir, entry.manifest.backendModule!);
 
     if (!isPathContained(entry.dir, modulePath)) {
@@ -233,8 +256,7 @@ export class PluginLoader {
         plugin: name,
         path: modulePath,
       });
-      this.#plugins.delete(name);
-      return;
+      return false;
     }
 
     // Hoisted so the failure path can tear down subscriptions even when the
@@ -301,6 +323,7 @@ export class PluginLoader {
         entry.registerRoutes = mod.registerRoutes as PluginEntry["registerRoutes"];
         log.debug("Plugin exports registerRoutes", { plugin: name });
       }
+      return true;
     } catch (err: unknown) {
       log.error("Failed to load backend module", {
         plugin: name,
@@ -316,11 +339,7 @@ export class PluginLoader {
           /* ignore teardown errors */
         }
       }
-      // Discard staged entries and unregister the plugin entirely. This
-      // ensures #plugins, the route registrar map, dynamic var providers,
-      // and the live HookDispatcher remain consistent.
-      this.#plugins.delete(name);
-      this.#dynamicVarProviders.delete(name);
+      return false;
     }
   }
 }
diff --git a/writer/lib/plugin-manager.ts b/writer/lib/plugin-manager.ts
index 65d5397..124a200 100644
--- a/writer/lib/plugin-manager.ts
+++ b/writer/lib/plugin-manager.ts
@@ -33,12 +33,12 @@ import {
 } from "./plugin-strip-tags.ts";
 import {
   enumerateFragmentRefs as promptVarsEnumerateFragmentRefs,
+  findPluginsWithUnsafeFragments,
   getDynamicVariablesWithWarnings as promptVarsGetDynamicWithWarnings,
   getParameters as promptVarsGetParameters,
   getPromptVariables as promptVarsGetPromptVariables,
   type ParameterInfo,
   type PromptVariables,
-  validatePluginFragments as promptVarsValidatePluginFragments,
 } from "./plugin-prompt-vars.ts";
 import { isValidPluginName, type PluginEntry, PluginLoader } from "./plugin-loader.ts";
 
@@ -111,15 +111,20 @@ export class PluginManager {
 
     // BREAKING: Validate every promptFragment file source against the SSTI
     // whitelist BEFORE registering any hooks or loading any backend module.
-    // A plugin with an unsafe fragment is removed from #plugins entirely so
-    // it leaves no observable side effects (no hooks, no settings, no
-    // fragment variables, no introspection entries).
-    await this.validatePluginFragments();
+    // A plugin with an unsafe fragment is refused, so it leaves no observable
+    // side effects (no hooks, no settings, no fragment variables, no
+    // introspection entries).
+    for (const name of await findPluginsWithUnsafeFragments(this.#plugins)) {
+      await this.#refusePlugin(name);
+    }
 
-    // Load backend modules for all registered plugins
-    for (const [name, entry] of this.#plugins) {
-      if (entry.manifest.backendModule) {
-        await this.#loader.loadBackendModule(name, entry);
+    // Load backend modules for all registered plugins. When the module of an
+    // external plugin fails, the built-in plugin that it replaced is loaded.
+    for (const name of [...this.#plugins.keys()]) {
+      let entry = this.#plugins.get(name);
+      while (entry?.manifest.backendModule) {
+        if (await this.#loader.loadBackendModule(name, entry)) break;
+        entry = await this.#refusePlugin(name);
       }
     }
 
@@ -133,16 +138,25 @@ export class PluginManager {
   }
 
   /**
-   * Validate every plugin's `promptFragments[].file` source against the SSTI
-   * whitelist (`validateTemplate()`). Plugins whose fragments contain
-   * forbidden tokens (e.g. `{{ set }}`, `{{ include }}`, `{{> jsExpr }}`)
-   * are removed from `#plugins` so they leave no observable side effects.
+   * Refuse a plugin after the directories have been read. The built-in plugin
+   * that it replaced takes its place again, unless its own fragments are unsafe.
    *
-   * MUST be invoked before hook registration / backend module loading.
-   * Idempotent — safe to call again after `#plugins` mutates.
+   * @returns The entry that is now registered under `name`, if any.
    */
-  async validatePluginFragments(): Promise<void> {
-    await promptVarsValidatePluginFragments(this.#plugins);
+  async #refusePlugin(name: string): Promise<PluginEntry | undefined> {
+    const refusedDir = this.#plugins.get(name)?.dir;
+    const builtin = this.#loader.refuse(name);
+    if (!builtin) return undefined;
+    if ((await findPluginsWithUnsafeFragments(new Map([[name, builtin]]))).length > 0) {
+      this.#loader.refuse(name);
+      return undefined;
+    }
+    log.warn("External plugin refused — the built-in plugin stays loaded", {
+      plugin: name,
+      refusedDir,
+      dir: builtin.dir,
+    });
+    return builtin;
   }
 
   /**
diff --git a/writer/lib/plugin-prompt-vars.ts b/writer/lib/plugin-prompt-vars.ts
index 811df5f..1c6441c 100644
--- a/writer/lib/plugin-prompt-vars.ts
+++ b/writer/lib/plugin-prompt-vars.ts
@@ -77,18 +77,19 @@ const CORE_TEMPLATE_VARS = new Set<string>([
 ]);
 
 /**
- * Validate every plugin's `promptFragments[].file` source against the SSTI
- * whitelist (`validateTemplate()`). Plugins whose fragments contain
- * forbidden tokens are removed from `plugins` so they leave no observable
- * side effects.
+ * Check every plugin's `promptFragments[].file` source against the SSTI
+ * whitelist (`validateTemplate()`), and log each plugin that has a forbidden
+ * token, an unreadable file or a path outside its directory.
  *
- * MUST be invoked before hook registration / backend module loading.
- * Idempotent — safe to call again after `plugins` mutates.
+ * MUST be invoked before hook registration / backend module loading. The
+ * caller refuses the plugins.
+ *
+ * @returns The names of the plugins with an unusable fragment.
  */
-export async function validatePluginFragments(
-  plugins: Map<string, PromptVarsEntry>,
-): Promise<void> {
-  const toRemove: string[] = [];
+export async function findPluginsWithUnsafeFragments(
+  plugins: ReadonlyMap<string, PromptVarsEntry>,
+): Promise<string[]> {
+  const unsafe: string[] = [];
   for (const [name, entry] of plugins) {
     const manifest = entry.manifest;
     if (!Array.isArray(manifest.promptFragments)) continue;
@@ -97,11 +98,11 @@ export async function validatePluginFragments(
       if (!frag.file) continue;
       const filePath = resolve(entry.dir, frag.file);
       if (!isPathContained(entry.dir, filePath)) {
-        log.error("Plugin fragment path escapes plugin directory — removing plugin", {
+        log.error("Plugin fragment path escapes plugin directory — refusing plugin", {
           plugin: name,
           file: frag.file,
         });
-        toRemove.push(name);
+        unsafe.push(name);
         break;
       }
 
@@ -109,31 +110,29 @@ export async function validatePluginFragments(
       try {
         source = await fs.readFile(filePath, "utf8");
       } catch (err: unknown) {
-        log.error("Plugin fragment file unreadable during SSTI validation — removing plugin", {
+        log.error("Plugin fragment file unreadable during SSTI validation — refusing plugin", {
           plugin: name,
           file: frag.file,
           error: errorMessage(err),
         });
-        toRemove.push(name);
+        unsafe.push(name);
         break;
       }
 
       const errors = validateTemplate(source);
       if (errors.length > 0) {
-        log.error("Plugin fragment failed SSTI validation — removing plugin", {
+        log.error("Plugin fragment failed SSTI validation — refusing plugin", {
           plugin: name,
           file: frag.file,
           expressions: errors,
         });
-        toRemove.push(name);
+        unsafe.push(name);
         break;
       }
     }
   }
 
-  for (const name of toRemove) {
-    plugins.delete(name);
-  }
+  return unsafe;
 }
 
 /**
````

### Patch: docs

````diff
diff --git a/docs/plugin-dev/authoring-guide.md b/docs/plugin-dev/authoring-guide.md
index 6334637..9a1c630 100644
--- a/docs/plugin-dev/authoring-guide.md
+++ b/docs/plugin-dev/authoring-guide.md
@@ -92,4 +92,4 @@ export function register(hooks) {
 
 ## 使用外部 plugin 目錄
 
-將 `PLUGIN_DIR` 環境變數設為外部目錄的絕對路徑，系統會在啟動時額外掃描該目錄。外部 plugin 與內建 plugin 同名時，外部版本會覆蓋內建版本。
+將 `PLUGIN_DIR` 環境變數設為外部目錄的絕對路徑，系統會在啟動時額外掃描該目錄。外部 plugin 與內建 plugin 同名時，外部版本會覆蓋內建版本。外部版本無法載入時，內建版本會繼續載入。
diff --git a/docs/plugin-dev/discovery-and-loading.md b/docs/plugin-dev/discovery-and-loading.md
index 972870c..f0ef851 100644
--- a/docs/plugin-dev/discovery-and-loading.md
+++ b/docs/plugin-dev/discovery-and-loading.md
@@ -9,6 +9,10 @@
 
 當外部 plugin 的名稱與內建 plugin 相同時，外部 plugin 會覆蓋內建版本。系統會在 console 記錄覆蓋資訊。
 
+若外部 plugin 在任何一個階段被拒絕，內建版本會繼續載入，日誌會寫明這件事。原因可能是 manifest 不合格、片段含有不允許的語法，或後端模組載入失敗。
+
+後端模組載入失敗時，它已經註冊的 hook 處理函式、事件訂閱、動態變數與路由都不會生效。模組自行建立的計時器或修改過的全域變數則會留下，因此這類工作應放在 `register()` 的最後。
+
 ## 驗證規則
 
 探索過程中，系統對每個 plugin 執行以下驗證：
diff --git a/docs/plugin-dev/external-plugins.md b/docs/plugin-dev/external-plugins.md
index 4086440..1d8ce59 100644
--- a/docs/plugin-dev/external-plugins.md
+++ b/docs/plugin-dev/external-plugins.md
@@ -37,4 +37,4 @@ bun run start
 > 請勿以 `PROMPT_FILE` 環境變數指向外部外掛的 `system.md`。`PROMPT_FILE` 用於儲存使用者自訂的提示詞，按下「重置」按鈕時該檔案會被刪除。應以複製方式覆寫專案根目錄的 `system.md`，讓重置後仍可正確回復至外掛版提示詞。
 
 > [!NOTE]
-> 當外部 plugin 的名稱與內建 plugin 相同時，外部版本會覆蓋內建版本。系統會在 console 記錄覆蓋資訊。
+> 當外部 plugin 的名稱與內建 plugin 相同時，外部版本會覆蓋內建版本。系統會在 console 記錄覆蓋資訊。外部版本無法載入時，內建版本會繼續載入，日誌會寫明這件事。
diff --git a/docs/plugin-dev/prompt-fragments.md b/docs/plugin-dev/prompt-fragments.md
index a8bca27..6cf08b6 100644
--- a/docs/plugin-dev/prompt-fragments.md
+++ b/docs/plugin-dev/prompt-fragments.md
@@ -43,7 +43,7 @@ Plugin 的 `promptFragments` 檔案在 `/settings/template-editor` 內**永遠
 > [!IMPORTANT]
 > **BREAKING CHANGE — Plugin 載入時的 SSTI 強制驗證。**
 >
-> `PluginManager.init()` 在**註冊任何 hook、settings、片段之前**，會對每個 plugin 的 `promptFragments[].file` source 呼叫 `validateTemplate()`。若片段內容含有 `{{ set ... }}`、`{{ /set }}`、`{{ include ... }}`，或任何 `{{> jsExpression }}` 等非白名單 token，該 plugin 會載入失敗（log 等級 `error`，不註冊 hook／settings／fragment），但**不影響**其他兄弟 plugin。
+> `PluginManager.init()` 在**註冊任何 hook、settings、片段之前**，會對每個 plugin 的 `promptFragments[].file` source 呼叫 `validateTemplate()`。若片段內容含有 `{{ set ... }}`、`{{ /set }}`、`{{ include ... }}`，或任何 `{{> jsExpression }}` 等非白名單 token，該 plugin 會載入失敗（log 等級 `error`，不註冊 hook／settings／fragment），但**不影響**其他兄弟 plugin。若該 plugin 覆蓋了同名的內建 plugin，內建版本會繼續載入。
 >
 > 縱深防禦：`renderSystemPrompt()` 在每次組合 fragment 前會再 validate 一次，攔截「載入後檔案被外部編輯」或「runtime 動態組裝出 SSTI 字串」的情況；單一片段驗證失敗只會跳過該片段（log `warn`），不影響其餘片段組合。
 >
````
