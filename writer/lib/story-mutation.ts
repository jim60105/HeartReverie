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

import { join, resolve } from "node:path";
import type { Context } from "@hono/hono";
import type { SafePathFn } from "../types.ts";
import { recoverSetAside } from "./chapter-set-aside.ts";
import { ChatError } from "./chat-types.ts";
import { problemJson } from "./errors.ts";
import { clearGenerationActive, tryMarkGenerationActive } from "./generation-registry.ts";
import { isValidParam } from "./middleware.ts";
import { lookup, requireSafe } from "./resend-journal.ts";

/** Claim both ends of a branch synchronously, before inspecting either story. */
export async function withRecoveredStory<T>(
  safePath: SafePathFn,
  series: string,
  name: string,
  run: (root: string) => Promise<T>,
  destination?: string,
): Promise<T> {
  const root = safePath();
  requireSafe(root && series && series !== "." && isValidParam(series));
  const names = destination === undefined ? [name] : [name, destination];
  for (const key of names) {
    requireSafe(key && key !== "." && isValidParam(key));
    requireSafe(safePath(series, key) === resolve(root, series, key));
  }
  requireSafe(destination !== name);
  let acquired = 0;
  try {
    for (const key of names) {
      if (!tryMarkGenerationActive(series, key)) {
        throw new ChatError("concurrent", "Generation in progress for this story", 409);
      }
      acquired++;
    }
    await recoverSetAside(root, series, name);
    if (destination !== undefined) {
      // Never replay a journal into an existing destination. An orphaned
      // journal also prevents reuse of an apparently free name.
      if (await lookup(join(root, series, destination))) {
        throw new ChatError("conflict", "Destination story already exists", 409);
      }
      await recoverSetAside(root, series, destination);
    }
    return await run(root);
  } finally {
    while (acquired) clearGenerationActive(series, names[--acquired]!);
  }
}

/** Use the same refusal for non-streaming HTTP mutations as for chat. */
export async function mutateStory(
  c: Context,
  safePath: SafePathFn,
  series: string,
  name: string,
  run: () => Promise<Response>,
  destination?: string,
): Promise<Response> {
  try {
    return await withRecoveredStory(safePath, series, name, run, destination);
  } catch (err) {
    if (err instanceof ChatError && err.httpStatus === 409) {
      return c.json(problemJson("Conflict", 409, err.message), 409);
    }
    const detail = destination === undefined ? "Failed to access story" : "Failed to branch story";
    return c.json(problemJson("Internal Server Error", 500, detail), 500);
  }
}
