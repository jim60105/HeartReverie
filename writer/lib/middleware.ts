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

import process from "node:process";
import fs from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { timingSafeEqual } from "node:crypto";
import type { Context, Next } from "@hono/hono";
import type { SafePathFn } from "../types.ts";
import { isNotFound, problemJson } from "./errors.ts";
import { createLogger } from "./logger.ts";

const log = createLogger("auth");

export const RESEND_ROOT = ".hr-resend-v1";

const RESERVED_PLATFORM_DIRECTORY_NAMES = new Set<string>([
  RESEND_ROOT,
  "lost+found",
  "$RECYCLE.BIN",
  "System Volume Information",
  ".Spotlight-V100",
  ".Trashes",
  ".fseventsd",
]);

export function isReservedDirectoryName(value: string): boolean {
  return value.startsWith("_") || RESERVED_PLATFORM_DIRECTORY_NAMES.has(value);
}

export function isValidParam(value: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional NUL byte (\x00) check for path-safety
  return !/\.\.|\x00|[/\\]/.test(value) && !isReservedDirectoryName(value);
}

export function createSafePath(playgroundDir: string): SafePathFn {
  const base = resolve(playgroundDir);
  const journal = resolve(base, RESEND_ROOT);
  return function safePath(...segments: string[]): string | null {
    const resolved = resolve(base, ...segments);
    if (resolved === journal || resolved.startsWith(journal + sep)) return null;
    if (resolved !== base && !resolved.startsWith(base + sep)) {
      return null;
    }
    return resolved;
  };
}

/** Writes must not follow aliases out of their scope. Reads must not expose recovery data. */
export async function isPublicLorePath(
  root: string,
  path: string,
  access: "read" | "write" = "read",
): Promise<boolean> {
  let parent = resolve(root);
  for (const leaf of relative(parent, path).split(sep)) {
    if (leaf === RESEND_ROOT || leaf === "..") return false;
    parent = join(parent, leaf);
    let linked: boolean;
    try {
      const stat = await fs.lstat(parent);
      linked = stat.isSymbolicLink();
      if (access === "write" && (linked || (stat.isFile() && stat.nlink !== 1))) return false;
    } catch (err) {
      // A new passage may have missing parent directories.
      if (isNotFound(err)) return true;
      throw err;
    }
    if (linked) {
      try {
        if ((await fs.realpath(parent)).split(sep).includes(RESEND_ROOT)) return false;
      } catch (err) {
        if (isNotFound(err)) return false;
        throw err;
      }
    }
  }
  return true;
}

export async function validateParams(c: Context, next: Next): Promise<Response | void> {
  for (const key of ["series", "name", "number"]) {
    const val = c.req.param(key);
    if (val !== undefined && !isValidParam(val)) {
      return c.json(problemJson("Bad Request", 400, `Invalid parameter: ${key}`), 400);
    }
  }
  await next();
}

export async function verifyPassphrase(c: Context, next: Next): Promise<Response | void> {
  const expected = process.env.PASSPHRASE;
  if (!expected) {
    return c.json(problemJson("Service Unavailable", 503, "Authentication not configured"), 503);
  }

  const provided = c.req.header("x-passphrase");
  if (!provided) {
    log.warn("Rejected request: missing passphrase", {
      method: c.req.method,
      path: c.req.path,
      source: "http",
      success: false,
    });
    return c.json(problemJson("Unauthorized", 401, "Invalid or missing passphrase"), 401);
  }

  const encoder = new TextEncoder();
  const expectedBuf = encoder.encode(expected);
  const providedBuf = encoder.encode(provided);
  const lengthMatch = expectedBuf.length === providedBuf.length;
  // Always call timingSafeEqual on equal-length buffers to prevent timing leaks
  const safeBuf = lengthMatch ? providedBuf : new Uint8Array(expectedBuf.length);
  const equal = timingSafeEqual(expectedBuf, safeBuf);
  // Bitwise AND avoids short-circuit, preserving constant-time behavior
  const match: boolean = (Number(lengthMatch) & Number(equal)) === 1;

  if (match) {
    log.info("Authentication successful", {
      method: c.req.method,
      path: c.req.path,
      source: "http",
      success: true,
    });
    await next();
    return;
  }

  log.warn("Rejected request: invalid passphrase", {
    method: c.req.method,
    path: c.req.path,
    source: "http",
    success: false,
  });
  return c.json(problemJson("Unauthorized", 401, "Invalid or missing passphrase"), 401);
}
