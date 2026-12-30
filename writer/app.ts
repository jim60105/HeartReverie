// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
//
// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import fs from "node:fs/promises";
import { join, relative } from "node:path";
import process from "node:process";
import { errorMessage, isNotFound, problemJson } from "./lib/errors.ts";
import { Hono } from "@hono/hono";
import { secureHeaders } from "@hono/hono/secure-headers";
import { bodyLimit } from "@hono/hono/body-limit";
import { serveStatic } from "./runtime/http.ts";
import { createLogger } from "./lib/logger.ts";
import { readerOnlyGuard } from "./lib/reader-only.ts";
import { registerAuthRoutes } from "./routes/auth.ts";
import { registerStoriesRoutes } from "./routes/stories.ts";
import { registerChapterRoutes } from "./routes/chapters.ts";
import { registerBranchRoutes } from "./routes/branch.ts";
import { registerChatRoutes } from "./routes/chat.ts";
import { registerPluginRoutes } from "./routes/plugins.ts";
import { registerPluginIntrospectRoutes } from "./routes/plugin-introspect.ts";
import { registerPluginSettingsRoutes } from "./routes/plugin-settings.ts";
import { registerPluginActionRoutes } from "./routes/plugin-actions.ts";
import { registerImageRoutes } from "./routes/images.ts";
import { registerPromptRoutes } from "./routes/prompt.ts";
import { registerTemplateRoutes } from "./routes/templates.ts";
import { registerThemeRoutes } from "./routes/themes.ts";
import { registerStoryConfigRoutes } from "./routes/story-config.ts";
import { registerLlmDefaultsRoutes } from "./routes/llm-defaults.ts";
import { registerLoreRoutes } from "./routes/lore.ts";
import { registerWebSocketRoutes } from "./routes/ws.ts";
import { registerUsageRoutes } from "./routes/usage.ts";
import { registerExportRoutes } from "./routes/export.ts";
import { registerDebugHookRoutes } from "./routes/_debug-hooks.ts";
import type { Context, Next } from "@hono/hono";
import type { AppDeps } from "./types.ts";

const httpLog = createLogger("http");

/**
 * Async plugin route registrations started in createApp, awaited by
 * initPluginRoutes. Keyed by app instance so concurrent createApp calls
 * (tests) don't share state; WeakMap entries die with the app.
 */
const pendingPluginInits = new WeakMap<Hono, Promise<unknown>[]>();

interface RateLimiterOptions {
  readonly windowMs: number;
  readonly limit: number;
}

interface RateLimitData {
  count: number;
  resetTime: number;
}

function rateLimiter({
  windowMs,
  limit,
}: RateLimiterOptions): (c: Context, next: Next) => Promise<Response | void> {
  const hits: Map<string, RateLimitData> = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [key, data] of hits) {
      if (now > data.resetTime) hits.delete(key);
    }
  }, windowMs);

  return async (c: Context, next: Next) => {
    const key = c.env?.remoteAddr?.hostname || "unknown";
    const now = Date.now();
    let data = hits.get(key);

    if (!data || now > data.resetTime) {
      data = { count: 0, resetTime: now + windowMs };
      hits.set(key, data);
    }

    data.count++;

    if (data.count > limit) {
      return c.json(problemJson("Too Many Requests", 429, "Rate limit exceeded"), 429);
    }

    await next();
  };
}

