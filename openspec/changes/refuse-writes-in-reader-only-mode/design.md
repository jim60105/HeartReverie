# Design

## Context

- `createApp()` in `writer/app.ts` registers middleware and routes in order. In Hono, a middleware runs for every route that is registered after it, and a handler that answers ends the chain.
- Plugins register their routes last, usually below `/api/plugins/<name>/`, but the server cannot stop them from using another path.
- No `GET` route of the core changes data. `POST /api/templates/lint`, `POST /api/templates/preview` and `POST /api/stories/:series/:name/preview-prompt` only check and render.
- `WsConnection.onMessage()` handles seven message types after the login. `subscribe` reads files; the two `abort` types end a generation, of which there are none in this mode.
- The settings routes already answer 404 in this mode. Two existing tests and the spec `plugin-settings` expect it.
- Tests set the variable at run time, so the server has to read it for every request. `writer/lib/config.ts` reads the environment only once.
- Almost every place in the reader that writes shows the `detail` of a failed request. After `show-why-requests-fail`, only the form for a new story in `StorySelector.vue` does not.

## Goals / Non-Goals

**Goals:** nobody can change content or start a generation through the API of a reader-only server, and a route or a message type that is added later is refused without anyone thinking of it.

**Non-Goals:**

- Restricting what plugins do in `GET` routes, at the start of the server, or in hooks that the prompt preview runs. Plugins are trusted code. The documentation says so.
- Removing buttons in the reader. The buttons stay, and the message explains why they do nothing.
- Read access without a passphrase.
- Storing the reading progress. The plugin sends it with `PUT`; the request is refused, and the plugin ignores that. A position that was saved earlier is still restored; the documentation says so.
- Turning off the log files.

## Decisions

**One guard that refuses by default.** `readerOnlyGuard` runs after the passphrase check, so a client without the passphrase still gets 401, and for every path, so it covers plugin routes outside of `/api/`. Checks in every route could be forgotten in a new one.

**Allow by method and an exact list of paths.** The three `POST` routes are matched on `c.req.path`, which is also the text that the router matches. A path that the pattern does not match is refused, so a difference between the two can only refuse too much.

**The settings routes come before the guard.** This keeps their 404. A pattern for their paths in the guard would also let `POST` routes through that a plugin registers below its own `settings/`.

**Test the list of routes, not examples.** `app.routes` contains every registered route. The test sends a request to each one that is no `GET` and expects the set of allowed routes to be exactly the three. A new writing route needs no new test, and a new exception fails the test until someone adds it on purpose.

**The message for the user comes from the server, in Chinese.** The reader and the frontends of plugins show `detail` as it is. Translating the type `reader-only` in the reader would need a change in every place and would not reach plugins.

**Errors over the WebSocket have the shape that the sender waits for.** A message with a `correlationId` gets `plugin-action:error`, one with an `id` gets `chat:error`, and any other gets `error`. Without a matching answer the reader would wait for its timeout.

## Risks / Trade-offs

- [A `GET` route of a plugin changes data] → It is not refused. `docs/plugin-dev/api-routes.md` tells plugin authors not to do that.
- [A value such as `true` does not turn the mode on] → Only `1` does, as before. The documentation names the value.
- [The mode does not protect the files] → Other processes with access to the data directory can write. A read-only mount is a separate measure, and the built-in plugin for the reading progress creates its directory at the start.

## Human review

A person reviews these points; no requirement covers them:

- The message 「伺服器目前為唯讀模式，無法修改內容或產生新的文字」 in the chat input, in the editor of a chapter, in the prompt editor, in the lore editor, in the template editor (below its title for a refused save, 「此檔案唯讀，無法儲存」) and in the form for a new story.
- The section 「唯讀模式」 in `docs/reference/configuration.md` and the entries in `.env.example` and `AGENTS.md`.

## Changes during the implementation

The patches below are the plan. The commits differ from them in these points:

