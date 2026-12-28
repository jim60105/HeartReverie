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
import { errorMessage } from "./errors.ts";
import { createLogger } from "./logger.ts";

const log = createLogger("file");

/** Mode of the story data files: the container's shared group may write them. */
const SHARED_FILE_MODE = 0o664;

/**
 * Give a file that was just written the mode `0o664`, which the umask may have
 * narrowed when the file was created.
 *
 * Only the owner of a file may change its mode, but the shared group lets
 * another UID write it. The content is saved by then, so a failure is logged
 * and never thrown.
 */
export async function ensureSharedFileMode(path: string): Promise<void> {
  try {
    const { mode } = await fs.stat(path);
    if ((mode & 0o777) === SHARED_FILE_MODE) return;
    await fs.chmod(path, SHARED_FILE_MODE);
  } catch (err: unknown) {
    log.warn("Could not make the file group-writable", {
      op: "chmod",
      path,
      error: errorMessage(err),
    });
  }
}
