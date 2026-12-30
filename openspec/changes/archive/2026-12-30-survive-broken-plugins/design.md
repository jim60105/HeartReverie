# Design

## Context

- `scanDir()` in `writer/lib/plugin-loader.ts` parses a manifest and then runs `validateHookDeclarations()`, which refuses the plugin, before the step that lets an external plugin replace a built-in one. A plugin refused at this point leaves the built-in one in place.
- Each manifest field was tried with 22 wrong values against `init()`, `getParameters()`, the strip tags, the prompt variables and the routes of `writer/routes/plugins.ts`. Only `backendModule`, `promptFragments` and `parameters` threw. `frontendStyles`, `frontendImports`, `actionButtons`, `settingsSchema`, the strip tags and `hooks` have tolerant validators of their own. `version`, `description`, `type` and `tags` are only passed on.
- `frontendModule` did not throw, but it is a path like `backendModule`, and a number would mark the plugin as one with a frontend module.
- `createApp()` calls `registerRoutes()` without a `try`. A rejected promise ends `initPluginRoutes()`, which `writer/server.ts` awaits.
- Hono cannot remove a route again.

## Goals / Non-Goals

**Goals:** an error in one plugin costs only that plugin, or only its routes, and the log says which directory to look at.

**Non-Goals:**

- Refusing a plugin because of wrong types in the other fields. The spec of the manifest says that the loader does not check `version`, `description` and `type`.
- Checking `priority` of a fragment. A wrong value only affects the order.
- A plugin that never settles the promise of `registerRoutes()`, that throws in a timer, that registers a path which the router cannot parse, or that ends the process.
- Removing the hooks of a plugin whose routes fail. They were registered successfully before.

## Decisions

**One table of checks, run before the replacement step.** `validateManifestTypes()` covers exactly the fields that the server uses without another check. `null` counts as absent in them. A fragment without `file` still loads and is skipped, as before. The function logs every wrong field, so that an author can fix all of them at once.

**Disable the routes of the plugin completely.** Half of the routes can be worse than none, for example when a check that the plugin adds last is missing. A middleware for the base path of each plugin, registered after the core routes and before those of the plugin, answers 404 when its registration failed. It uses the same path as the routes of the plugin, so it matches whatever they match. The settings and the plugin actions are core routes and still work.

**Catch the rejection where the promise is created.** `initPluginRoutes()` still waits for all plugins and keeps its signature.

## Risks / Trade-offs

- [An external plugin with a sloppy manifest worked until now, for example with a parameter without `name`] → It is refused with an error that names the field. The changelog says so.
- [A failed plugin adds a route outside of its base path] → That route stays reachable. The spec already calls such a route an error of the plugin author.

### Patch: tests