- The spec `websocket-connection` said that a message of an unknown type is always ignored. The delta now also modifies that requirement, so it does not contradict the new one.
- `POST /api/ws` without a passphrase gets 403 instead of 401, because the passphrase check lets that path through. No route answers it, so only the scenario names the exception.
- The test also covers other methods and other forms of a path, `HEAD`, the checks in both modes, and the values `0` and `true`.
- `.env.example` and `docs/reference/configuration.md` also name the log files and the plugin code that runs for previews.
- `docs/reference/api.md` mentions the 403, and `docs/reference/configuration.md` and `CHANGELOG.md` say what happens to the reading progress.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/StorySelector.test.ts b/reader-src/src/components/__tests__/StorySelector.test.ts
index 9c955c8..5ca68fc 100644
--- a/reader-src/src/components/__tests__/StorySelector.test.ts
+++ b/reader-src/src/components/__tests__/StorySelector.test.ts
@@ -74,6 +74,25 @@ describe("StorySelector", () => {
     expect(navigateToStoryMock).toHaveBeenCalledWith("alpha", "new-story");
   });
 
+  it("shows why a story was not created", async () => {
+    createStoryMock.mockRejectedValueOnce(new Error("read-only server"));
+    selectedSeriesRef.value = "alpha";
+    const wrapper = mount(StorySelector);
+    await flushPromises();
+    await wrapper.get("input[type='text']").setValue("new-story");
+    const create = wrapper.findAll("button").find((b) => b.text().includes("建立"))!;
+    await create.trigger("click");
+    await flushPromises();
+    expect(wrapper.get("[role='alert']").text()).toContain("read-only server");
+    expect(navigateToStoryMock).not.toHaveBeenCalled();
+    expect((wrapper.get("input[type='text']").element as HTMLInputElement).value).toBe("new-story");
+
+    await create.trigger("click");
+    await flushPromises();
+    expect(wrapper.find("[role='alert']").exists()).toBe(false);
+    expect(navigateToStoryMock).toHaveBeenCalledWith("alpha", "new-story");
+  });
+
   it("loads selected story and skips load when selection is incomplete", async () => {
     const wrapper = mount(StorySelector);
     await wrapper.findAll(".action-btn")[1]!.trigger("click");
diff --git a/tests/writer/routes/reader_only_test.ts b/tests/writer/routes/reader_only_test.ts
new file mode 100644
index 0000000..82254f1
--- /dev/null
+++ b/tests/writer/routes/reader_only_test.ts
@@ -0,0 +1,204 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import fs from "node:fs/promises";
+import { join } from "node:path";
+import process from "node:process";
+import { assert, assertEquals } from "@std/assert";
+import type { WSContext } from "@hono/hono/ws";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { createApp } from "../../../writer/app.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
+import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+import { readerOnlyProblem } from "../../../writer/lib/reader-only.ts";
+import { WsConnection } from "../../../writer/routes/ws-connection.ts";
+import type { AppConfig, AppDeps, PluginRouteContext } from "../../../writer/types.ts";
+
+/** The `POST` routes that reader-only mode allows. A new entry must not change any data. */
+const CHECKS = new Set([
+  "/api/templates/lint",
+  "/api/templates/preview",
+  "/api/stories/:series/:name/preview-prompt",
+]);
+
+/** Runs `use` with the environment of reader-only mode, or with the default one. */
+async function withMode(readerOnly: boolean, use: () => Promise<void>): Promise<void> {
+  const previous = { ...process.env };
+  process.env.PASSPHRASE = "test-pass";
+  delete process.env.HEARTREVERIE_READER_ONLY;
+  if (readerOnly) process.env.HEARTREVERIE_READER_ONLY = "1";
+  try {
+    await use();
+  } finally {
+    for (const name of ["PASSPHRASE", "HEARTREVERIE_READER_ONLY"]) {
+      if (previous[name] === undefined) delete process.env[name];
+      else process.env[name] = previous[name];
+    }
+  }
+}
+
+function makeDeps(root: string): AppDeps {
+  return {
+    config: {
+      PLAYGROUND_DIR: root,
+      READER_DIR: root,
+      ROOT_DIR: root,
+      PROMPT_FILE: join(root, "system.md"),
+    } as unknown as AppConfig,
+    safePath: createSafePath(root),
+    hookDispatcher: new HookDispatcher(),
+    verifyPassphrase,
+    pluginManager: {
+      getPlugins: () => [],
+      getBuiltinDir: () => root,
+      hasPlugin: () => true,
+      hasSettingsSchema: () => false,
+      getCombinedStripTagPatterns: () => null,
+      getPluginRouteRegistrars: () => [
+        {
+          name: "demo",
+          dir: root,
+          registerRoutes: ({ app, basePath }: PluginRouteContext) => {
+            app.get(`${basePath}/items`, (c) => c.text("items"));
+            app.post(`${basePath}/items`, (c) => c.text("written"));
+            app.post(`${basePath}/settings/items`, (c) => c.text("written"));
+            app.delete("/demo/items", (c) => c.text("written"));
+          },
+        },
+      ],
+    } as unknown as PluginManager,
+  } as unknown as AppDeps;
+}
+
+async function request(app: ReturnType<typeof createApp>, method: string, path: string) {
+  const headers = { "X-Passphrase": "test-pass", "Content-Type": "application/json" };
+  const body = method === "GET" ? undefined : "{}";
+  const res = await app.request(path, { method, headers, body });
+  const problem = (await res
+    .clone()
+    .json()
+    .catch(() => null)) as { type?: string } | null;
+  return { status: res.status, refused: res.status === 403 && problem?.type === "reader-only" };
+}
+
+test("reader-only mode over HTTP", async (t) => {
+  const root = await makeTempDir({ prefix: "reader-only-" });
+  await fs.mkdir(join(root, "s", "n"), { recursive: true });
+  await fs.writeFile(join(root, "s", "n", "001.md"), "one");
+  const app = createApp(makeDeps(root));
+  const writes = app.routes
+    .filter(({ method }) => method !== "GET" && method !== "ALL")
+    .map(({ method, path }) => ({
+      method,
+      route: path,
+      path: path.replace(/:path\{[^}]*\}/, "a.md").replace(/:\w+/g, "1"),
+    }));
+
+  await t.step("refuses every route that is not listed as a check", () =>
+    withMode(true, async () => {
+      const allowed = new Set<string>();
+      for (const { method, route, path } of writes) {
+        const { status, refused } = await request(app, method, path);
+        if (/^\/api\/plugins\/:name\/settings/.test(route)) {
+          assertEquals(status, 404, `${method} ${route}`);
+        } else if (!refused) {
+          assertEquals(method, "POST", route);
+          allowed.add(route);
+        }
+      }
+      assertEquals(allowed, CHECKS);
+      // Nothing answers this method, and it is refused all the same.
+      assert((await request(app, "PATCH", "/api/stories/s/n")).refused);
+      assertEquals(await fs.readdir(join(root, "s", "n")), ["001.md"]);
+      assertEquals(await fs.readdir(root), ["s"]);
+    }),
+  );
+
+  await t.step("still reads, and still asks for the passphrase first", () =>
+    withMode(true, async () => {
+      for (const path of [
+        "/api/auth/verify",
+        "/api/stories",
+        "/api/stories/s/n/chapters",
+        "/api/stories/s/n/export",
+        "/api/plugins/demo/items",
+      ]) {
+        assertEquals((await request(app, "GET", path)).status, 200, path);
+      }
+      const res = await app.request("/api/stories/s/n/init", { method: "POST" });
+      assertEquals(res.status, 401);
+    }),
+  );
+
+  await t.step("refuses nothing without the variable", () =>
+    withMode(false, async () => {
+      for (const { method, route, path } of writes) {
+        // The two chat routes and the plugin action need more dependencies than this test has.
+        if (/\/(?:chat|run-prompt)/.test(route)) continue;
+        assertEquals((await request(app, method, path)).refused, false, `${method} ${route}`);
+      }
+    }),
+  );
+});
+
+test("reader-only mode over the WebSocket", async (t) => {
+  /** Sends a message with these fields and returns the answers. */
+  const exchange = async (message: Record<string, unknown>) => {
+    const conn = new WsConnection({ safePath: createSafePath("/nonexistent") } as AppDeps);
+    const answers: Record<string, unknown>[] = [];
+    const ws = {
+      readyState: 1,
+      send: (data: string) => answers.push(JSON.parse(data)),
+      close: () => {},
+    } as unknown as WSContext;
+    const send = (data: unknown) =>
+      conn.onMessage(ws, new MessageEvent("message", { data: JSON.stringify(data) }));
+    try {
+      await send({ type: "auth", passphrase: "test-pass" });
+      assertEquals(answers.splice(0), [{ type: "auth:ok" }]);
+      await send(message);
+      return answers;
+    } finally {
+      conn.dispose();
+    }
+  };
+
+  for (const type of ["chat:send", "chat:resend", "chat:continue"]) {
+    await t.step(`refuses ${type}`, () =>
+      withMode(true, async () => {
+        const answers = await exchange({ type, id: "1", series: "s", story: "n", message: "m" });
+        assertEquals(answers, [
+          { type: "chat:error", id: "1", detail: readerOnlyProblem().detail },
+        ]);
+      }),
+    );
+  }
+
+  await t.step("refuses plugin-action:run", () =>
+    withMode(true, async () => {
+      const message = { type: "plugin-action:run", correlationId: "1", pluginName: "demo" };
+      assertEquals(await exchange(message), [
+        { type: "plugin-action:error", correlationId: "1", problem: readerOnlyProblem() },
+      ]);
+    }),
+  );
+
+  await t.step("refuses a type that it does not know", () =>
+    withMode(true, async () => {
+      assertEquals(await exchange({ type: "future:write" }), [
+        { type: "error", detail: readerOnlyProblem().detail },
+      ]);
+    }),
+  );
+
+  for (const type of ["subscribe", "chat:abort", "plugin-action:abort"]) {
+    await t.step(`answers ${type} as usual`, async () => {
+      const message = { type, id: "1", correlationId: "1", series: "s", story: "n" };
+      let usual: unknown;
+      await withMode(false, async () => {
+        usual = await exchange(message);
+      });
+      await withMode(true, async () => assertEquals(await exchange(message), usual));
+    });
+  }
+});
````

### Patch: code

````diff
diff --git a/reader-src/src/components/StorySelector.vue b/reader-src/src/components/StorySelector.vue
index bbad003..2f52664 100644
--- a/reader-src/src/components/StorySelector.vue
+++ b/reader-src/src/components/StorySelector.vue
@@ -22,6 +22,7 @@ const { loadFromBackend } = useChapterNav();
 
 const newStoryName = ref("");
 const isOpen = ref(false);
+const createError = ref("");
 const exportError = ref("");
 const exportingFormat = ref<ExportFormat | "">("");
 
@@ -38,7 +39,13 @@ async function handleCreate() {
   const name = newStoryName.value.trim();
   if (!series || !name) return;
 
-  await createStory(series, name);
+  createError.value = "";
+  try {
+    await createStory(series, name);
+  } catch (err: unknown) {
+    createError.value = err instanceof Error ? err.message : String(err);
+    return;
+  }
   selectedStory.value = name;
   newStoryName.value = "";
   const onReading = isReadingRoute(route.path);
@@ -122,6 +129,10 @@ async function handleExport(format: ExportFormat) {
           </button>
         </div>
 
+        <p v-if="createError" class="selector-error" role="alert">
+          建立故事失敗：{{ createError }}
+        </p>
+
         <label class="field-label export-label">匯出</label>
         <div class="selector-actions export-actions">
           <button
@@ -149,7 +160,7 @@ async function handleExport(format: ExportFormat) {
             TXT
           </button>
         </div>
-        <p v-if="exportError" class="export-error" role="alert">
+        <p v-if="exportError" class="selector-error" role="alert">
           匯出失敗：{{ exportError }}
         </p>
       </div>
@@ -241,7 +252,7 @@ async function handleExport(format: ExportFormat) {
   cursor: not-allowed;
 }
 
-.export-error {
+.selector-error {
   color: #ffb3c1;
   font-size: 0.75rem;
   margin: 4px 0 0;
diff --git a/writer/app.ts b/writer/app.ts
index 46c9074..be389a6 100644
--- a/writer/app.ts
+++ b/writer/app.ts
@@ -22,6 +22,7 @@ import { secureHeaders } from "@hono/hono/secure-headers";
 import { bodyLimit } from "@hono/hono/body-limit";
 import { serveStatic } from "./runtime/http.ts";
 import { createLogger } from "./lib/logger.ts";
+import { readerOnlyGuard } from "./lib/reader-only.ts";
 import { registerAuthRoutes } from "./routes/auth.ts";
 import { registerStoriesRoutes } from "./routes/stories.ts";
 import { registerChapterRoutes } from "./routes/chapters.ts";
@@ -161,6 +162,11 @@ export function createApp(deps: AppDeps): Hono {
     return deps.verifyPassphrase(c, next);
   });
 
+  // In reader-only mode, the settings routes answer 404, so they come before the guard. The guard
+  // covers every route below, also those that plugins register, inside and outside of /api/.
+  registerPluginSettingsRoutes(app, deps);
+  app.use("*", readerOnlyGuard);
+
   // Routes
   registerAuthRoutes(app);
   registerStoriesRoutes(app, deps);
@@ -173,7 +179,6 @@ export function createApp(deps: AppDeps): Hono {
   registerLlmDefaultsRoutes(app, deps);
   registerPluginRoutes(app, deps);
   registerPluginIntrospectRoutes(app, deps);
-  registerPluginSettingsRoutes(app, deps);
   registerPluginActionRoutes(app, deps);
   registerPromptRoutes(app, deps);
   registerTemplateRoutes(app, deps);
diff --git a/writer/lib/reader-only.ts b/writer/lib/reader-only.ts
new file mode 100644
index 0000000..9526556
--- /dev/null
+++ b/writer/lib/reader-only.ts
@@ -0,0 +1,63 @@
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
+ * Reader-only mode (`HEARTREVERIE_READER_ONLY=1`): the server changes no story
+ * data, settings, templates or lore, and starts no generation or plugin
+ * action. Everything that is not listed here as harmless is refused, so a new
+ * route or message type is refused as well.
+ */
+
+import process from "node:process";
+import { problemJson } from "./errors.ts";
+import type { Context, Next } from "@hono/hono";
+import type { ProblemDetail } from "../types.ts";
+
+/** Paths of the `POST` routes that only check or render something. */
+const CHECK_PATHS =
+  /^\/api\/(?:templates\/(?:lint|preview)|stories\/[^/]+\/[^/]+\/preview-prompt)$/;
+
+/** WebSocket messages that only read, or that end something. */
+const READING_MESSAGES: ReadonlySet<unknown> = new Set([
+  "subscribe",
+  "chat:abort",
+  "plugin-action:abort",
+]);
+
+/** Whether the server runs in reader-only mode. */
+export function isReaderOnly(): boolean {
+  return process.env.HEARTREVERIE_READER_ONLY === "1";
+}
+
+/** The answer to a refused operation. The reader shows its `detail` to the user. */
+export function readerOnlyProblem(): ProblemDetail {
+  return problemJson("Forbidden", 403, "伺服器目前為唯讀模式，無法修改內容或產生新的文字", {
+    type: "reader-only",
+  });
+}
+
+/** Whether a WebSocket message of this type is refused now. */
+export function refusesMessage(type: unknown): boolean {
+  return isReaderOnly() && !READING_MESSAGES.has(type);
+}
+
+/** Middleware that refuses every request of reader-only mode except reading and checks. */
+export async function readerOnlyGuard(c: Context, next: Next): Promise<Response | void> {
+  const { method, path } = c.req;
+  const allowed =
+    method === "GET" || method === "HEAD" || (method === "POST" && CHECK_PATHS.test(path));
+  if (isReaderOnly() && !allowed) return c.json(readerOnlyProblem(), 403);
+  await next();
+}
diff --git a/writer/routes/plugin-settings.ts b/writer/routes/plugin-settings.ts
index 0947236..0ea6caa 100644
--- a/writer/routes/plugin-settings.ts
+++ b/writer/routes/plugin-settings.ts
@@ -13,22 +13,18 @@
 // You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
 // along with this program.  If not, see <https://www.gnu.org/licenses/>.
 
-import process from "node:process";
 import { errorMessage, problemJson } from "../lib/errors.ts";
 import type { Context, Hono } from "@hono/hono";
 import type { AppDeps } from "../types.ts";
 import { createLogger } from "../lib/logger.ts";
 import { getHardcodedPathRoots } from "../lib/path-allowlist.ts";
 import { PluginSettingsUnreadableError } from "../lib/plugin-settings.ts";
+import { isReaderOnly } from "../lib/reader-only.ts";
 
 const log = createLogger("plugin");
 
 const SUPPORTED_FORMATS = ["path", "color", "url", "email", "uuid"];
 
-function isReaderOnly(): boolean {
-  return process.env.HEARTREVERIE_READER_ONLY === "1";
-}
-
 /**
  * Per-request guard: settings routes are writer-mode-only. In reader-only
  * deployments, every settings endpoint SHALL respond `404` regardless of
diff --git a/writer/routes/ws-connection.ts b/writer/routes/ws-connection.ts
index 38b96d8..8d5993a 100644
--- a/writer/routes/ws-connection.ts
+++ b/writer/routes/ws-connection.ts
@@ -16,6 +16,7 @@
 import type { WSContext } from "@hono/hono/ws";
 import type { AppDeps, WsServerMessage } from "../types.ts";
 import { createLogger } from "../lib/logger.ts";
+import { readerOnlyProblem, refusesMessage } from "../lib/reader-only.ts";
 import {
   getAuthDeadlineMs,
   IDLE_TIMEOUT_MS,
@@ -176,6 +177,18 @@ export class WsConnection {
     this.#generations.clear();
   }
 
+  /** Refuse a message in reader-only mode, with the error that its sender waits for. */
+  #refuse(ws: WSContext, { id, correlationId }: Record<string, unknown>): void {
+    const problem = readerOnlyProblem();
+    if (typeof correlationId === "string") {
+      this.wsSend(ws, { type: "plugin-action:error", correlationId, problem });
+    } else if (typeof id === "string") {
+      this.wsSend(ws, { type: "chat:error", id, detail: problem.detail });
+    } else {
+      this.wsSend(ws, { type: "error", detail: problem.detail });
+    }
+  }
+
   /** Dispatch an incoming WebSocket message: auth gate, then by type. */
   async onMessage(ws: WSContext, evt: MessageEvent): Promise<void> {
     if (this.#disposed) return;
@@ -257,6 +270,11 @@ export class WsConnection {
 
     log.debug("WebSocket message received", { event: "message", messageType: type as string });
 
+    if (refusesMessage(type)) {
+      this.#refuse(ws, msg);
+      return;
+    }
+
     // Dispatch authenticated messages by type
     switch (type) {
       case "subscribe":
diff --git a/writer/server.ts b/writer/server.ts
index be9c692..371ea91 100644
--- a/writer/server.ts
+++ b/writer/server.ts
@@ -25,6 +25,7 @@ import { createSafePath, verifyPassphrase } from "./lib/middleware.ts";
 import { createTemplateEngine } from "./lib/template.ts";
 import { createStoryEngine } from "./lib/story.ts";
 import { recoverAllSetAside } from "./lib/chapter-set-aside.ts";
+import { isReaderOnly } from "./lib/reader-only.ts";
 import { loadThemes } from "./lib/themes.ts";
 import { createApp, initPluginRoutes, registerSpaFallback } from "./app.ts";
 import { serveHttp } from "./runtime/http.ts";
@@ -63,7 +64,7 @@ await pluginManager.init();
 
 // ── Interrupted resends ─────────────────────────────────────────
 // A reader-only server may share the playground with a writer that is generating right now.
-if (process.env.HEARTREVERIE_READER_ONLY !== "1") {
+if (!isReaderOnly()) {
   await recoverAllSetAside(config.PLAYGROUND_DIR);
 }
 
````

### Patch: docs

````diff
diff --git a/.env.example b/.env.example
index 592e405..1767651 100644
--- a/.env.example
+++ b/.env.example
@@ -66,6 +66,13 @@ LLM_API_KEY=your-api-key-here
 # While it is unset or empty, the server refuses all other API requests (503).
 PASSPHRASE=your-passphrase-here
 
+# Set to 1 to let the server only read (default: unset). It then refuses every
+# request that changes stories, settings, templates or lore, or that starts a
+# generation or a plugin action. Reading, exporting, the prompt preview and the
+# template check keep working. Plugins are still loaded: their GET routes and
+# the code that they run at startup are not restricted.
+# HEARTREVERIE_READER_ONLY=1
+
 # ── Themes ───────────────────────────────────────────────────────
 
 # Directory containing .toml theme files (default: ./themes/)
diff --git a/AGENTS.md b/AGENTS.md
index a1706e2..e76cdd3 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -186,6 +186,7 @@ HeartReverie speaks plain HTTP only. For production, terminate TLS at an upstrea
 |----------|----------|---------|-------------|
 | `LLM_API_KEY` | No | — | LLM provider API key (stored in `.env`); omit for keyless local/private providers (Ollama, vLLM, LM Studio) |
 | `PASSPHRASE` | Yes | — | API authentication passphrase (stored in `.env`) |
+| `HEARTREVERIE_READER_ONLY` | No | — | `1` starts the server in reader-only mode: one guard in `writer/lib/reader-only.ts` refuses every HTTP request except `GET`, `HEAD` and a short list of checks, and every WebSocket message except subscribing and aborting. A new route that only checks something has to be added to that list |
 | `PORT` | No | `8080` | Server listen port |
 | `LLM_MODEL` | No | `deepseek/deepseek-v4-pro` | LLM model identifier |
 | `LLM_API_BASE_URL` | No | `https://openrouter.ai/api/v1` | OpenAI-SDK-style API base URL. The engine appends the transport path (`/responses` or `/chat/completions`); values that are not absolute http(s) URLs, contain a query/fragment, or already name an endpoint fail startup. |
diff --git a/docs/plugin-dev/api-routes.md b/docs/plugin-dev/api-routes.md
index 94ed99f..4950454 100644
--- a/docs/plugin-dev/api-routes.md
+++ b/docs/plugin-dev/api-routes.md
@@ -59,4 +59,5 @@ export async function registerRoutes(ctx: PluginRouteContext): Promise<void> {
 - 路由只能掛載於自家 `basePath` 之下；註冊在 `basePath` 之外的 path 雖然技術上可達，但會遭路徑檢查或前端 `/plugins/...` 命名空間阻擋。Plugin 應永遠以 `${basePath}/...` 為前綴。
 - 所有 `/api/plugins/:name/*` 路徑共用全域 passphrase 認證——plugin 不需自行驗證 passphrase。
 - `registerRoutes` 拋出例外或回傳的 `Promise` 被 reject 時，系統會記錄錯誤與 plugin 目錄，並停用該 plugin 的所有自訂路由（一律回應 404），包含失敗前已註冊的路由。Hook、設定頁與其他 plugin 不受影響，伺服器仍會啟動。
+- 伺服器處於唯讀模式（`HEARTREVERIE_READER_ONLY=1`）時，系統只會放行 plugin 的 `GET` 與 `HEAD` 請求，其他請求在到達 plugin 之前就會回應 403。因此 `GET` 路由不應修改資料或觸發生成。
 - 路由命名建議冪等的 REST 風格（`proxy/...`、`generate`、`status` 等），避免與既有 `settings`／`settings-schema`／`run-prompt` 等系統路徑衝突。
diff --git a/docs/plugin-dev/settings.md b/docs/plugin-dev/settings.md
index 21337c1..3c348bd 100644
--- a/docs/plugin-dev/settings.md
+++ b/docs/plugin-dev/settings.md
@@ -147,7 +147,7 @@
 | `POST /api/plugins/:name/settings/set-aside` | 將無法讀取的 `config.json` 改名，之後改用預設值。回傳 `{ backup: string \| null }`，檔案可以讀取或不存在時為 `null` |
 | `GET /api/plugins/:name/settings/schema-meta` | 回傳 `{ schemaVersion, pathRoots, formats }` |
 
-所有端點皆受 passphrase middleware 保護；reader-only 部署（`HEARTREVERIE_READER_ONLY=1`）時全部回 404。
+所有端點皆受 passphrase middleware 保護；唯讀模式（`HEARTREVERIE_READER_ONLY=1`）下全部回 404。
 
 ### 無法讀取的 `config.json`
 
diff --git a/docs/reference/api.md b/docs/reference/api.md
index f2dd89f..975796b 100644
--- a/docs/reference/api.md
+++ b/docs/reference/api.md
@@ -103,8 +103,8 @@ PUT 請求主體格式與單一篇章回應格式相同。建立新篇章回傳
 
 | Method | Path | 說明 |
 |--------|------|------|
-| GET | `/api/themes` | 列出 `THEME_DIR` 內所有主題 |
-| GET | `/api/themes/:id` | 取得單一主題 TOML 內容 |
+| GET | `/api/themes` | 列出 `THEME_DIR` 內所有主題（不需驗證） |
+| GET | `/api/themes/:id` | 取得單一主題 TOML 內容（不需驗證） |
 
 ## 認證與健康檢查
 
diff --git a/docs/reference/configuration.md b/docs/reference/configuration.md
index 0395c78..0509ce3 100644
--- a/docs/reference/configuration.md
+++ b/docs/reference/configuration.md
@@ -36,6 +36,7 @@
 | 變數 | 預設值 | 說明 |
 |------|--------|------|
 | `PORT` | `8080` | 監聽埠號 |
+| `HEARTREVERIE_READER_ONLY` | — | 設為 `1` 時伺服器進入唯讀模式：拒絕修改故事、設定、模板與典籍，也不執行生成與外掛動作；閱讀、匯出、提示詞預覽與模板檢查仍可使用 |
 | `PLUGIN_DIR` | — | 外部外掛目錄（絕對路徑） |
 | `PLAYGROUND_DIR` | `./playground` | 故事資料根目錄 |
 | `READER_DIR` | `./reader-dist` | 前端靜態檔案根目錄 |
@@ -45,6 +46,12 @@
 | `LLM_LOG_FILE` | `playground/_logs/llm.jsonl` | LLM 互動日誌檔案路徑 |
 | `PROMPT_FILE` | `playground/_prompts/system.md` | 自訂提示詞模板檔案路徑 |
 
+### 唯讀模式
+
+`HEARTREVERIE_READER_ONLY=1` 適合只提供閱讀的部署。伺服器只接受 `GET` 與 `HEAD` 請求、提示詞預覽，以及模板的檢查與預覽，其他請求一律回應 403，外掛註冊的路由也一樣。WebSocket 只接受訂閱與中止。外掛設定的端點回應 404。讀者仍須輸入通關密語，操作遭拒時頁面會顯示原因。
+
+外掛仍會載入。唯讀模式不限制外掛的 `GET` 路由、啟動時執行的程式碼，以及預覽提示詞時執行的 hook，請只安裝信任的外掛。內建的閱讀進度外掛在這個模式下無法把進度儲存到伺服器。
+
 ## 主題系統
 
 HeartReverie 支援透過 TOML 檔案自訂主題。主題檔案放在 `THEME_DIR` 指定的目錄下（預設 `./themes/`），內建三套主題分別是浮心夜夢（default）、晴書紙本（light）、月硯墨靜（dark）。
diff --git a/docs/self-host/configuration.md b/docs/self-host/configuration.md
index 9a15aa7..ff0bf43 100644
--- a/docs/self-host/configuration.md
+++ b/docs/self-host/configuration.md
@@ -55,6 +55,10 @@ podman run -d --name heartreverie \
 
 外掛探索與載入順序、安全約束請見[外掛開發者 → 外部外掛][external-plugins]。
 
+## 唯讀模式
+
+設定 `HEARTREVERIE_READER_ONLY=1` 後，伺服器只提供閱讀、匯出與檢查，拒絕修改內容與生成。詳細範圍請見[設定字典 → 唯讀模式][reader-only]。
+
 ## 日誌
 
 | 變數 | 預設值 | 說明 |
@@ -66,4 +70,5 @@ podman run -d --name heartreverie \
 [project]: https://github.com/jim60105/HeartReverie
 [reference]: ../reference/configuration.md
 [hrp]: https://gitgud.io/jim60105/HeartReverie_Plugins
+[reader-only]: ../reference/configuration.md?id=唯讀模式
 [external-plugins]: ../plugin-dev/external-plugins.md
````
