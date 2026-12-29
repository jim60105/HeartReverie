# Design

## Context

- The middleware in `createApp()` compares the path with `/api/themes`, the prefix `/api/themes/` and `/api/ws`, without looking at the method.
- `GET` and `PUT /api/:series/:name/config` (`writer/routes/story-config.ts`) are the only core routes whose first segment below `/api/` is a parameter. A path such as `/api/themes/<story>/config` therefore reaches them.
- `reader-src/src/composables/useTheme.ts` reads the themes before the user has entered the passphrase, so the two `GET` routes have to stay public.
- `/api/ws` is registered before the rate limiters and the check. The exemption in the check only matters for a request that is no WebSocket upgrade; `tests/writer/routes/ws_test.ts` expects 404 for it.

## Goals / Non-Goals

**Goals:** a request is public only when one of the two theme routes answers it.

**Non-Goals:**

- The static mounts `/assets/*`, `/plugins/*`, `/js/utils.js` and the reader itself. They are outside `/api/`, serve only files that a manifest or the build names, and have to load before the user can enter the passphrase.
- Reserving `themes` as the name of a series. With a passphrase such a series works like any other.
- Public routes of plugins. All of them stay behind the check.

## Decisions

**Register the public routes before the check.** In Hono, a handler that answers ends the chain, so the middleware after it does not run. What the two routes do not match, by method, trailing slash, number of segments or encoding, falls through to the check. The alternative, a regular expression in the middleware, has to repeat the matching of the router and its decoding of the path, and the two could differ again.

**Keep the exact comparison for `/api/ws`.** It exempts one path without a parameter, and no other route matches it.

The theme routes stay after the global rate limiter and count for it as before.

## Risks / Trade-offs

- [A later change registers a protected route above the check] → The comment in the code says what the position means, and `AGENTS.md` names the public routes.
- `HEAD` requests are answered like `GET`, because Hono dispatches them to the `GET` route. They return only headers.

### Patch: tests

````diff
diff --git a/tests/writer/routes/themes_test.ts b/tests/writer/routes/themes_test.ts
index 0622188..ea2b950 100644
--- a/tests/writer/routes/themes_test.ts
+++ b/tests/writer/routes/themes_test.ts
@@ -14,6 +14,7 @@
 // along with this program.  If not, see <https://www.gnu.org/licenses/>.
 
 import fs from "node:fs/promises";
+import process from "node:process";
 import { assert, assertEquals } from "@std/assert";
 import { makeTempDir, test } from "../../_support/harness.ts";
 import { createApp } from "../../../writer/app.ts";
@@ -24,7 +25,7 @@ import type { Hono } from "@hono/hono";
 import type { AppConfig, AppDeps, BuildPromptResult } from "../../../writer/types.ts";
 import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
 
