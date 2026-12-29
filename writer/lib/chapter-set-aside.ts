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
 * Keeps the last chapter of a story while a resend generates its replacement.
 *
 * Prompt building, plugins and the chapter list have to see the story without the old chapter, so
 * the chapter and its companion files move into the directory `_resend/` of the story. A resend
 * that succeeds discards the directory, any other outcome moves the files back.
 *
 * Crash safety rests on three rules:
 *  - The chapter file moves in last and moves back before the other files. While it is in
 *    `_resend/`, everything that the story directory holds for this chapter number belongs to
 *    the unfinished replacement.
 *  - `_resend/` always means "restore". Renaming it to `_resend.discard/` is the one step that
 *    makes the replacement final, and that name always means "delete".
 *  - {@link recoverSetAside} can run any number of times and continues where it was interrupted.
 *
 * The caller holds the generation lock of the story.
 */

import fs from "node:fs/promises";
import type { Dirent } from "node:fs";
import { join } from "node:path";
import { errorMessage, isNotFound } from "./errors.ts";
import { createLogger } from "./logger.ts";
import { isReservedDirectoryName } from "./middleware.ts";
import { ensureSharedFileMode } from "./shared-file-mode.ts";
import { listChapterFiles } from "./story-chapter-io.ts";
import { pruneUsage, USAGE_FILENAME } from "./usage.ts";

const log = createLogger("file");

/** Holds the files of the old chapter while its replacement is generated. */
export const SET_ASIDE_DIR = "_resend";
/** The same directory after the replacement has become final. */
export const DISCARD_DIR = "_resend.discard";

const CURRENT_STATUS = "current-status.yaml";

/** The name that a generation gives to the file of this chapter. */
function chapterFileName(chapterNumber: number): string {
  return `${String(chapterNumber).padStart(3, "0")}.md`;
}

/** The files that belong to a chapter besides its own file and the usage records. */
function companionFiles(chapterNumber: number): string[] {
  const padded = String(chapterNumber).padStart(3, "0");
  return [`${padded}-state.yaml`, `${padded}-state-diff.yaml`, CURRENT_STATUS];
}

async function moveIfPresent(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (err: unknown) {
    if (!isNotFound(err)) throw err;
  }
}

/** Whether the chapter of a resend still waits in this story. */
async function hasSetAside(storyDir: string): Promise<boolean> {
  try {
    return (await fs.stat(join(storyDir, SET_ASIDE_DIR))).isDirectory();
  } catch (err: unknown) {
    if (isNotFound(err)) return false;
    throw err;
  }
}

/**
 * Move the last chapter out of the story.
 *
 * @returns Its number, or `null` when the story has no chapter.
 */
export async function setAsideLastChapter(storyDir: string): Promise<number | null> {
  await recoverSetAside(storyDir);
  // A leftover here would make the last step of this resend fail, so it has to be gone now.
  await fs.rm(join(storyDir, DISCARD_DIR), { recursive: true, force: true });
  const chapterFiles = await listChapterFiles(storyDir);
  const lastFile = chapterFiles.at(-1);
  if (lastFile === undefined) return null;
  const chapterNumber = parseInt(lastFile, 10);
  // The replacement is written to this name. When an imported story has `2.md` and `002.md`,
  // the file with this name is the one to keep.
  const writtenFile = chapterFileName(chapterNumber);
  const chapterFile = chapterFiles.includes(writtenFile) ? writtenFile : lastFile;
  const asideDir = join(storyDir, SET_ASIDE_DIR);

  await fs.mkdir(asideDir, { mode: 0o775 });
  // The usage records stay in place for the prompt; only a copy moves. The copy gets its name
  // when it is complete.
  const usageCopy = join(asideDir, USAGE_FILENAME);
  try {
    await fs.copyFile(join(storyDir, USAGE_FILENAME), `${usageCopy}.tmp`);
    await ensureSharedFileMode(`${usageCopy}.tmp`);
    await fs.rename(`${usageCopy}.tmp`, usageCopy);
  } catch (err: unknown) {
    if (!isNotFound(err)) throw err;
  }
  for (const file of companionFiles(chapterNumber)) {
    await moveIfPresent(join(storyDir, file), join(asideDir, file));
  }
  await fs.rename(join(storyDir, chapterFile), join(asideDir, chapterFile));
  await pruneUsage(storyDir, chapterNumber - 1);
  log.info("Chapter set aside for resend", {
    op: "rename",
    path: join(storyDir, chapterFile),
    chapter: chapterNumber,
  });
  return chapterNumber;
}

