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

// Load .env from project root; silently skip if missing
import "./runtime/load-env.ts";

import process from "node:process";
import * as config from "./lib/config.ts";
import { closeLogger, createLogger, initLogger } from "./lib/logger.ts";
import { HookDispatcher } from "./lib/hooks.ts";
import { PluginManager } from "./lib/plugin-manager.ts";
import { createSafePath, verifyPassphrase } from "./lib/middleware.ts";
import { createTemplateEngine } from "./lib/template.ts";
import { createStoryEngine } from "./lib/story.ts";
import { recoverAllSetAside } from "./lib/chapter-set-aside.ts";
import { isReaderOnly } from "./lib/reader-only.ts";
import { loadThemes } from "./lib/themes.ts";
import { createApp, initPluginRoutes, registerSpaFallback } from "./app.ts";
import { serveHttp } from "./runtime/http.ts";
import { installLegacySpecifiers } from "./runtime/legacy-specifiers.ts";

// ── Initialize logger first ────────────────────────────────────
await initLogger();
const log = createLogger("system");

// ── Fail fast on an invalid LLM endpoint configuration ──────────
// Runs before the API-key warning and before any plugin or server setup, so
// the process never listens with a misconfigured endpoint.
if (config.reportLlmConfigErrors(config.LLM_CONFIG_ERRORS, log)) {
  await closeLogger();
  process.exit(1);
}

if (!process.env.LLM_API_KEY) {
  log.warn(
    "LLM_API_KEY is not set — upstream requests go out without an Authorization header. " +
      "Point LLM_API_BASE_URL at a keyless provider (Ollama/vLLM/LM Studio); " +
      "cloud providers (e.g. OpenRouter) will reject unauthenticated requests (401/403).",
  );
}

// ── Plugin system ───────────────────────────────────────────────
const hookDispatcher = new HookDispatcher();
const pluginManager = new PluginManager(
  config.PLUGINS_DIR,
  process.env.PLUGIN_DIR,
  hookDispatcher,
  config.PLAYGROUND_DIR,
);
installLegacySpecifiers(config.ROOT_DIR);
await pluginManager.init();

// ── Interrupted resends ─────────────────────────────────────────
// A reader-only server may share the playground with a writer that is generating right now.
if (!isReaderOnly()) {
  await recoverAllSetAside(config.PLAYGROUND_DIR);
}

// ── Theme system ────────────────────────────────────────────────
await loadThemes(config.THEME_DIR);

// ── Build dependency graph ──────────────────────────────────────
const safePath = createSafePath(config.PLAYGROUND_DIR);
const templateEngine = createTemplateEngine(pluginManager);
const { renderSystemPrompt } = templateEngine;
const { buildPromptFromStory, buildContinuePromptFromStory } = createStoryEngine(
  pluginManager,
  safePath,
  renderSystemPrompt,
  hookDispatcher,
);

const app = createApp({
  config,
  safePath,
  pluginManager,
  hookDispatcher,
  buildPromptFromStory,
  buildContinuePromptFromStory,
  verifyPassphrase,
  templateEngine,
});
await initPluginRoutes(app);
registerSpaFallback(app, config);

// ── Start server (plain HTTP only — TLS is the operator's job) ──
serveHttp((req, env) => app.fetch(req, env), {
  port: config.PORT,
  hostname: "::",
  onListen({ port }) {
    log.info(`HTTP server listening on http://localhost:${port}`, {
      port,
      readerDir: config.READER_DIR,
      playgroundDir: config.PLAYGROUND_DIR,
    });
  },
});

// ── Graceful shutdown: flush log file on SIGINT/SIGTERM ─────────
let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info("Shutdown signal received — flushing logs");
  await closeLogger();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
