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
import { errorMessage, isNotFound } from "./errors.ts";
import { basename, dirname, join, sep } from "node:path";
import { ensureSharedFileMode } from "./shared-file-mode.ts";

/**
 * Lexical containment check: returns `true` when `resolved` is `base` or a
 * descendant of `base`. Both paths SHOULD be absolute and already normalised
 * (e.g. via `resolve()` or `fs.realpath()`); this helper does NOT itself
 * normalise or hit the filesystem. Callers MUST realpath both ends if they
 * need symlink-safe containment.
 */
export function isPathContained(base: string, resolved: string): boolean {
  return resolved === base || resolved.startsWith(base + sep);
}

/**
 * Atomic write with `.bak` rotation and symlink rejection.
 *
 * Steps:
 *   1. `base = await fs.realpath(allowedBase)` (must exist).
 *   2. `parent = await fs.realpath(dirname(target))` — assert containment.
 *   3. If `target` exists, `lstat()` and refuse symlinks and directories.
 *   4. Copy existing target to `<target>.bak`, rotating to
 *      `<target>.bak.<timestamp>` when `.bak` already exists.
 *   5. Write to `<parent>/.<basename>.tmp.<uuid>`.
 *   6. `fs.rename` to the realpath-resolved final location.
 *
 * Concurrent writes against the same `target` SHOULD be serialised by callers
 * (e.g. via an in-process `Map<string, Promise<void>>` mutex keyed on the
 * realpath of the absolute target) to keep `.bak` rotation deterministic.
 */
export interface AtomicWriteResult {
  readonly ok: true;
  readonly path: string;
  readonly backupPath: string | null;
}

type PathSafetyCode =
  "symlink-rejected" | "directory-target" | "containment-violation" | "parent-missing";

export class PathSafetyError extends Error {
  readonly code: PathSafetyCode;
  constructor(code: PathSafetyCode, message: string) {
    super(message);
    this.code = code;
    this.name = "PathSafetyError";
  }
}

export async function atomicWriteWithBackup(
  target: string,
  content: string,
  allowedBase: string,
): Promise<AtomicWriteResult> {
  let base: string;
  try {
    base = await fs.realpath(allowedBase);
  } catch (err: unknown) {
    throw new PathSafetyError(
      "parent-missing",
      `allowedBase does not exist: ${allowedBase} (${errorMessage(err)})`,
    );
  }

  const parentDir = dirname(target);
  let parent: string;
  try {
    parent = await fs.realpath(parentDir);
  } catch (err: unknown) {
    throw new PathSafetyError(
      "parent-missing",
      `target parent does not exist: ${parentDir} (${errorMessage(err)})`,
    );
  }

  if (!isPathContained(base, parent)) {
    throw new PathSafetyError(
      "containment-violation",
      `target parent ${parent} escapes allowed base ${base}`,
    );
  }

  const finalPath = join(parent, basename(target));

  // Reject symlinks at the target itself (do not follow)
  try {
    const targetStat = await fs.lstat(finalPath);
    if (targetStat.isSymbolicLink()) {
      throw new PathSafetyError(
        "symlink-rejected",
        `refusing to write through symlink: ${finalPath}`,
      );
    }
    // Checked before the rotation below, which would move an existing `.bak`.
    if (targetStat.isDirectory()) {
      throw new PathSafetyError("directory-target", `target is a directory: ${finalPath}`);
    }
  } catch (err: unknown) {
    if (!isNotFound(err)) {
      if (err instanceof PathSafetyError) throw err;
      throw err;
    }
    // Target does not yet exist — fall through; no backup needed.
  }

  // Backup existing target with rotation. Policy: `.bak` always holds the
  // most recent previous content. If `.bak` already exists, rotate it to
  // `.bak.<timestamp>` first, then copy the current `finalPath` to `.bak`.
  let backupPath: string | null = null;
  try {
    await fs.lstat(finalPath); // throws NotFound for brand-new file
    const primaryBak = `${finalPath}.bak`;
    try {
      await fs.lstat(primaryBak);
      // Already exists — rotate old `.bak` to timestamped name.
      await fs.rename(primaryBak, `${finalPath}.bak.${Date.now()}`);
    } catch (err: unknown) {
      if (!isNotFound(err)) throw err;
    }
    await fs.copyFile(finalPath, primaryBak);
    backupPath = primaryBak;
  } catch (err: unknown) {
    if (!isNotFound(err)) {
      // Genuine failure during backup — surface it.
      throw err;
    }
    // Target was new — no backup created.
  }

  const tmpName = `.${basename(target)}.tmp.${crypto.randomUUID()}`;
  const tmpPath = join(parent, tmpName);
  let renamed = false;
  try {
    await fs.writeFile(tmpPath, content, { mode: 0o664 });
    await ensureSharedFileMode(tmpPath);
    await fs.rename(tmpPath, finalPath);
    renamed = true;
  } finally {
    if (!renamed) {
      try {
        await fs.rm(tmpPath);
      } catch {
        // temp may not exist — best-effort cleanup, ignore.
      }
    }
  }

  return { ok: true, path: finalPath, backupPath };
}
