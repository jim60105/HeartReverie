# Design

## Context

- `PluginLoader.scanDir()` calls `auditSettingsSchema()` and stores its result in the map `#settingsAudit`, then calls `validateHookDeclarations()`, which can end the loop for this plugin. The entry in `#plugins` is written last.
- `#schemaVersionWarned` suppresses the second warning for the same name. When an external plugin replaces a built-in one, this is the warning about the external manifest, the one that matters.
- After a failure in `loadBackendModule()` the plugin is removed from `#plugins`, but its audit stayed. Only `isSchemaVersionMismatch()` could still see it. This ends as well.
- `getStripTagPatterns()` joins all patterns with `|`, so `\1` means the first group of all patterns. The reader applies its patterns one by one, but both fields follow the same rules.
- `scripts/serve.sh` and the container set `umask 0002`, so the directories had the mode 775 there already. Without a umask they had 777. The explicit mode limits this to 775, as in the routes.

## Goals / Non-Goals

**Goals:** a manifest that is refused while the directory is scanned changes nothing; a pattern that cannot work is reported.

**Non-Goals:**

- Making numbered back-references work by renumbering the groups.
- Other `mkdir()` calls, for example for logs.
- The pattern of `t-task` in the plugin repository, which has its own change.

## Decisions

**Store the audit in `PluginEntry`.** Two maps with the same keys can differ; one cannot. The plugin and its rules are now replaced and removed together, and the service for the settings needs one parameter less.

**Check the hooks first.** The check needs only the manifest. It also moves before the log entry "overrides", which was wrong for a refused plugin.

**Warn once per manifest.** `scanDir()` reads each manifest once, so the set is not needed.

**Find back-references without a parser.** Escapes other than `\1` to `\9` and character classes are removed from the pattern, then `\\[1-9]` is searched. In `\\1` and `[\1]` the number is no back-reference.

### Human review

A maintainer reads these texts in `docs/plugin-dev/strip-tags.md`. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- The sentence about numbered back-references after the table of flags.
- The first entry of the list of safeguards at the end.
- The example, which now also removes a tag without an attribute.

### Patch: tests

The implementation differs from the two patches in these points:

- The tests also cover a pattern with `\d`, `\x31`, `\u0031`, `\0` and `[\]\1]` that server and reader keep, reading and saving the settings next to a refused schema version 2, the log entry "Plugin override", renamed fields of a replaced plugin, a replacing plugin that masks only its own `writeOnly` fields, and the directories of the import route of `reading-progress`.
- The sentence about numbered back-references in `strip-tags.md` ends with 「含有這類反向參照的 pattern 會被跳過」.
- `manifest-schema.md` mentions one warning per manifest for a missing `x-schema-version`.

````diff
diff --git a/reader-src/src/composables/__tests__/usePlugins.test.ts b/reader-src/src/composables/__tests__/usePlugins.test.ts
index 209043c..0f198e7 100644
--- a/reader-src/src/composables/__tests__/usePlugins.test.ts
+++ b/reader-src/src/composables/__tests__/usePlugins.test.ts
@@ -93,7 +93,15 @@ describe("usePlugins", () => {
       {
         name: "flags",
         hasFrontendModule: false,
-        displayStripTags: ["plain", "/exact/g", "/loose/i", "/^line$/gm", "/dot.all/s"],
+        displayStripTags: [
+          "plain",
+          "/exact/g",
+          "/loose/i",
+          "/^line$/gm",
+          "/dot.all/s",
+          "/V\\\\1/",
+          "/W[\\1-]/",
+        ],
       },
     ]);
     const p = await getPlugins();