````diff
diff --git a/tests/writer/lib/plugin-manager_wrong-types_test.ts b/tests/writer/lib/plugin-manager_wrong-types_test.ts
new file mode 100644
index 0000000..7302b37
--- /dev/null
+++ b/tests/writer/lib/plugin-manager_wrong-types_test.ts
@@ -0,0 +1,91 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import fs from "node:fs/promises";
+import { join } from "node:path";
+import { assert, assertEquals, assertStringIncludes } from "@std/assert";
+import { stub } from "@std/testing/mock";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+
+type Fields = Record<string, unknown>;
+
+async function writePlugin(dir: string, name: string, fields: Fields): Promise<void> {
+  await fs.mkdir(join(dir, name), { recursive: true });
+  const manifest = { name, displayName: name, ...fields };
+  await fs.writeFile(join(dir, name, "plugin.json"), JSON.stringify(manifest));
+  await fs.writeFile(join(dir, name, "text.md"), "text");
+}
+
+/** Loads the built-in plugins `demo` and `other` next to an external `demo` with these fields. */
+async function load(fields: Fields) {
+  const root = await makeTempDir({ prefix: "pm-types-" });
+  await writePlugin(join(root, "builtin"), "demo", { displayName: "built-in" });
+  await writePlugin(join(root, "builtin"), "other", {});
+  await writePlugin(join(root, "external"), "demo", { displayName: "external", ...fields });
+  const errorStub = stub(console, "error", () => {});
+  const warnStub = stub(console, "warn", () => {});
+  try {
+    const pm = new PluginManager(
+      join(root, "builtin"),
+      join(root, "external"),
+      new HookDispatcher(),
+      join(root, "playground"),
+    );
+    await pm.init();
+    const errors = errorStub.calls.map((call) => call.args.map(String).join(" "));
+    return { pm, errors, dir: join(root, "external", "demo") };
+  } finally {
+    errorStub.restore();
+    warnStub.restore();
+  }
+}
+
+const loaded = (pm: PluginManager) =>
+  pm
+    .getPlugins()
+    .map((p) => p.displayName)
+    .sort();
+
+test("a manifest field of a wrong type refuses only its plugin", async (t) => {
+  const wrong: [field: string, value: unknown][] = [
+    ["backendModule", 5],
+    ["backendModule", ["handler.js"]],
+    ["frontendModule", {}],
+    ["promptFragments", {}],
+    ["promptFragments", [null]],
+    ["promptFragments", ["text.md"]],
+    ["promptFragments", [["text.md"]]],
+    ["promptFragments", [{ file: 5 }]],
+    ["promptFragments", [{ file: "text.md", variable: {} }]],
+    ["parameters", "name"],
+    ["parameters", [null]],
+    ["parameters", [{ name: 5 }]],
+    ["hooks", {}],
+    ["hooks", [{ stage: 5 }]],
+  ];
+  for (const [field, value] of wrong) {
+    await t.step(`${field}: ${JSON.stringify(value)}`, async () => {
+      const { pm, errors, dir } = await load({ [field]: value });
+      assertEquals(loaded(pm), ["built-in", "other"]);
+      // The parameter list reads the manifests of all plugins.
+      assert(pm.getParameters().length > 0);
+      assertEquals(errors.length, 1);
+      assertStringIncludes(errors[0]!, `"plugin":"demo"`);
+      assertStringIncludes(errors[0]!, `'${field}'`);
+      assertStringIncludes(errors[0]!, JSON.stringify(dir));
+    });
+  }
+});
+
+test("null in an optional manifest field counts as absent", async () => {
+  const { pm, errors } = await load({
+    backendModule: null,
+    frontendModule: null,
+    promptFragments: [{ file: "text.md", variable: null }],
+    parameters: null,
+  });
+  assertEquals(loaded(pm), ["external", "other"]);
+  assertEquals(errors, []);
+  assertEquals((await pm.getPromptVariables()).fragments, ["text"]);
+});
diff --git a/tests/writer/routes/plugin_route_failure_test.ts b/tests/writer/routes/plugin_route_failure_test.ts
new file mode 100644
index 0000000..2ed10e7
--- /dev/null
+++ b/tests/writer/routes/plugin_route_failure_test.ts
@@ -0,0 +1,84 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import process from "node:process";
+import { assertEquals, assertStringIncludes } from "@std/assert";
+import { stub } from "@std/testing/mock";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { createApp, initPluginRoutes } from "../../../writer/app.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
+import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+import type { AppConfig, AppDeps, PluginRouteContext } from "../../../writer/types.ts";
+
+/** Adds `GET <basePath>/early`, then runs `after`. */
+const registrar =
+  (after: () => void | Promise<void>) =>
+  ({ app, basePath }: PluginRouteContext) => {
+    app.get(`${basePath}/early`, (c) => c.text("early"));
+    return after();
+  };
+
+const fail = () => {
+  throw new Error("broken on purpose");
+};
+
+test("a plugin whose registerRoutes() fails does not stop the server", async () => {
+  const root = await makeTempDir({ prefix: "plugin-routes-" });
+  const plugins = {
+    throwing: registrar(fail),
+    rejecting: registrar(async () => {
+      await Promise.resolve();
+      fail();
+    }),
+    healthy: registrar(() => {}),
+  };
+  const deps = {
+    config: { PLAYGROUND_DIR: root, READER_DIR: root, ROOT_DIR: root } as unknown as AppConfig,
+    safePath: createSafePath(root),
+    hookDispatcher: new HookDispatcher(),
+    verifyPassphrase,
+    pluginManager: {
+      getPlugins: () => [],
+      getBuiltinDir: () => root,
+      hasPlugin: () => true,
+      hasSettingsSchema: () => true,
+      getPluginSettingsSchema: () => ({ type: "object" }),
+      getPluginRouteRegistrars: () =>
+        Object.entries(plugins).map(([name, registerRoutes]) => ({
+          name,
+          registerRoutes,
+          dir: `/plugins/${name}`,
+        })),
+    } as unknown as PluginManager,
+  } as unknown as AppDeps;
+
+  const previous = process.env.PASSPHRASE;
+  process.env.PASSPHRASE = "test-pass";
+  const errorStub = stub(console, "error", () => {});
+  try {
+    const app = createApp(deps);
+    await initPluginRoutes(app);
+    const status = async (path: string) =>
+      (await app.request(`/api/plugins/${path}`, { headers: { "X-Passphrase": "test-pass" } }))
+        .status;
+
+    assertEquals(await status("healthy/early"), 200);
+    // The routes that were added before the error are hidden, those of the core are not.
+    for (const name of ["throwing", "rejecting"]) {
+      assertEquals(await status(`${name}/early`), 404, name);
+      assertEquals(await status(`${name}/settings-schema`), 200, name);
+    }
+
+    const errors = errorStub.calls.map((call) => call.args.map(String).join(" "));
+    assertEquals(errors.length, 2);
+    for (const [index, name] of ["throwing", "rejecting"].entries()) {
+      assertStringIncludes(errors[index]!, `"plugin":"${name}"`);
+      assertStringIncludes(errors[index]!, `/plugins/${name}`);
+      assertStringIncludes(errors[index]!, "broken on purpose");
+    }
+  } finally {
+    errorStub.restore();
+    if (previous === undefined) delete process.env.PASSPHRASE;
+    else process.env.PASSPHRASE = previous;
+  }
+});
````

