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

import type { BigIntStats } from "node:fs";
import fs from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { createLogger } from "./logger.ts";
import type { IncompleteReason } from "../types.ts";
import {
  authority,
  inspect,
  lookup,
  readRecord,
  recordName,
  RecoveryConflict,
  requireSafe,
  syncDir,
  verifyFile,
} from "./resend-journal.ts";

/** The second binding spans a chapter rename during append, insert or branch. */
export function markerPath(dir: string, chapter: number): string {
  return join(dir, `${String(chapter).padStart(3, "0")}-incomplete.json`);
}

/** Keep bigint device and inode values lossless across JSON round trips. */
export function markerBody(chapter: number, stat: BigIntStats, reason: IncompleteReason): string {
  return JSON.stringify({
    version: 1,
    chapter,
    revision: { dev: String(stat.dev), ino: String(stat.ino) },
    reason,
  });
}

/** Reject ambiguous ownership. A valid but superseded binding is harmless on reads. */
export function parseMarker(
  bytes: Buffer,
  chapter: number,
  stat?: BigIntStats | null,
): IncompleteReason | undefined {
  let marker: {
    version?: unknown;
    chapter?: unknown;
    revision?: { dev?: unknown; ino?: unknown };
    reason?: unknown;
  } | null;
  try {
    marker = JSON.parse(bytes.toString());
  } catch (err) {
    throw new RecoveryConflict(err);
  }
  const revision = marker?.revision;
  const reason = marker?.reason;
  requireSafe(
    marker?.version === 1 &&
      marker.chapter === chapter &&
      Object.keys(marker).length === 4 &&
      typeof revision?.dev === "string" &&
      typeof revision.ino === "string" &&
      Object.keys(revision).length === 2 &&
      /^(0|[1-9]\d*)$/.test(revision.dev) &&
      /^[1-9]\d*$/.test(revision.ino) &&
      (reason === "content_filter" || reason === "provider_incomplete" || reason === "interrupted"),
  );
  if (revision.dev === String(stat?.dev) && revision.ino === String(stat?.ino)) return reason;
  return undefined;
}

/** A committed replacement can still have its private recovery link until cleanup succeeds. */
async function committedPin(dir: string, chapter: number, path: string, stat: BigIntStats) {
  const series = basename(dirname(dir));
  const name = basename(dir);
  const store = await authority(dirname(dirname(dir)));
  requireSafe(store);
  const row = await readRecord(store, recordName(series, name));
  requireSafe(row && row.record.chapter === chapter);
  const r = row.record;
  if (r.phase === "pending") return false;
  requireSafe(r.final && r.finalMarker);
  const output = await verifyFile(join(dir, r.replacement), r.final, Number(stat.nlink));
  requireSafe(output.stat.dev === stat.dev && output.stat.ino === stat.ino);
  await verifyFile(join(store.dir, r.tx, "incomplete"), r.finalMarker, 2);
  await verifyFile(path, r.finalMarker, 2);
  return true;
}

/** Reads never mutate. Under the story lock settle a handoff or remove obsolete bindings before inode reuse. */
export async function chapterReason(
  dir: string,
  chapter: number,
  stat: BigIntStats | null,
  settle: boolean | "published" = false,
) {
  const path = markerPath(dir, chapter);
  // Inspect the staging name first: promotion between these reads can expose
  // the same binding twice, but cannot make a new revision appear complete.
  const next = await inspect(`${path}.next`);
  const current = await inspect(path);
  if (!current && !next) return undefined;
  if (current && current.stat.nlink !== 1n) {
    requireSafe(!settle && stat && !next);
    if (!(await committedPin(dir, chapter, path, stat))) return undefined;
  }
  requireSafe(!next || next.stat.nlink === 1n);
  const oldReason = current && parseMarker(current.bytes, chapter, stat);
  const newReason = next && parseMarker(next.bytes, chapter, stat);
  requireSafe(!oldReason || !newReason || (!settle && current?.evidence.id === next?.evidence.id));
  if (settle) {
    if (current) await verifyFile(path, current.evidence);
    if (next) {
      await verifyFile(`${path}.next`, next.evidence);
      if (newReason) {
        if (!current) requireSafe(!(await lookup(path)));
        try {
          await fs.rename(`${path}.next`, path);
        } catch (err) {
          // Publication already succeeded. Retry promotion under the next mutation lock
          // only if the durable staged binding is still intact and readable.
          if (settle !== "published") throw err;
          await verifyFile(`${path}.next`, next.evidence);
          createLogger("file").warn("Chapter marker promotion pending", { chapter });
          return newReason;
        }
      } else await fs.unlink(`${path}.next`);
    }
    if (current && !oldReason && !newReason) await fs.unlink(path);
    if (next || !oldReason) await syncDir(dir);
  }
  return newReason || oldReason || undefined;
}
