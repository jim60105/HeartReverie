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

import type { WSContext } from "@hono/hono/ws";
import { isValidParam } from "../lib/middleware.ts";
import { createLogger } from "../lib/logger.ts";
import { executeChat, executeContinue } from "../lib/chat-shared.ts";
import { translateChatError } from "../lib/chat-error-translate.ts";
import type { TranslatedChatError } from "../lib/chat-error-translate.ts";
import { MAX_MESSAGE_LENGTH } from "./ws-auth.ts";
import type { WsConnection } from "./ws-connection.ts";

const log = createLogger("ws");

/**
 * Send a translated chat error over the WebSocket. An `aborted` outcome maps to
 * `chat:aborted`; every other outcome is logged with `event: "chat:error"` plus
 * the translator's structured `logFields`, then sent as a `chat:error` envelope.
 * For `vento` errors the structured payload rides additively in `ventoError`
 * while `detail` carries a short human-readable string.
 *
 * @param conn Active WebSocket connection wrapper.
 * @param ws Underlying socket context.
 * @param id Client-supplied request id to echo back.
 * @param t Translated chat-error outcome.
 * @param logMessage Log message string for non-aborted outcomes.
 * @param logCtx Extra structured fields to merge into the log entry.
 */
function sendChatError(
  conn: WsConnection,
  ws: WSContext,
  id: string,
  t: TranslatedChatError,
  logMessage: string,
  logCtx: Record<string, unknown>,
): void {
  if (t.kind === "aborted") {
    conn.wsSend(ws, { type: "chat:aborted", id });
    return;
  }
  log.error(logMessage, { event: "chat:error", id, ...logCtx, ...t.logFields });
  if (t.kind === "vento") {
    conn.wsSend(ws, {
      type: "chat:error",
      id,
      detail: t.detail,
      ventoError: t.body,
    });
    return;
  }
  conn.wsSend(ws, { type: "chat:error", id, detail: t.problem.detail });
}

export function handleChatSend(
  conn: WsConnection,
  ws: WSContext,
  msg: Record<string, unknown>,
): Promise<void> {
  return runChat(conn, ws, msg, false);
}

/** Like `chat:send`, but the answer replaces the last chapter. */
export function handleChatResend(
  conn: WsConnection,
  ws: WSContext,
  msg: Record<string, unknown>,
): Promise<void> {
  return runChat(conn, ws, msg, true);
}

async function runChat(
  conn: WsConnection,
  ws: WSContext,
  msg: Record<string, unknown>,
  replaceLastChapter: boolean,
): Promise<void> {
  const id = msg.id;
  const series = msg.series;
  const story = msg.story;
  const message = msg.message;

  if (
    typeof id !== "string" ||
    typeof series !== "string" ||
    typeof story !== "string" ||
    typeof message !== "string"
  ) {
    const type = replaceLastChapter ? "chat:resend" : "chat:send";
    conn.wsSend(ws, { type: "error", detail: `Invalid ${type} parameters` });
    return;
  }

  if (!isValidParam(series) || !isValidParam(story)) {
    conn.wsSend(ws, { type: "chat:error", id, detail: "Invalid series or story name" });
    return;
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    conn.wsSend(ws, { type: "chat:error", id, detail: "Message exceeds maximum length" });
    return;
  }

  const signal = conn.startGeneration(id);
  try {
    const { config, safePath, hookDispatcher, buildPromptFromStory } = conn.deps;
    const result = await executeChat({
      series,
      name: story,
      message,
      config,
      safePath,
      hookDispatcher,
      buildPromptFromStory,
      onDelta: (content) => {
        conn.wsSend(ws, { type: "chat:delta", id, content });
      },
      signal,
      replaceLastChapter,
    });
    conn.wsSend(ws, {
      type: "chat:done",
      id,
      usage: result.usage,
      incompleteReason: result.incompleteReason,
    });
  } catch (err: unknown) {
    const t = translateChatError(err, "Failed to process chat request");
    const logMessage =
      t.kind === "unexpected" ? "Chat request failed (unexpected)" : "Chat request failed";
    sendChatError(conn, ws, id, t, logMessage, { series, story });
  } finally {
    conn.endGeneration(signal, ws);
  }
}

export async function handleChatContinue(
  conn: WsConnection,
  ws: WSContext,
  msg: Record<string, unknown>,
): Promise<void> {
  const id = msg.id;
  const series = msg.series;
  const story = msg.story;

  if (typeof id !== "string" || typeof series !== "string" || typeof story !== "string") {
    conn.wsSend(ws, { type: "error", detail: "Invalid chat:continue parameters" });
    return;
  }

  if (!isValidParam(series) || !isValidParam(story)) {
    conn.wsSend(ws, { type: "chat:error", id, detail: "Invalid series or story name" });
    return;
  }

  // Tracked like chat:send, so chat:abort and the connection-close cleanup cancel both alike.
  const signal = conn.startGeneration(id);
  try {
    const { config, safePath, hookDispatcher, buildContinuePromptFromStory } = conn.deps;
    const result = await executeContinue({
      series,
      name: story,
      config,
      safePath,
      hookDispatcher,
      buildContinuePromptFromStory,
      onDelta: (content) => {
        conn.wsSend(ws, { type: "chat:delta", id, content });
      },
      signal,
    });
    conn.wsSend(ws, { type: "chat:done", id, usage: result.usage });
  } catch (err: unknown) {
    const t = translateChatError(err, "Failed to process chat request");
    const logMessage =
      t.kind === "unexpected" ? "Continue request failed (unexpected)" : "Continue request failed";
    sendChatError(conn, ws, id, t, logMessage, { series, story });
  } finally {
    conn.endGeneration(signal, ws);
  }
}

export function handleChatAbort(conn: WsConnection, msg: Record<string, unknown>): void {
  const id = msg.id;
  if (typeof id !== "string") return;
  conn.abortGeneration(id);
}