/** Make the replacement final: the old chapter is gone after this. */
export async function discardSetAside(storyDir: string): Promise<void> {
  const discardDir = join(storyDir, DISCARD_DIR);
  await fs.rename(join(storyDir, SET_ASIDE_DIR), discardDir);
  log.info("Replaced chapter deleted", { op: "delete", path: discardDir });
  await deleteDiscarded(storyDir);
}

/** Failing here is harmless: the replacement is final already, and the next recovery tries again. */
async function deleteDiscarded(storyDir: string): Promise<void> {
  const discardDir = join(storyDir, DISCARD_DIR);
  try {
    await fs.rm(discardDir, { recursive: true, force: true });
  } catch (err: unknown) {
    log.warn("Failed to delete the replaced chapter", {
      op: "delete",
      path: discardDir,
      error: errorMessage(err),
    });
  }
}

/** Finish what an earlier resend left behind. A story without leftovers stays as it is. */
export async function recoverSetAside(storyDir: string): Promise<void> {
  await deleteDiscarded(storyDir);
  if (!(await hasSetAside(storyDir))) return;
  const asideDir = join(storyDir, SET_ASIDE_DIR);

  const chapterFile = (await listChapterFiles(asideDir)).at(-1);
  if (chapterFile !== undefined) {
    const chapterNumber = parseInt(chapterFile, 10);
    // Whatever the story holds for this number belongs to the unfinished replacement.
    for (const file of companionFiles(chapterNumber)) {
      await fs.rm(join(storyDir, file), { force: true });
    }
    await pruneUsage(storyDir, chapterNumber - 1);
    const replacement = chapterFileName(chapterNumber);
    if (replacement !== chapterFile) await fs.rm(join(storyDir, replacement), { force: true });
    await fs.rename(join(asideDir, chapterFile), join(storyDir, chapterFile));
    log.info("Chapter restored after resend", {
      op: "rename",
      path: join(storyDir, chapterFile),
      chapter: chapterNumber,
    });
  }
  const movedBack = /^(?:\d+-state(?:-diff)?|current-status)\.yaml$/;
  for (const file of await fs.readdir(asideDir)) {
    if (file === USAGE_FILENAME || movedBack.test(file)) {
      await fs.rename(join(asideDir, file), join(storyDir, file));
    }
  }
  await fs.rm(asideDir, { recursive: true, force: true });
}

/** The directories that the story list shows too. One that cannot be read counts as empty. */
async function subdirectories(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err: unknown) {
    if (!isNotFound(err)) {
      log.warn("Cannot look for interrupted resends", { path: dir, error: errorMessage(err) });
    }
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !isReservedDirectoryName(e.name))
    .map((e) => join(dir, e.name));
}

/**
 * Recover every story after a restart. Must run before the server accepts requests, because it
 * takes no lock. A story that cannot be recovered is logged and does not stop the start.
 */
export async function recoverAllSetAside(playgroundDir: string): Promise<void> {
  for (const seriesDir of await subdirectories(playgroundDir)) {
    for (const storyDir of await subdirectories(seriesDir)) {
      try {
        await recoverSetAside(storyDir);
      } catch (err: unknown) {
        log.error("Failed to restore a chapter after an interrupted resend", {
          op: "rename",
          storyDir,
          error: errorMessage(err),
        });
      }
    }
  }
}