export { rateLimiter };

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();

  // Security headers (replaces helmet)
  app.use(
    "*",
    secureHeaders({
      // @ts-expect-error Hono types don't model `false` to disable CSP
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: false,
      crossOriginOpenerPolicy: false,
    }),
  );

  // HTTP request/response logging middleware (API routes only)
  app.use("/api/*", async (c, next) => {
    const start = performance.now();
    const method = c.req.method;
    const path = new URL(c.req.url).pathname;
    httpLog.debug("Request received", { method, path });
    try {
      await next();
    } finally {
      const latencyMs = Math.round(performance.now() - start);
      const status = c.res.status;
      if (status >= 400) {
        httpLog.warn("Response error", { method, path, status, latencyMs });
      } else {
        httpLog.info("Response sent", { method, path, status, latencyMs });
      }
    }
  });

  // WebSocket route — registered before bodyLimit/rateLimiter/auth middleware to bypass them
  registerWebSocketRoutes(app, deps);

  // Body size limit (replaces Express express.json({ limit: "1mb" }))
  app.use("/api/*", bodyLimit({ maxSize: 10 * 1024 * 1024 }));

  // Rate limiting — generous for single-user personal app; protects against loops
  app.use("/api/*", rateLimiter({ windowMs: 60_000, limit: 300 }));
  app.use("/api/auth/verify", rateLimiter({ windowMs: 60_000, limit: 30 }));
  app.use("/api/stories/:series/:name/chat", rateLimiter({ windowMs: 60_000, limit: 30 }));
  app.use("/api/stories/:series/:name/chat/resend", rateLimiter({ windowMs: 60_000, limit: 30 }));
  app.use("/api/stories/:series/:name/chat/continue", rateLimiter({ windowMs: 60_000, limit: 30 }));
  app.use("/api/plugins/:pluginName/run-prompt", rateLimiter({ windowMs: 60_000, limit: 30 }));
  app.use(
    "/api/stories/:series/:name/preview-prompt",
    rateLimiter({ windowMs: 60_000, limit: 60 }),
  );

  // Public routes. Like the WebSocket route, they are registered before the passphrase check, so
  // the check needs no list of their paths: whatever they do not answer has to pass it.
  registerThemeRoutes(app, deps);

  // Passphrase check for every other API route. A request that opens a WebSocket never gets here;
  // the exception keeps the answer to other requests for that path.
  app.use("/api/*", async (c, next) => {
    if (new URL(c.req.url).pathname === "/api/ws") return next();
    return deps.verifyPassphrase(c, next);
  });

  // In reader-only mode, the settings routes answer 404, so they come before the guard. The guard
  // covers every route below, also those that plugins register, inside and outside of /api/.
  registerPluginSettingsRoutes(app, deps);
  app.use("*", readerOnlyGuard);

  // Routes
  registerAuthRoutes(app);
  registerStoriesRoutes(app, deps);
  registerLoreRoutes(app, deps);
  registerChapterRoutes(app, deps);
  registerBranchRoutes(app, deps);
  registerExportRoutes(app, deps);
  registerChatRoutes(app, deps);
  registerStoryConfigRoutes(app, deps);
  registerLlmDefaultsRoutes(app, deps);
  registerPluginRoutes(app, deps);
  registerPluginIntrospectRoutes(app, deps);
  registerPluginActionRoutes(app, deps);
  registerPromptRoutes(app, deps);
  registerTemplateRoutes(app, deps);
  registerUsageRoutes(app, deps);
  registerImageRoutes(app, deps);
  registerDebugHookRoutes(app, deps.hookDispatcher);

  // Mount plugin-registered API routes (sync phase: registers route handlers)
  // Note: if registerRoutes is async (e.g. dynamic imports), call initPluginRoutes() after createApp.
  const registrars = deps.pluginManager.getPluginRouteRegistrars?.() ?? [];
  for (const { name, registerRoutes, dir } of registrars) {
    const basePath = `/api/plugins/${name}`;
    const pluginLog = createLogger("plugin", { baseData: { plugin: name } });
    // A route cannot be removed from the app again, so this handler hides those that the plugin has
    // added before its registerRoutes() failed. The routes of the core above are not affected.
    let routesDisabled = false;
    app.use(`${basePath}/*`, async (c, next) => {
      if (routesDisabled) {
        return c.json(problemJson("Not Found", 404, "Resource not found"), 404);
      }
      await next();
    });
    const disableRoutes = (err: unknown): void => {
      routesDisabled = true;
      pluginLog.error("Plugin registerRoutes() failed — its routes are disabled", {
        dir,
        error: errorMessage(err),
      });
    };
    try {
      const result = registerRoutes({
        app,
        basePath,
        logger: pluginLog,
        getSettings: () => deps.pluginManager.getPluginSettings(name),
        saveSettings: (s: Record<string, unknown>) =>
          deps.pluginManager.savePluginSettings(name, s),
        config: deps.config,
      });
      // Track async registrars for initPluginRoutes
      if (result instanceof Promise) {
        const pending = pendingPluginInits.get(app) ?? [];
        pending.push(result.catch(disableRoutes));
        pendingPluginInits.set(app, pending);
      }
    } catch (err: unknown) {
      disableRoutes(err);
    }
  }

  // Block dotfile access (e.g., /.env, /.gitignore)
  app.use("/*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (path.split("/").some((seg) => seg.startsWith("."))) {
      return c.json(problemJson("Forbidden", 403, "Access denied"), 403);
    }
    await next();
  });

  // Serve project assets (e.g., background images)
  const assetsRelative = relative(process.cwd(), join(deps.config.ROOT_DIR, "assets"));
  app.use(
    "/assets/*",
    serveStatic({ root: assetsRelative, rewriteRequestPath: (p) => p.replace(/^\/assets/, "") }),
  );

  // Compatibility route: serve legacy /js/utils.js for third-party plugins
  app.get("/js/utils.js", (c) => {
    const js = `export function escapeHtml(str){return str.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#x27;");}`;
    return c.body(js, 200, { "Content-Type": "application/javascript; charset=utf-8" });
  });

  // Serve reader frontend
  const readerRelative = relative(process.cwd(), deps.config.READER_DIR);
  app.use("/*", serveStatic({ root: readerRelative }));

  return app;
}

/**
 * Await any async plugin route registrations that were started in createApp.
 * Call this after createApp in production to ensure all async plugin routes
 * (e.g. those using dynamic imports) are fully registered before serving.
 */
export async function initPluginRoutes(app: Hono): Promise<void> {
  const pending = pendingPluginInits.get(app);
  if (pending?.length) {
    await Promise.all(pending);
    pendingPluginInits.delete(app);
  }
}

/**
 * Register the SPA fallback route. MUST be called after initPluginRoutes()
 * so that async plugin GET routes are already in the router and won't be
 * shadowed by the catch-all.
 */
export function registerSpaFallback(app: Hono, config: { READER_DIR: string }): void {
  app.get("*", async (c) => {
    const path = new URL(c.req.url).pathname;
    // Don't fallback for API, plugin, asset, or JS routes
    if (
      path.startsWith("/api/") ||
      path.startsWith("/plugins/") ||
      path.startsWith("/assets/") ||
      path.startsWith("/js/")
    ) {
      return c.json(problemJson("Not Found", 404, "Resource not found"), 404);
    }
    const indexPath = join(config.READER_DIR, "index.html");
    try {
      const content = await fs.readFile(indexPath, "utf8");
      return c.html(content);
    } catch (err: unknown) {
      if (isNotFound(err)) return c.notFound();
      httpLog.error(`[SPA fallback] Failed to serve index.html: ${errorMessage(err)}`);
      return c.text("Internal Server Error", 500);
    }
  });
}