@@ -102,6 +110,8 @@ describe("usePlugins", () => {
     expect(p.applyDisplayStrip("loose-LOOSE")).toBe("-");
     expect(p.applyDisplayStrip("a\nline\nLINE")).toBe("a\n\nLINE");
     expect(p.applyDisplayStrip("dot\nall Dot\nall")).toBe(" Dot\nall");
+    // An escaped backslash and a character class are no numbered back-references.
+    expect(p.applyDisplayStrip("V\\1 W-")).toBe(" ");
   });
 
   it.each([
@@ -111,6 +121,7 @@ describe("usePlugins", () => {
     ["an unsupported flag", "/kept/u"],
     ["a repeated flag", "/kept/gg"],
     ["a named back-reference without its group", "/kept|\\k<missing>/"],
+    ["a numbered back-reference", "/(kep)t|(x)\\2/"],
     ["a pattern that takes too long", "/(a+)+(b+)+c|kept/"],
   ])("skips %s in displayStripTags with a warning", async (_kind, tag) => {
     mockFetch([{ name: "bad", hasFrontendModule: false, displayStripTags: [tag, "good"] }]);
diff --git a/tests/writer/lib/plugin-manager-schema-load.test.ts b/tests/writer/lib/plugin-manager-schema-load.test.ts
index a7b634e..0611920 100644
--- a/tests/writer/lib/plugin-manager-schema-load.test.ts
+++ b/tests/writer/lib/plugin-manager-schema-load.test.ts
@@ -281,6 +281,84 @@ test("plugin-manager schema-load audit", async (t) => {
   }
 });
 
+test("settings follow the manifest that is loaded, not one that it replaces", async (t) => {
+  const tmpRoot = await makeTempDir({ prefix: "pm-override-" });
+  const logStub = stub(console, "log", () => {});
+  const warnStub = stub(console, "warn", () => {});
+  const errorStub = stub(console, "error", () => {});
+
+  /** Loads a built-in and an external plugin of the same name, with `saved` as its settings. */
+  async function load(
+    builtin: Record<string, unknown>,
+    external: Record<string, unknown>,
+    saved: Record<string, unknown>,
+  ): Promise<PluginManager> {
+    const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "same", builtin);
+    const other = await makePluginDirs(tmpRoot, "same", external);
+    const configDir = join(playgroundDir, "_plugins", "same");
+    await fs.mkdir(configDir, { recursive: true });
+    await fs.writeFile(join(configDir, "config.json"), JSON.stringify(saved));
+    const pm = new PluginManager(pluginsDir, other.pluginsDir, new HookDispatcher(), playgroundDir);
+    await pm.init();
+    return pm;
+  }
+
+  const schema = (properties: Record<string, unknown>, version = 1) => ({
+    settingsSchema: { type: "object", "x-schema-version": version, properties },
+  });
+  const secret = schema({ key: { type: "string", writeOnly: true } });
+
+  try {
+    await t.step("an external plugin that is refused does not change the built-in", async () => {
+      const refused = { hooks: [{ stage: "strip-tags" }] };
+
+      const masked = await load(
+        secret,
+        { ...schema({ key: { type: "string" } }), ...refused },
+        { key: "s3cret" },
+      );
+      assertEquals((await masked.getPluginSettingsForResponse("same")).settings, { key: null });
+
+      const renamed = await load(
+        schema({ now: { type: "string", "x-previous-names": ["old"] } }),
+        { ...schema({ now: { type: "string" } }), ...refused },
+        { old: "value" },
+      );
+      assertEquals(await renamed.getPluginSettings("same"), { now: "value" });
+
+      const supported = await load(secret, { ...schema({}, 2), ...refused }, {});
+      assertEquals(supported.isSchemaVersionMismatch("same"), false);
+    });
+
+    await t.step(
+      "an external plugin without a usable schema has no rules of the built-in",
+      async () => {
+        const rejected = { settingsSchema: { type: "array" } };
+        for (const external of [{}, rejected]) {
+          const pm = await load(secret, external, { key: "plain" });
+          assertEquals(pm.hasSettingsSchema("same"), false);
+          assertEquals((await pm.getPluginSettingsForResponse("same")).settings, { key: "plain" });
+        }
+      },
+    );
+
+    await t.step("each manifest without x-schema-version is reported", async () => {
+      warnStub.calls.length = 0;
+      const unversioned = { settingsSchema: { type: "object", properties: {} } };
+      await load(unversioned, unversioned, {});
+      const missing = warnStub.calls.filter((c) =>
+        String(c.args[0]).includes("missing x-schema-version"),
+      );
+      assertEquals(missing.length, 2);
+    });
+  } finally {
+    logStub.restore();
+    warnStub.restore();
+    errorStub.restore();
+    await fs.rm(tmpRoot, { recursive: true }).catch(() => {});
+  }
+});
+
 test("real HeartReverie_Plugins manifests load cleanly (task 12.2)", async () => {
   const pluginsDir = new URL("../../../../HeartReverie_Plugins", import.meta.url).pathname;
 
diff --git a/tests/writer/lib/plugin-manager_test.ts b/tests/writer/lib/plugin-manager_test.ts
index 8754705..c0c9bba 100644
--- a/tests/writer/lib/plugin-manager_test.ts
+++ b/tests/writer/lib/plugin-manager_test.ts
@@ -153,6 +153,10 @@ test("PluginManager", async (t) => {
               "/dot.all/s",
               "/(?<tag>P|Q)-\\k<tag>/",
               "/(?<tag>R|S)-\\k<tag>/",
+              "/(T|U)-\\1/",
+              // An escaped backslash and a character class are no back-references.
+              "/V\\\\1/",
+              "/W[\\1-]/",
               "/twice/gg",
               "/sticky/y",
               // Valid on its own, but not next to an entry with a named group.
@@ -170,7 +174,7 @@ test("PluginManager", async (t) => {
         const skipped = warnStub.calls.filter((c) =>
           String(c.args[0]).includes("invalid regex stripTag"),
         );
-        assertEquals(skipped.length, 3);
+        assertEquals(skipped.length, 4);
 
         const strip = (text: string) => text.replace(regex, "_");
         assertEquals(strip("<PLAIN>x</plain> exact Exact exact"), "_ _ Exact _");
@@ -178,6 +182,8 @@ test("PluginManager", async (t) => {
         assertEquals(strip("a\nline\nLINE"), "a\n_\nLINE");
         assertEquals(strip("dot\nall Dot\nall"), "_ Dot\nall");
         assertEquals(strip("P-P P-Q R-R S-R"), "_ P-Q _ S-R");
+        assertEquals(strip("T-T U-U"), "T-T U-U");
+        assertEquals(strip("V\\1 W-"), "_ _");
         assertEquals(strip("twice sticky"), "twice sticky");
       });
     });
diff --git a/tests/writer/routes/directory_mode_test.ts b/tests/writer/routes/directory_mode_test.ts
index 96f0542..9bc4376 100644
--- a/tests/writer/routes/directory_mode_test.ts
+++ b/tests/writer/routes/directory_mode_test.ts
@@ -3,12 +3,13 @@
 import fs from "node:fs/promises";
 import { join } from "node:path";
 import process from "node:process";
+import { fileURLToPath } from "node:url";
 import { assertEquals } from "@std/assert";
 import { makeTempDir, test } from "../../_support/harness.ts";
-import { createApp } from "../../../writer/app.ts";
+import { createApp, initPluginRoutes } from "../../../writer/app.ts";
 import { HookDispatcher } from "../../../writer/lib/hooks.ts";
 import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
-import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
 import type { AppConfig, AppDeps } from "../../../writer/types.ts";
 
 test("routes create directories with mode 0o775", async () => {
@@ -80,3 +81,63 @@ test("routes create directories with mode 0o775", async () => {
   );
   assertEquals([...new Set(Object.values(modes))], ["775"]);
 });
+
+test("the plugin system creates directories with mode 0o775", async () => {
+  process.env.PASSPHRASE = "test-pass";
+  const root = await makeTempDir({ prefix: "dir-mode-plugins-" });
+  const hookDispatcher = new HookDispatcher();
+  const builtinDir = fileURLToPath(new URL("../../../plugins", import.meta.url));
+  const pluginManager = new PluginManager(builtinDir, undefined, hookDispatcher, root);
+
+  const previous = process.umask(0);
+  try {
+    await pluginManager.init();
+    const app = createApp({
+      config: {
+        READER_DIR: "/nonexistent-reader",
+        PLAYGROUND_DIR: root,
+        ROOT_DIR: "/nonexistent-root",
+      } as AppConfig,
+      safePath: createSafePath(root),
+      pluginManager,
+      hookDispatcher,
+      templateEngine: null,
+      verifyPassphrase,
+    } as unknown as AppDeps);
+    await initPluginRoutes(app);
+    const put = async (path: string, body: unknown) => {
+      const response = await app.fetch(
+        new Request(`http://localhost${path}`, {
+          method: "PUT",
+          headers: { "x-passphrase": "test-pass", "content-type": "application/json" },
+          body: JSON.stringify(body),
+        }),
+      );
+      assertEquals(response.ok, true, `${path}: ${response.status}`);
+    };
+    await put("/api/plugins/dialogue-colorize/settings", {});
+    await put("/api/plugins/reading-progress/progress/s/a", {
+      chapterIndex: 0,
+      scrollRatio: 0,
+      lastReadAt: "2025-01-15T00:00:00Z",
+    });
+  } finally {
+    process.umask(previous);
+  }
+
+  const paths = [
+    "_plugins",
+    "_plugins/dialogue-colorize",
+    "_plugins/reading-progress",
+    "_plugins/reading-progress/progress",
+    "_plugins/reading-progress/progress/s",
+  ];
+  const modes = await Promise.all(
+    paths.map(async (path) => ((await fs.stat(join(root, path))).mode & 0o777).toString(8)),
+  );
+  await fs.rm(root, { recursive: true });
+  assertEquals(
+    modes,
+    paths.map(() => "775"),
+  );
+});
````

### Patch: code

````diff
diff --git a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
index 6f27fc8..89199a3 100644
--- a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
+++ b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
@@ -107,19 +107,19 @@ Start the pattern with `/` and end with `/flags`:
 
 ```json
 {
-  "promptStripTags": ["/<T-task\\b[^>]+>[\\s\\S]*?<\\/T-task>/g"],
-  "displayStripTags": ["/<T-task\\b[^>]+>[\\s\\S]*?<\\/T-task>/g"]
+  "promptStripTags": ["/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"],
+  "displayStripTags": ["/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"]
 }
 ```
 
-Use when tags may have attributes (e.g., `<T-task type="think">`).
+Use when tags may have attributes (e.g., `<task type="think">`).
 
-The supported flags are `i`, `m`, `s` and `g`. Each flag applies only to the pattern that declares it, in the prompt and in the reader. A pattern without `i` is case-sensitive, so the example above keeps `<t-task …>`; write `/gi` to remove both. `g` is optional, because every match is removed either way.
+The supported flags are `i`, `m`, `s` and `g`. Each flag applies only to the pattern that declares it, in the prompt and in the reader. A pattern without `i` is case-sensitive, so the example above keeps `<Task …>`; write `/gi` to remove both. `g` is optional, because every match is removed either way.
 
-Use a named group for a back-reference, for example `/<(?<tag>a|b)>[\\s\\S]*?<\\/\\k<tag>>/g`. Numbered ones such as `\\1` point to the wrong group, because the backend joins all patterns into one.
+Use a named group for a back-reference, for example `/<(?<tag>a|b)>[\\s\\S]*?<\\/\\k<tag>>/g`. A pattern with a numbered one such as `\\1` is skipped, because the backend joins all patterns into one and the number would point to another group.
 
 **Safety notes:**
-- Empty patterns (`//g`), invalid regex syntax, repeated flags and any other flag (such as `u` or `y`) are skipped with a warning
+- Empty patterns (`//g`), invalid regex syntax, repeated flags, any other flag (such as `u` or `y`) and numbered back-references are skipped with a warning
 - Frontend `displayStripTags` undergo ReDoS safety checks; dangerous patterns are skipped with a warning
 
 ### When to Use Each
@@ -127,7 +127,7 @@ Use a named group for a back-reference, for example `/<(?<tag>a|b)>[\\s\\S]*?<\\
 | Tag Pattern | Format | Example |
 |-------------|--------|---------|
 | `<mytag>content</mytag>` | Plain text: `"mytag"` | options, status, user_message |
-| `<mytag attr="val">content</mytag>` | Regex: `"/<mytag\\b[^>]+>...`  | T-task |
+| `<mytag attr="val">content</mytag>` | Regex: `"/<mytag(?:\\s[^>]*)?>[\\s\\S]*?<\\/mytag>/g"` | task |
 
 ## Frontend Styles
 
@@ -431,18 +431,17 @@ The wildcard `.js` route `GET /plugins/:plugin/:path{.+\.js}` only serves files
 
 ```json
 {
-  "name": "t-task",
-  "displayName": "質感任務",
+  "name": "scene-task",
+  "displayName": "場景任務",
   "version": "1.0.0",
-  "description": "T-task prompt fragment with frontend tag stripping",
+  "description": "Scene planning prompt whose notes are stripped",
   "type": "prompt-only",
   "promptFragments": [
-    { "file": "./T-task.md", "variable": "t_task", "priority": 100 },
-    { "file": "./T-task_think_format.md", "variable": "t_task_think_format", "priority": 100 }
+    { "file": "./scene-task.md", "variable": "scene_task", "priority": 100 }
   ],
-  "displayStripTags": ["/<T-task\\b[^>]+>[\\s\\S]*?<\\/T-task>/g"],
-  "tags": ["T-task"],
-  "promptStripTags": ["/<T-task\\b[^>]+>[\\s\\S]*?<\\/T-task>/g"]
+  "displayStripTags": ["/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"],
+  "tags": ["task"],
+  "promptStripTags": ["/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"]
 }
 ```
 
diff --git a/docs/plugin-dev/strip-tags.md b/docs/plugin-dev/strip-tags.md
index 829f2a0..c324b2b 100644
--- a/docs/plugin-dev/strip-tags.md
+++ b/docs/plugin-dev/strip-tags.md
@@ -26,8 +26,8 @@ LLM 回應中包含 plugin 定義的 XML 標籤，這些標籤會隨回應一同
 
 ```json
 {
-  "promptStripTags": ["/<task\\b[^>]+>[\\s\\S]*?<\\/task>/g"],
-  "displayStripTags": ["/<task\\b[^>]+>[\\s\\S]*?<\\/task>/g"]
+  "promptStripTags": ["/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"],
+  "displayStripTags": ["/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"]
 }
 ```
 
@@ -42,9 +42,9 @@ LLM 回應中包含 plugin 定義的 XML 標籤，這些標籤會隨回應一同
 
 因此上例只會移除 `<task …>`，不會移除 `<Task …>`。兩者都要移除時，請把結尾寫成 `/gi`。
 
-pattern 需要反向參照時，請使用具名群組，例如 `/<(?<tag>a|b)>[\\s\\S]*?<\\/\\k<tag>>/g`。後端會把所有 pattern 合併成單一正規表達式，因此 `\\1` 這類以編號表示的反向參照會指向錯誤的群組。
+pattern 需要反向參照時，請使用具名群組，例如 `/<(?<tag>a|b)>[\\s\\S]*?<\\/\\k<tag>>/g`。後端會把所有 pattern 合併成單一正規表達式，因此 `\\1` 這類以編號表示的反向參照無法指向正確的群組，含有編號的 pattern 會被跳過。
 
 正規表達式模式具有以下防護：
 
-- 空 pattern（例如 `//g`）、無效的正規表達式語法、重複的旗標與上表以外的旗標，都會被記錄警告並跳過，不影響其餘 pattern
+- 空 pattern（例如 `//g`）、無效的正規表達式語法、重複的旗標、上表以外的旗標與以編號表示的反向參照，都會被記錄警告並跳過，不影響其餘 pattern
 - 前端的 `displayStripTags` 會額外執行 ReDoS 安全檢測，記錄警告並跳過可能造成效能問題的 pattern
diff --git a/plugins/reading-progress/backend.ts b/plugins/reading-progress/backend.ts
index 453bb23..9279b23 100644
--- a/plugins/reading-progress/backend.ts
+++ b/plugins/reading-progress/backend.ts
@@ -214,7 +214,7 @@ export async function registerRoutes(ctx: PluginRouteContext): Promise<void> {
   const { app, basePath, logger, config } = ctx;
   const baseDir = join(config.PLAYGROUND_DIR, "_plugins", "reading-progress", "progress");
 
-  await fs.mkdir(baseDir, { recursive: true });
+  await fs.mkdir(baseDir, { recursive: true, mode: 0o775 });
   logger.debug("reading-progress baseDir ready", { baseDir });
 
   const locks = new Map<string, MutexRecord>();
@@ -295,7 +295,7 @@ export async function registerRoutes(ctx: PluginRouteContext): Promise<void> {
         revision: nextRevision,
       };
 
-      await fs.mkdir(join(baseDir, series), { recursive: true });
+      await fs.mkdir(join(baseDir, series), { recursive: true, mode: 0o775 });
       await atomicWrite(filePath, JSON.stringify(entry, null, 2));
       acquired.record.revision = nextRevision;
 
@@ -513,7 +513,7 @@ export async function registerRoutes(ctx: PluginRouteContext): Promise<void> {
           revision: nextRevision,
         };
 
-        await fs.mkdir(join(baseDir, series), { recursive: true });
+        await fs.mkdir(join(baseDir, series), { recursive: true, mode: 0o775 });
         await atomicWrite(filePath, JSON.stringify(entry, null, 2));
         acquired.record.revision = nextRevision;
         written.push(label);
diff --git a/reader-src/src/composables/usePlugins.ts b/reader-src/src/composables/usePlugins.ts
index eeba945..8945a17 100644
--- a/reader-src/src/composables/usePlugins.ts
+++ b/reader-src/src/composables/usePlugins.ts
@@ -97,6 +97,11 @@ function compileDisplayStripTag(tag: string): RegExp {
   const flags = tag.slice(lastSlash + 1).replace("g", "");
   if (inner.length === 0) throw new Error("the pattern or the closing / is missing");
   if (!/^[ims]*$/.test(flags)) throw new Error("only the flags g, i, m and s are supported");
+  // Like the backend, which joins all patterns into one, reject numbered back-references. Escapes
+  // and classes are dropped first, because `\\1` and `[\1]` are no back-references.
+  if (/\\[1-9]/.test(inner.replace(/\\[^1-9]|\[(?:\\[\s\S]|[^\]\\])*\]/g, ""))) {
+    throw new Error("a back-reference needs a named group");
+  }
   // Like the backend, reject a `\k` without its named group instead of matching it literally.
   new RegExp(`(?<__probe>)|${inner}`, flags);
   const regex = new RegExp(inner, `${flags}g`);
diff --git a/writer/lib/plugin-loader.ts b/writer/lib/plugin-loader.ts
index d28c4f6..fa8d745 100644
--- a/writer/lib/plugin-loader.ts
+++ b/writer/lib/plugin-loader.ts
@@ -21,8 +21,8 @@
  *
  * 1. {@link PluginLoader.scanDir} — walk a directory, parse each
  *    `plugin.json`, validate manifests, audit settings schemas, and
- *    populate the `#plugins` / `#settingsAudit` maps that the manager
- *    owns. Idempotent for the same `(dir, source)` pair.
+ *    populate the `#plugins` map that the manager owns. Idempotent for
+ *    the same `(dir, source)` pair.
  *
  * 2. {@link PluginLoader.loadBackendModule} — dynamically import a
  *    plugin's backend module and call its `register()` export.
@@ -87,6 +87,8 @@ export interface PluginEntry {
    * files it will serve as executable JavaScript.
    */
   readonly validatedImports: string[];
+  /** Absent when the plugin has no usable `settingsSchema`. */
+  readonly settingsAudit?: SettingsAudit;
   registerRoutes?: (context: PluginRouteContext) => void | Promise<void>;
 }
 
@@ -115,23 +117,17 @@ export function isValidPluginName(name: unknown): name is string {
  */
 export class PluginLoader {
   readonly #plugins: Map<string, PluginEntry>;
-  readonly #settingsAudit: Map<string, SettingsAudit>;
-  readonly #schemaVersionWarned: Set<string>;
   readonly #hookDispatcher: HookDispatcher;
   readonly #dynamicVarProviders: Map<string, DynamicVarProvider>;
   readonly #getSettings: GetSettingsFn;
 
   constructor(
     plugins: Map<string, PluginEntry>,
-    settingsAudit: Map<string, SettingsAudit>,
-    schemaVersionWarned: Set<string>,
     hookDispatcher: HookDispatcher,
     dynamicVarProviders: Map<string, DynamicVarProvider>,
     getSettings: GetSettingsFn,
   ) {
     this.#plugins = plugins;
-    this.#settingsAudit = settingsAudit;
-    this.#schemaVersionWarned = schemaVersionWarned;
     this.#hookDispatcher = hookDispatcher;
     this.#dynamicVarProviders = dynamicVarProviders;
     this.#getSettings = getSettings;
@@ -139,9 +135,9 @@ export class PluginLoader {
 
   /**
    * Scan a directory for plugin subdirectories containing `plugin.json`.
-   * Invalid / non-conforming manifests are skipped with a warn log; valid
-   * plugins are inserted into `#plugins` and (if `settingsSchema` is
-   * present and passes audit) `#settingsAudit`.
+   * Invalid / non-conforming manifests are skipped with a warn log and leave
+   * a plugin of the same name as it was; valid plugins are inserted into
+   * `#plugins`.
    */
   async scanDir(dir: string, source: string): Promise<void> {
     let entries: Dirent[];
@@ -179,6 +175,9 @@ export class PluginLoader {
       const manifest = await parseManifestFile(pluginDir, manifestPath, entry.name, log);
       if (manifest === null) continue;
 
+      // Validate hooks declarations
+      if (!validateHookDeclarations(manifest)) continue;
+
       // Log override when external plugin replaces built-in
       if (this.#plugins.has(manifest.name)) {
         const existing = this.#plugins.get(manifest.name)!;
@@ -199,21 +198,15 @@ export class PluginLoader {
       const validatedActionButtons = validateActionButtons(manifest);
 
       // Validate settingsSchema if present
+      let settingsAudit: SettingsAudit | undefined;
       if (manifest.settingsSchema !== undefined) {
-        const audit = auditSettingsSchema(manifest, this.#schemaVersionWarned);
-        if (audit === null) {
+        settingsAudit = auditSettingsSchema(manifest) ?? undefined;
+        if (!settingsAudit) {
           // Audit rejected schema — strip it.
           (manifest as { settingsSchema?: unknown }).settingsSchema = undefined;
-        } else {
-          this.#settingsAudit.set(manifest.name, audit);
         }
       }
 
-      // Validate hooks declarations
-      if (!validateHookDeclarations(manifest)) {
-        continue;
-      }
-
       this.#plugins.set(manifest.name, {
         manifest,
         dir: pluginDir,
@@ -221,6 +214,7 @@ export class PluginLoader {
         validatedStyles,
         validatedImports,
         validatedActionButtons,
+        settingsAudit,
       });
     }
   }
diff --git a/writer/lib/plugin-manager.ts b/writer/lib/plugin-manager.ts
index 5167d62..65d5397 100644
--- a/writer/lib/plugin-manager.ts
+++ b/writer/lib/plugin-manager.ts
@@ -24,7 +24,6 @@ import type {
 } from "../types.ts";
 import { HookDispatcher } from "./hooks.ts";
 import { createLogger } from "./logger.ts";
-import { type SettingsAudit } from "./plugin-settings-audit.ts";
 import { PluginSettingsService } from "./plugin-settings.ts";
 import { validateDependsOnDAG } from "./plugin-depends-on-dag.ts";
 import {
@@ -53,8 +52,6 @@ export class PluginManager {
   #hookDispatcher: HookDispatcher;
   #playgroundDir: string;
   #plugins: Map<string, PluginEntry> = new Map();
-  #settingsAudit: Map<string, SettingsAudit> = new Map();
-  #schemaVersionWarned: Set<string> = new Set();
   #settings: PluginSettingsService;
   #dynamicVarProviders: Map<
     string,
@@ -79,11 +76,9 @@ export class PluginManager {
     this.#externalDir = externalDir || null;
     this.#hookDispatcher = hookDispatcher;
     this.#playgroundDir = playgroundDir;
-    this.#settings = new PluginSettingsService(this.#plugins, this.#settingsAudit, playgroundDir);
+    this.#settings = new PluginSettingsService(this.#plugins, playgroundDir);
     this.#loader = new PluginLoader(
       this.#plugins,
-      this.#settingsAudit,
-      this.#schemaVersionWarned,
       this.#hookDispatcher,
       this.#dynamicVarProviders,
       (name) => this.getPluginSettings(name),
@@ -97,6 +92,7 @@ export class PluginManager {
     // Ensure _plugins config directory exists
     await fs.mkdir(join(this.#playgroundDir, "_plugins"), {
       recursive: true,
+      mode: 0o775,
     });
 
     // Scan built-in plugins
diff --git a/writer/lib/plugin-settings-audit.ts b/writer/lib/plugin-settings-audit.ts
index 424db88..d9608f9 100644
--- a/writer/lib/plugin-settings-audit.ts
+++ b/writer/lib/plugin-settings-audit.ts
@@ -52,15 +52,8 @@ export interface SettingsAudit {
  *   - `null` if the schema is structurally invalid and SHALL be stripped.
  *   - `SettingsAudit` otherwise (with `versionMismatch` set when
  *     `x-schema-version` is declared but != 1).
- *
- * `schemaVersionWarned` is a caller-owned `Set` used to ensure the
- * "missing x-schema-version" warning logs at most once per plugin. The
- * function mutates the set when it emits the warning.
  */
-export function auditSettingsSchema(
-  manifest: PluginManifest,
-  schemaVersionWarned: Set<string>,
-): SettingsAudit | null {
+export function auditSettingsSchema(manifest: PluginManifest): SettingsAudit | null {
   const pluginName = manifest.name;
   const schema = manifest.settingsSchema;
   if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
@@ -85,12 +78,9 @@ export function auditSettingsSchema(
   let versionMismatch = false;
   const rawVer = (schema as Record<string, unknown>)["x-schema-version"];
   if (rawVer === undefined) {
-    if (!schemaVersionWarned.has(pluginName)) {
-      schemaVersionWarned.add(pluginName);
-      log.warn("Plugin settingsSchema missing x-schema-version — auto-migrating to 1", {
-        plugin: pluginName,
-      });
-    }
+    log.warn("Plugin settingsSchema missing x-schema-version — auto-migrating to 1", {
+      plugin: pluginName,
+    });
   } else if (rawVer !== 1) {
     versionMismatch = true;
     log.warn("Plugin settingsSchema declares unsupported x-schema-version — settings degraded", {
diff --git a/writer/lib/plugin-settings-helpers.ts b/writer/lib/plugin-settings-helpers.ts
index ae1125e..74854cb 100644
--- a/writer/lib/plugin-settings-helpers.ts
+++ b/writer/lib/plugin-settings-helpers.ts
@@ -15,9 +15,8 @@
 
 /**
  * Pure helpers extracted from {@link PluginSettingsService}. These have no
- * dependency on the live `#plugins` / `#settingsAudit` maps and no disk
- * I/O — the orchestrator snapshots its dependencies once and passes them
- * down. Kept here so the legacy-namespace and rename-migration rules can
+ * dependency on the live `#plugins` map and no disk I/O — the orchestrator
+ * snapshots its dependencies once and passes them down. Kept here so the legacy-namespace and rename-migration rules can
  * be reasoned about (and unit-tested) without spinning up the full
  * service.
  */
diff --git a/writer/lib/plugin-settings.ts b/writer/lib/plugin-settings.ts
index 01e1fdf..d3d42b6 100644
--- a/writer/lib/plugin-settings.ts
+++ b/writer/lib/plugin-settings.ts
@@ -27,10 +27,10 @@
  *    and `mergeXLegacy` helpers, shared by validate and the read path.
  *
  * Lifecycle: a single instance is created by `PluginManager` in its
- * constructor; it holds *references* to the live `#plugins` and
- * `#settingsAudit` maps owned by the manager so it always reads current
- * state without any sync step. The service performs no plugin loading
- * itself — it only consumes already-discovered entries.
+ * constructor; it holds a *reference* to the live `#plugins` map owned by
+ * the manager so it always reads current state without any sync step. The
+ * service performs no plugin loading itself — it only consumes
+ * already-discovered entries.
  */
 
 import fs from "node:fs/promises";
@@ -60,6 +60,8 @@ export type { ValidateAndPrepareResult };
  */
 export interface PluginSettingsEntry {
   readonly manifest: PluginManifest;
+  /** Absent when the plugin has no usable `settingsSchema`. */
+  readonly settingsAudit?: SettingsAudit;
 }
 
 export interface SettingsForResponse {
@@ -70,23 +72,16 @@ export interface SettingsForResponse {
 
 export class PluginSettingsService {
   readonly #plugins: ReadonlyMap<string, PluginSettingsEntry>;
-  readonly #settingsAudit: ReadonlyMap<string, SettingsAudit>;
   readonly #playgroundDir: string;
 
   /**
    * @param plugins        Live map of discovered plugins (read-only view).
-   * @param settingsAudit  Live audit map populated at load time.
    * @param playgroundDir  Absolute path to the playground directory. The
    *                       project root used for `format: "path"` resolution
    *                       is computed as `dirname(playgroundDir)`.
    */
-  constructor(
-    plugins: ReadonlyMap<string, PluginSettingsEntry>,
-    settingsAudit: ReadonlyMap<string, SettingsAudit>,
-    playgroundDir: string,
-  ) {
+  constructor(plugins: ReadonlyMap<string, PluginSettingsEntry>, playgroundDir: string) {
     this.#plugins = plugins;
-    this.#settingsAudit = settingsAudit;
     this.#playgroundDir = playgroundDir;
   }
 
@@ -118,7 +113,7 @@ export class PluginSettingsService {
     if (!entry) throw new Error(`Unknown plugin: ${name}`);
 
     const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
-    const audit = this.#settingsAudit.get(name);
+    const audit = entry.settingsAudit;
 
     if (audit?.versionMismatch) {
       return extractSchemaDefaults(schema);
@@ -146,7 +141,7 @@ export class PluginSettingsService {
   async getSettingsForResponse(name: string): Promise<SettingsForResponse> {
     const entry = this.#plugins.get(name);
     if (!entry) throw new Error(`Unknown plugin: ${name}`);
-    const audit = this.#settingsAudit.get(name);
+    const audit = entry.settingsAudit;
     const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
 
     if (audit?.versionMismatch) {
@@ -215,7 +210,7 @@ export class PluginSettingsService {
     const start = performance.now();
     const entry = this.#plugins.get(name);
     if (!entry) throw new Error(`Unknown plugin: ${name}`);
-    const audit = this.#settingsAudit.get(name);
+    const audit = entry.settingsAudit;
     const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
     const onDisk = await this.#readDiskConfig(name);
     return runValidateAndPrepare(body, {
@@ -238,7 +233,7 @@ export class PluginSettingsService {
     if (!entry) throw new Error(`Unknown plugin: ${name}`);
 
     const configDir = join(this.#playgroundDir, "_plugins", name);
-    await fs.mkdir(configDir, { recursive: true });
+    await fs.mkdir(configDir, { recursive: true, mode: 0o775 });
     const configPath = join(configDir, "config.json");
     await fs.writeFile(configPath, JSON.stringify(finalSettings, null, 2) + "\n");
     log.debug("Plugin settings saved", { plugin: name });
@@ -261,14 +256,14 @@ export class PluginSettingsService {
   getSchemaVersion(name: string): number | null {
     const entry = this.#plugins.get(name);
     if (!entry?.manifest.settingsSchema) return null;
-    const audit = this.#settingsAudit.get(name);
+    const audit = entry.settingsAudit;
     if (audit?.versionMismatch) return -1;
     return 1;
   }
 
   /** Returns true if the plugin's `x-schema-version` is unsupported. */
   isSchemaVersionMismatch(name: string): boolean {
-    return this.#settingsAudit.get(name)?.versionMismatch === true;
+    return this.#plugins.get(name)?.settingsAudit?.versionMismatch === true;
   }
 
   /** Returns the project root used for `format: "path"` resolution. */
diff --git a/writer/lib/plugin-strip-tags.ts b/writer/lib/plugin-strip-tags.ts
index 12a9490..059bd1b 100644
--- a/writer/lib/plugin-strip-tags.ts
+++ b/writer/lib/plugin-strip-tags.ts
@@ -61,6 +61,11 @@ function compileStripTagEntry(tag: unknown, pluginName: string): string | null {
   try {
     if (inner.length === 0) throw new Error("the pattern or the closing / is missing");
     if (!/^[ims]*$/.test(flags)) throw new Error("only the flags g, i, m and s are supported");
+    // Joined with the other entries, a number would mean another group. Escapes and classes are
+    // dropped first, because `\\1` and `[\1]` are no back-references.
+    if (/\\[1-9]/.test(inner.replace(/\\[^1-9]|\[(?:\\[\s\S]|[^\]\\])*\]/g, ""))) {
+      throw new Error("a back-reference needs a named group");
+    }
     // The other entries may have named groups, which make a `\k` without its group a syntax error.
     new RegExp(`(?<__probe>)|${inner}`, flags);
     return `(?${flags}:${inner})`;
````