### Patch: code

````diff
diff --git a/writer/app.ts b/writer/app.ts
index 196a1c9..d2e8f78 100644
--- a/writer/app.ts
+++ b/writer/app.ts
@@ -184,22 +184,43 @@ export function createApp(deps: AppDeps): Hono {
   // Mount plugin-registered API routes (sync phase: registers route handlers)
   // Note: if registerRoutes is async (e.g. dynamic imports), call initPluginRoutes() after createApp.
   const registrars = deps.pluginManager.getPluginRouteRegistrars?.() ?? [];
-  for (const { name, registerRoutes } of registrars) {
+  for (const { name, registerRoutes, dir } of registrars) {
     const basePath = `/api/plugins/${name}`;
     const pluginLog = createLogger("plugin", { baseData: { plugin: name } });
-    const result = registerRoutes({
-      app,
-      basePath,
-      logger: pluginLog,
-      getSettings: () => deps.pluginManager.getPluginSettings(name),
-      saveSettings: (s: Record<string, unknown>) => deps.pluginManager.savePluginSettings(name, s),
-      config: deps.config,
+    // A route cannot be removed from the app again, so this handler hides those that the plugin has
+    // added before its registerRoutes() failed. The routes of the core above are not affected.
+    let routesDisabled = false;
+    app.use(`${basePath}/*`, async (c, next) => {
+      if (routesDisabled) {
+        return c.json(problemJson("Not Found", 404, "Resource not found"), 404);
+      }
+      await next();
     });
-    // Track async registrars for initPluginRoutes
-    if (result instanceof Promise) {
-      const pending = pendingPluginInits.get(app) ?? [];
-      pending.push(result);
-      pendingPluginInits.set(app, pending);
+    const disableRoutes = (err: unknown): void => {
+      routesDisabled = true;
+      pluginLog.error("Plugin registerRoutes() failed — its routes are disabled", {
+        dir,
+        error: errorMessage(err),
+      });
+    };
+    try {
+      const result = registerRoutes({
+        app,
+        basePath,
+        logger: pluginLog,
+        getSettings: () => deps.pluginManager.getPluginSettings(name),
+        saveSettings: (s: Record<string, unknown>) =>
+          deps.pluginManager.savePluginSettings(name, s),
+        config: deps.config,
+      });
+      // Track async registrars for initPluginRoutes
+      if (result instanceof Promise) {
+        const pending = pendingPluginInits.get(app) ?? [];
+        pending.push(result.catch(disableRoutes));
+        pendingPluginInits.set(app, pending);
+      }
+    } catch (err: unknown) {
+      disableRoutes(err);
     }
   }
 
diff --git a/writer/lib/plugin-loader.ts b/writer/lib/plugin-loader.ts
index b27ab3e..b05e5c9 100644
--- a/writer/lib/plugin-loader.ts
+++ b/writer/lib/plugin-loader.ts
@@ -57,6 +57,7 @@ import {
   validateFrontendImports,
   validateFrontendStyles,
   validateHookDeclarations,
+  validateManifestTypes,
 } from "./plugin-validators.ts";
 import { auditSettingsSchema, type SettingsAudit } from "./plugin-settings-audit.ts";
 import { parseManifestFile } from "./plugin-loader-manifest.ts";
@@ -178,8 +179,9 @@ export class PluginLoader {
       const manifest = await parseManifestFile(pluginDir, manifestPath, entry.name, log);
       if (manifest === null) continue;
 
-      // Validate hooks declarations
-      if (!validateHookDeclarations(manifest)) continue;
+      // Refuse wrong field types and hook declarations
+      if (!validateManifestTypes(manifest, pluginDir)) continue;
+      if (!validateHookDeclarations(manifest, pluginDir)) continue;
 
       // Log override when external plugin replaces built-in
       if (this.#plugins.has(manifest.name)) {
diff --git a/writer/lib/plugin-validators-hooks.ts b/writer/lib/plugin-validators-hooks.ts
index 3a0d63c..b44e7e4 100644
--- a/writer/lib/plugin-validators-hooks.ts
+++ b/writer/lib/plugin-validators-hooks.ts
@@ -187,9 +187,9 @@ function applyHookCoercions(raw: Record<string, unknown>, pluginLog: Logger): vo
  *
  * See the original docstring in plugin-validators.ts for the full ruleset.
  */
-export function validateHookDeclarations(manifest: PluginManifest): boolean {
+export function validateHookDeclarations(manifest: PluginManifest, pluginDir: string): boolean {
   if (manifest.hooks === undefined) return true;
-  const pluginLog = log.withContext({ baseData: { plugin: manifest.name } });
+  const pluginLog = log.withContext({ baseData: { plugin: manifest.name, dir: pluginDir } });
   if (!Array.isArray(manifest.hooks)) {
     pluginLog.error("Plugin manifest 'hooks' must be an array — skipping plugin");
     return false;
diff --git a/writer/lib/plugin-validators-manifest.ts b/writer/lib/plugin-validators-manifest.ts
new file mode 100644
index 0000000..d732983
--- /dev/null
+++ b/writer/lib/plugin-validators-manifest.ts
@@ -0,0 +1,71 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// This program is free software: you can redistribute it and/or modify
+// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
+// the Free Software Foundation, either version 3 of the License, or
+// (at your option) any later version.
+//
+// This program is distributed in the hope that it will be useful,
+// but WITHOUT ANY WARRANTY; without even the implied warranty of
+// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
+// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
+//
+// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
+// along with this program.  If not, see <https://www.gnu.org/licenses/>.
+
+/**
+ * Type check for the fields of a plugin manifest that the server uses without
+ * a check of its own. The other fields either have their own validator or are
+ * only passed on as written.
+ */
+
+import { createLogger } from "./logger.ts";
+import type { PluginManifest } from "../types.ts";
+
+const log = createLogger("plugin");
+
+const isString = (value: unknown): boolean => typeof value === "string";
+/** `null` counts as absent. */
+const isOptionalString = (value: unknown): boolean => value == null || isString(value);
+
+function isListOf(value: unknown, isEntry: (entry: Record<string, unknown>) => boolean): boolean {
+  return (
+    value == null ||
+    (Array.isArray(value) &&
+      value.every(
+        (entry) =>
+          typeof entry === "object" && entry !== null && !Array.isArray(entry) && isEntry(entry),
+      ))
+  );
+}
+
+const CHECKS: Partial<Record<keyof PluginManifest, [expected: string, (v: unknown) => boolean]>> = {
+  backendModule: ["a string", isOptionalString],
+  frontendModule: ["a string", isOptionalString],
+  promptFragments: [
+    "an array of objects whose 'file' and 'variable' are strings",
+    (value) => isListOf(value, (e) => isOptionalString(e.file) && isOptionalString(e.variable)),
+  ],
+  parameters: [
+    "an array of objects with a string 'name'",
+    (value) => isListOf(value, (e) => isString(e.name)),
+  ],
+};
+
+/**
+ * Checks the types of the fields above and logs an error for every wrong one.
+ *
+ * @returns Whether the plugin can be loaded.
+ */
+export function validateManifestTypes(manifest: PluginManifest, pluginDir: string): boolean {
+  let valid = true;
+  for (const [field, [expected, check]] of Object.entries(CHECKS)) {
+    if (check(manifest[field as keyof PluginManifest])) continue;
+    log.error(`Plugin manifest '${field}' must be ${expected} — skipping plugin`, {
+      plugin: manifest.name,
+      dir: pluginDir,
+    });
+    valid = false;
+  }
+  return valid;
+}
diff --git a/writer/lib/plugin-validators.ts b/writer/lib/plugin-validators.ts
index 877eb57..0840dfd 100644
--- a/writer/lib/plugin-validators.ts
+++ b/writer/lib/plugin-validators.ts
@@ -17,6 +17,7 @@
  * Barrel module for pure plugin-manifest validators extracted from
  * `PluginManager`. Each validator lives in its own focused sibling file:
  *
+ * - `plugin-validators-manifest.ts`        — `validateManifestTypes`
  * - `plugin-validators-hooks.ts`           — `validateHookDeclarations`
  * - `plugin-validators-action-buttons.ts`  — `validateActionButtons`
  * - `plugin-validators-frontend-styles.ts` — `validateFrontendStyles`
@@ -27,6 +28,7 @@
  * modules are also importable directly when tree-shaking matters.
  */
 
+export { validateManifestTypes } from "./plugin-validators-manifest.ts";
 export { validateHookDeclarations } from "./plugin-validators-hooks.ts";
 export { validateActionButtons } from "./plugin-validators-action-buttons.ts";
 export { validateFrontendStyles } from "./plugin-validators-frontend-styles.ts";
````

### Patch: docs

````diff
diff --git a/docs/plugin-dev/api-routes.md b/docs/plugin-dev/api-routes.md
index 4e8ae1a..94ed99f 100644
--- a/docs/plugin-dev/api-routes.md
+++ b/docs/plugin-dev/api-routes.md
@@ -58,5 +58,5 @@ export async function registerRoutes(ctx: PluginRouteContext): Promise<void> {
 
 - 路由只能掛載於自家 `basePath` 之下；註冊在 `basePath` 之外的 path 雖然技術上可達，但會遭路徑檢查或前端 `/plugins/...` 命名空間阻擋。Plugin 應永遠以 `${basePath}/...` 為前綴。
 - 所有 `/api/plugins/:name/*` 路徑共用全域 passphrase 認證——plugin 不需自行驗證 passphrase。
-- `registerRoutes` 例外或 `Promise` reject 會被記錄但不會阻止伺服器啟動；其他 plugin 仍會繼續初始化。
+- `registerRoutes` 拋出例外或回傳的 `Promise` 被 reject 時，系統會記錄錯誤與 plugin 目錄，並停用該 plugin 的所有自訂路由（一律回應 404），包含失敗前已註冊的路由。Hook、設定頁與其他 plugin 不受影響，伺服器仍會啟動。
 - 路由命名建議冪等的 REST 風格（`proxy/...`、`generate`、`status` 等），避免與既有 `settings`／`settings-schema`／`run-prompt` 等系統路徑衝突。
diff --git a/docs/plugin-dev/discovery-and-loading.md b/docs/plugin-dev/discovery-and-loading.md
index caa12f3..b661eb8 100644
--- a/docs/plugin-dev/discovery-and-loading.md
+++ b/docs/plugin-dev/discovery-and-loading.md
@@ -22,8 +22,12 @@
 - `name` 必須與所在目錄名稱完全一致（防止 plugin 冒名）
 - `displayName` 為必填欄位，必須為字串，trim 後不得為空字串
 - Plugin 名稱不得包含 `..`、`\0`、`/`、`\` 等路徑穿越字元
+- `backendModule` 與 `frontendModule` 若有宣告，必須為字串
+- `promptFragments` 若有宣告，必須為物件陣列，物件中的 `file` 與 `variable` 若有宣告，必須為字串
+- `parameters` 若有宣告，必須為物件陣列，每個物件都要有字串型別的 `name`
+- `hooks` 若有宣告，必須符合 [Hook 宣告的規則](hooks.md)
 
-驗證失敗時，系統記錄警告並跳過該 plugin，不影響其餘 plugin 的載入。
+驗證失敗時，系統會在 log 記錄原因與 plugin 的目錄或檔案，並跳過該 plugin，不影響其餘 plugin 的載入。
 
 ## 後端模組初始化
 
@@ -73,7 +77,7 @@ export async function getDynamicVariables({
 
 **衝突處理規則：**
 
-- 動態變數不得覆寫核心變數（`previous_context`、`user_input`、`isFirstRound`、`series_name`、`story_name`、`plugin_fragments`、`draft`），否則記錄警告並忽略
+- 動態變數不得覆寫核心變數（`previous_context`、`user_input`、`isFirstRound`、`series_name`、`story_name`、`plugin_fragments`），否則記錄警告並忽略
 - 多個 plugin 提供相同鍵時，先載入的 plugin 優先（first-loaded wins），記錄警告
 - 動態變數的優先順序低於核心變數與典籍變數（spread 在最前方）
 
````
