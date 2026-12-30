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

import { constants } from "node:fs";
import fs, { type FileHandle } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { chapterReason, markerPath } from "./chapter-incomplete.ts";
import { isAlreadyExists, isNotFound } from "./errors.ts";
import { directory, lookup, openKnown, RecoveryConflict, requireSafe } from "./resend-journal.ts";

/** A missing leaf can be created exclusively. Never treat a dangling link as missing. */
export async function checkedFile(path: string) {
  const stat = await lookup(path);
  requireSafe(!stat || (stat.isFile() && stat.nlink === 1n));
  return stat;
}

/** Validate every existing ancestor before recursive mkdir or any leaf operation. */
export async function checkStoryPath(home: string, path: string) {
  const parts = relative(home, path).split(sep);
  requireSafe(parts[0] !== ".." && parts[0]);
  let parent = home;
  for (let i = 0; i < parts.length - 1; i++) {
    parent = join(parent, parts[i]!);
    if (!(await directory(parent))) return;
  }
  await checkedFile(path);
}

/** Check affected chapters and companions together, before the first destructive step or hook. */
export async function checkChapterFiles(home: string, through = Infinity): Promise<void> {
  let names: string[];
  try {
    names = await fs.readdir(home);
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
  const chapters = new Map<number, string>();
  const marked = new Set<number>();
  for (const name of names) {
    const match = /^(\d+)(\.md|-state(?:-diff)?\.yaml|-incomplete\.json(?:\.next)?)$/.exec(name);
    if (match) {
      const n = Number(match[1]);
      if (n > through) continue;
      if (match[2] === ".md") {
        requireSafe(Number.isSafeInteger(n) && !chapters.has(n));
        chapters.set(n, name);
      } else if (match[2]!.startsWith("-incomplete")) {
        requireSafe(
          Number.isSafeInteger(n) &&
            n > 0 &&
            markerPath(home, n) === join(home, name.replace(/\.next$/, "")),
        );
        marked.add(n);
      }
    } else if (
      !["current-status.yaml", "_usage.json", "_usage.json.bak", "_config.json"].includes(name)
    ) {
      continue;
    }
    await checkedFile(join(home, name));
  }
  for (const n of marked) {
    const file = chapters.get(n);
    await chapterReason(home, n, file ? await checkedFile(join(home, file)) : null, true);
  }
}

/** Check the descriptor before truncating. Never open a substituted leaf with O_TRUNC. */
export async function openStoryFile(path: string) {
  const stat = await checkedFile(path);
  try {
    if (!stat) return { file: await fs.open(path, "wx", 0o664), isNew: true };
    const file = await openKnown(path, stat, constants.O_WRONLY);
    try {
      await file.truncate();
      return { file, isNew: false };
    } catch (err) {
      await file.close();
      throw err;
    }
  } catch (err) {
    if (isAlreadyExists(err) || (err as NodeJS.ErrnoException).code === "ELOOP")
      throw new RecoveryConflict(err);
    throw err;
  }
}

/** A collision never grants ownership of an existing temporary file. */
export async function writeTemporary(path: string, content: string) {
  let file: FileHandle;
  try {
    file = await fs.open(path, "wx", 0o664);
  } catch (err) {
    if (isAlreadyExists(err)) throw new RecoveryConflict(err);
    throw err;
  }
  try {
    try {
      await fs.writeFile(file, content);
    } finally {
      await file.close();
    }
  } catch (err) {
    await fs.rm(path, { force: true });
    throw err;
  }
}