-async function createTestApp(): Promise<Hono> {
+async function createTestApp(playgroundDir = "/nonexistent-playground"): Promise<Hono> {
   const tmpDir = await makeTempDir();
   const defaultToml = `
 id = "default"
@@ -53,10 +54,10 @@ text-main = "#333"
     config: {
       THEME_DIR: tmpDir,
       READER_DIR: "/nonexistent-reader",
-      PLAYGROUND_DIR: "/nonexistent-playground",
+      PLAYGROUND_DIR: playgroundDir,
       ROOT_DIR: "/nonexistent-root",
     } as unknown as AppConfig,
-    safePath: createSafePath("/nonexistent-playground"),
+    safePath: createSafePath(playgroundDir),
     pluginManager: {
       getPlugins: () => [],
       getParameters: () => [],
@@ -140,3 +141,43 @@ test({
     assertEquals(res.status, 200);
   },
 });
+
+test({
+  name: "themes route: only the two theme routes answer without a passphrase",
+  fn: async () => {
+    const playgroundDir = await makeTempDir();
+    await fs.mkdir(`${playgroundDir}/themes/story`, { recursive: true });
+    const app = await createTestApp(playgroundDir);
+    const status = async (method: string, path: string, headers = {}) =>
+      (await app.fetch(new Request(`http://localhost${path}`, { method, headers }))).status;
+    const previous = process.env.PASSPHRASE;
+    process.env.PASSPHRASE = "test-pass";
+    try {
+      for (const method of ["GET", "HEAD"]) {
+        assertEquals(await status(method, "/api/themes"), 200, method);
+        assertEquals(await status(method, "/api/themes/light"), 200, method);
+      }
+
+      const protectedRequests = [
+        ["GET", "/api/themes/story/config"],
+        ["HEAD", "/api/themes/story/config"],
+        ["PUT", "/api/themes/story/config"],
+        ["GET", "/api/%74hemes/story/config"],
+        ["GET", "/api/themes/"],
+        ["GET", "/api/themes/light/"],
+        ["POST", "/api/themes"],
+        ["DELETE", "/api/themes/light"],
+      ] as const;
+      for (const [method, path] of protectedRequests) {
+        assertEquals(await status(method, path), 401, `${method} ${path}`);
+      }
+
+      // With the passphrase, the story route answers for a series with this name.
+      const headers = { "X-Passphrase": "test-pass" };
+      assertEquals(await status("GET", "/api/themes/story/config", headers), 200);
+    } finally {
+      if (previous === undefined) delete process.env.PASSPHRASE;
+      else process.env.PASSPHRASE = previous;
+    }
+  },
+});
````

### Patch: code

````diff
diff --git a/writer/app.ts b/writer/app.ts
index 9237e90..5a5230d 100644
--- a/writer/app.ts
+++ b/writer/app.ts
@@ -149,17 +149,19 @@ export function createApp(deps: AppDeps): Hono {
     rateLimiter({ windowMs: 60_000, limit: 60 }),
   );
 
-  // Auth middleware for API routes (skip public endpoints and WebSocket upgrade)
+  // Public routes. Like the WebSocket route, they are registered before the passphrase check, so
+  // the check needs no list of their paths: whatever they do not answer has to pass it.
+  registerThemeRoutes(app, deps);
+
+  // Passphrase check for every other API route. A request that opens a WebSocket never gets here;
+  // the exception keeps the answer to other requests for that path.
   app.use("/api/*", async (c, next) => {
-    const pathname = new URL(c.req.url).pathname;
-    if (pathname === "/api/themes" || pathname.startsWith("/api/themes/") || pathname === "/api/ws")
-      return next();
+    if (new URL(c.req.url).pathname === "/api/ws") return next();
     return deps.verifyPassphrase(c, next);
   });
 
   // Routes
   registerAuthRoutes(app);
-  registerThemeRoutes(app, deps);
   registerStoriesRoutes(app, deps);
   registerLoreRoutes(app, deps);
   registerChapterRoutes(app, deps);
````

### Patch: docs

````diff
diff --git a/AGENTS.md b/AGENTS.md
index 349e853..52ecb08 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -448,7 +448,7 @@ Key files:
 
 ### Security Patterns
 
-- **Authentication**: Passphrase via `X-Passphrase` header (HTTP) or first-message auth (WebSocket), timing-safe comparison (`timingSafeEqual` from `node:crypto`)
+- **Authentication**: Passphrase via `X-Passphrase` header (HTTP) or first-message auth (WebSocket), timing-safe comparison (`timingSafeEqual` from `node:crypto`). Below `/api/`, only `GET /api/themes`, `GET /api/themes/:id` and the WebSocket endpoint answer without the header; a public route is registered before the check in `writer/app.ts`
 - **Rate limiting**: Global 300 req/min, auth 30 req/min, chat 30 req/min, preview-prompt 60 req/min (WebSocket bypasses rate limiting)
 - **Path traversal prevention**: `isValidParam()`, `safePath()`, `isPathContained()`, `isValidPluginName()` — all enforce directory boundaries
 - **SSTI prevention**: `validateTemplate()` whitelist-only parser for user-submitted Vento templates — blocks function calls, property access, `process.env`
````
