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
 * Reader-only mode (`HEARTREVERIE_READER_ONLY=1`): the server changes no story
 * data, settings, templates or lore, and starts no generation or plugin
 * action. Everything that is not listed here as harmless is refused, so a new
 * route or message type is refused as well.
 */

import process from "node:process";
import { problemJson } from "./errors.ts";
import type { Context, Next } from "@hono/hono";
import type { ProblemDetail } from "../types.ts";

/** Paths of the `POST` routes that only check or render something. */
const CHECK_PATHS =
  /^\/api\/(?:templates\/(?:lint|preview)|stories\/[^/]+\/[^/]+\/preview-prompt)$/;

/** WebSocket messages that only read, or that end something. */
const READING_MESSAGES: ReadonlySet<unknown> = new Set([
  "subscribe",
  "chat:abort",
  "plugin-action:abort",
]);

/** Whether the server runs in reader-only mode. */
export function isReaderOnly(): boolean {
  return process.env.HEARTREVERIE_READER_ONLY === "1";
}

/** The answer to a refused operation. The reader shows its `detail` to the user. */
export function readerOnlyProblem(): ProblemDetail {
  return problemJson("Forbidden", 403, "伺服器目前為唯讀模式，無法修改內容或產生新的文字", {
    type: "reader-only",
  });
}

/** Whether a WebSocket message of this type is refused now. */
export function refusesMessage(type: unknown): boolean {
  return isReaderOnly() && !READING_MESSAGES.has(type);
}

/** Middleware that refuses every request of reader-only mode except reading and checks. */
export async function readerOnlyGuard(c: Context, next: Next): Promise<Response | void> {
  const { method, path } = c.req;
  const allowed =
    method === "GET" || method === "HEAD" || (method === "POST" && CHECK_PATHS.test(path));
  if (isReaderOnly() && !allowed) return c.json(readerOnlyProblem(), 403);
  await next();
}
