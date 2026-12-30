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

/**
 * Plugin-action HTTP route + shared runner.
 *
 * Both transports validate the plugin and request before taking the story lock.
 * Story preflight, prompt rendering and persistence run after recovery under
 * that lock. Errors are translated here for both transports.
 */

import type { Hono } from "@hono/hono";
import { errorMessage, pluginActionProblems, problemJson } from "../lib/errors.ts";
import { createLogger } from "../lib/logger.ts";
import { withRecoveredStory } from "../lib/story-mutation.ts";
import { ChatAbortError, ChatError } from "../lib/chat-shared.ts";
import type { AppDeps } from "../types.ts";
import type { PluginActionOutcome, PluginActionRequestArgs } from "./plugin-actions-shared.ts";
import { runPreflight, storyPreflight } from "./plugin-actions-preflight.ts";
import { runUnderLock } from "./plugin-actions-execute.ts";

export type { PluginActionOutcome, PluginActionRequestArgs };

const log = createLogger("plugin");

/**
 * Internal core runner shared by both the HTTP route and the WebSocket
 * handler. Performs all validation, acquires the per-story generation lock,
 * calls `streamLlmAndPersist` with the right `WriteMode`, and returns a
 * discriminated outcome.
 */
export async function runPluginActionWithDeps(
  args: PluginActionRequestArgs,
  deps: Pick<
    AppDeps,
    "config" | "safePath" | "hookDispatcher" | "pluginManager" | "buildPromptFromStory"
  >,
): Promise<PluginActionOutcome> {
  const preflight = await runPreflight(args, deps);
  if (!preflight.ok) return preflight.outcome;
  const { ctx } = preflight;

  try {
    return await withRecoveredStory(deps.safePath, ctx.validSeries, ctx.validStory, async () => {
      const ready = await storyPreflight(ctx, deps.config);
      if (!ready.ok) return ready.outcome;
      return await runUnderLock(args, deps, ready.ctx);
    });
  } catch (err) {
    if (err instanceof ChatAbortError) {
      return { ok: false, aborted: true };
    }
    if (err instanceof ChatError) {
      log.error("Plugin action chat error", {
        plugin: args.pluginName,
        code: err.code,
        httpStatus: err.httpStatus,
        detail: err.message,
        ventoError: err.ventoError,
      });
      if (err.httpStatus === 409) {
        const problem =
          err.code === "concurrent"
            ? pluginActionProblems.concurrentGeneration()
            : problemJson("Conflict", 409, err.message);
        return { ok: false, aborted: false, problem, status: 409 };
      }
      if (err.code === "no-chapter") {
        return {
          ok: false,
          aborted: false,
          problem: pluginActionProblems.noChapter(err.message),
          status: 400,
        };
      }
      if (err.code === "insert-invalid-payload") {
        return {
          ok: false,
          aborted: false,
          problem: pluginActionProblems.invalidInsertPayload(err.message),
          status: 422,
        };
      }
      if (err.code === "insert-out-of-range") {
        return {
          ok: false,
          aborted: false,
          problem: pluginActionProblems.insertParagraphOutOfRange(err.message),
          status: 422,
        };
      }
      return {
        ok: false,
        aborted: false,
        problem: problemJson("Bad Gateway", err.httpStatus, err.message),
        status: err.httpStatus,
      };
    }
    const detail = errorMessage(err);
    log.error("Plugin action failed", {
      plugin: args.pluginName,
      error: detail,
    });
    return {
      ok: false,
      aborted: false,
      problem: problemJson("Internal Server Error", 500, "Plugin action failed"),
      status: 500,
    };
  }
}

/**
 * Register `POST /api/plugins/:pluginName/run-prompt` on the Hono app.
 */
export function registerPluginActionRoutes(
  app: Hono,
  deps: Pick<
    AppDeps,
    "config" | "safePath" | "hookDispatcher" | "pluginManager" | "buildPromptFromStory"
  >,
): void {
  app.post("/api/plugins/:pluginName/run-prompt", async (c) => {
    const pluginName = c.req.param("pluginName") ?? "";
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch (err: unknown) {
      log.warn(`[POST /api/plugins/run-prompt] Malformed request body: ${errorMessage(err)}`);
      return c.json(problemJson("Bad Request", 400, "Invalid JSON in request body"), 400);
    }
    const controller = new AbortController();
    // Tie the AbortController to the request's underlying connection.
    const reqSignal = c.req.raw.signal;
    if (reqSignal) {
      if (reqSignal.aborted) controller.abort();
      else {
        reqSignal.addEventListener("abort", () => controller.abort(), {
          once: true,
        });
      }
    }

    // Reject early when both `append` and `replace` are explicitly true so the
    // caller gets a clean RFC 9457 problem instead of an ambiguous mode
    // string. The body→mode translation below picks `append` if both are set,
    // but we want to refuse rather than silently prefer one.
    const wantAppend = body.append === true;
    const wantReplace = body.replace === true;
    const wantInsert = body.insert === true;
    if (wantAppend && wantReplace) {
      return c.json(pluginActionProblems.invalidReplaceCombo(), 400);
    }
    if (wantReplace && body.appendTag !== undefined) {
      return c.json(
        pluginActionProblems.invalidReplaceCombo("replace mode cannot be combined with appendTag"),
        400,
      );
    }
    // Insert is mutually exclusive with append/replace and forbids appendTag
    // (including an explicit JSON null). Reject early with a precise problem
    // slug rather than silently picking one mode in the translation below.
    if (wantInsert && (wantAppend || wantReplace || body.appendTag !== undefined)) {
      return c.json(pluginActionProblems.invalidInsertCombo(), 400);
    }
    const resolvedMode = wantInsert
      ? "insert-into-chapter"
      : wantAppend
        ? "append-to-existing-chapter"
        : wantReplace
          ? "replace-last-chapter"
          : "discard";

    const outcome = await runPluginActionWithDeps(
      {
        pluginName,
        series: body.series,
        story: body.name,
        promptPath: body.promptFile,
        mode: resolvedMode,
        appendTag: body.appendTag,
        replace: body.replace,
        insert: body.insert,
        extraVariables: body.extraVariables,
        signal: controller.signal,
      },
      deps,
    );

    if (outcome.ok) {
      return c.json(outcome.response, 200);
    }
    if (outcome.aborted) {
      return c.json(
        problemJson("Client Closed Request", 499, "Generation aborted by client"),
        499 as 400,
      );
    }
    return c.json(outcome.problem, outcome.status as 400);
  });
}
