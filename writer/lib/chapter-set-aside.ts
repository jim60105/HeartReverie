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

/** Last-chapter replacement under the story generation lock, or before listen on restart. */
import { randomUUID } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import fs, { type FileHandle } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { IncompleteReason } from "../types.ts";
import { markerBody, markerPath, parseMarker } from "./chapter-incomplete.ts";
import { createLogger } from "./logger.ts";
import { isValidParam } from "./middleware.ts";
import {
  type Authority,
  authority,
  createFile,
  current,
  directory,
  type Evidence,
  identity,
  inspect,
  type Journal,
  linkKnown,
  lookup,
  makePrivateDir,
  openKnown,
  originals,
  publish,
  readRecord,
  recordName,
  RecoveryConflict,
  requireSafe,
  storyIdentity,
  syncDir,
  verifyFile,
} from "./resend-journal.ts";
import { listChapterFiles } from "./story-chapter-io.ts";
import { stageResendUsage, USAGE_FILENAME } from "./usage.ts";

export { RecoveryConflict };
const log = createLogger("file");
const OUTPUT = "replacement";
const MARKER = "incomplete";
const USAGE = "usage";
/** Derived file that plugins may publish again during a resend, so no identity can be pinned. */
const STATUS = "current-status.yaml";

/** The chat pipeline holds this capability only after preparation has succeeded. */
export interface ResendTransaction {
  chapter: number;
  open(): Promise<FileHandle>;
  commit(reason?: IncompleteReason, signal?: AbortSignal): Promise<void>;
}

/** Bound diagnostics; never log raw records, file contents or exception paths. */
function report(operation: string, story: string): void {
  log.error("Resend recovery needs attention", { op: operation, story: story.slice(0, 128) });
}

/** Include both ends of a move in the preflight before scheduling any changes. */
async function locations(home: string, slot: string, expected: Evidence | string) {
  const id = typeof expected === "string" ? expected : expected.id;
  const live = await lookup(home);
  const atHome = !!live && identity(live) === id;
  const inWork = !!(await lookup(slot));
  const links = atHome && inWork ? 2 : 1;
  if (atHome) await verifyFile(home, expected, links);
  if (inWork) await verifyFile(slot, expected, links);
  return { atHome, inWork };
}

/** All paths derive from the configured root and authenticated identifiers. */
class Replacement {
  readonly home: string;
  readonly work: string;
  readonly output: string;
  readonly marker: string;
  readonly markerPin: string;
  #revision?: BigIntStats;
  readonly names: string[];
  readonly chapter: number;

  constructor(
    readonly store: Authority,
    readonly record: Journal,
  ) {
    this.home = join(store.root, record.series, record.story);
    this.work = join(store.dir, record.tx);
    this.output = join(this.home, record.replacement);
    this.marker = markerPath(this.home, record.chapter);
    this.markerPin = join(this.work, MARKER);
    this.names = originals(record.chapter, record.original, record.marker !== undefined);
    this.chapter = record.chapter;
  }

  /** Recheck the entire path chain and durable phase before every mutation. */
  async guard(allowMissing = false) {
    const r = this.record;
    const control = await current(this.store, r);
    requireSafe((await storyIdentity(this.store.root, r.series, r.story)) === r.storyId);
    const work = await directory(this.work, true);
    requireSafe(work === r.workId || (allowMissing && work === null));
    return { control, work };
  }

  /** Validate every slot, including absences, before touching even the first file. */
  async inventory(ready = false) {
    const r = this.record;
    const { work, control } = await this.guard(r.phase !== "pending");
    const remaining = new Set(work ? await fs.readdir(this.work) : []);
    const aliases = (await listChapterFiles(this.home)).filter(
      (name) => parseInt(name, 10) === r.chapter,
    );
    requireSafe(
      aliases.length <= 1 && aliases.every((name) => name === r.original || name === r.replacement),
    );
    const old = [];
    let rebuilt: string | null = null;
    for (const [index, name] of this.names.entries()) {
      const home = join(this.home, name);
      const slot = join(this.work, name);
      const expected = r.originals[index];
      if (r.phase === "committed") {
        // Plugins and usage append may have replaced live companions after commit.
        if (expected && remaining.delete(name)) await verifyFile(slot, expected);
        continue;
      }
      const pos = expected
        ? await locations(home, slot, expected)
        : { atHome: false, inWork: false };
      if (expected) {
        requireSafe(pos.atHome || pos.inWork);
        if (ready) requireSafe(!pos.atHome && pos.inWork);
        if (r.phase === "restored") requireSafe(pos.atHome && !pos.inWork);
        if (pos.inWork) remaining.delete(name);
        old.push({ home, slot, expected, ...pos });
      }
      const occupant = pos.atHome ? null : await lookup(home);
      if (occupant && r.phase === "pending" && name === STATUS) {
        requireSafe(occupant.isFile() && occupant.nlink === 1n);
        rebuilt = identity(occupant);
      } else if (occupant) {
        const staged =
          home === this.output
            ? r.output
            : home === this.marker
              ? r.marker
              : name === USAGE_FILENAME
                ? r.usage
                : null;
        requireSafe(r.phase === "pending" && staged);
        requireSafe(identity(occupant) === (typeof staged === "string" ? staged : staged.id));
      }
    }
    const pin = join(this.work, OUTPUT);
    const output = await locations(this.output, pin, r.final ?? r.output);
    if (output.inWork) remaining.delete(OUTPUT);
    if (r.phase === "committed") {
      requireSafe(output.atHome);
    } else {
      if (r.phase === "pending") requireSafe(output.inWork);
      if (ready) requireSafe(output.atHome);
      if (r.phase === "restored") requireSafe(!output.atHome);
      if (r.original !== r.replacement && !output.atHome) requireSafe(!(await lookup(this.output)));
    }
    const marker = r.marker
      ? await locations(this.marker, this.markerPin, r.finalMarker ?? r.marker)
      : null;
    if (marker) {
      if (marker.inWork) remaining.delete(MARKER);
      if (r.phase === "pending") requireSafe(marker.inWork);
      if (ready || r.phase === "restored") requireSafe(!marker.atHome);
      if (r.phase === "committed") {
        requireSafe(marker.atHome === !!r.finalMarker);
        if (r.finalMarker) {
          const live = await verifyFile(this.marker, r.finalMarker, marker.inWork ? 2 : 1);
          requireSafe(parseMarker(live.bytes, r.chapter, await lookup(this.output)));
        } else requireSafe(!(await lookup(this.marker)));
      }
    }
    const usagePath = join(this.home, USAGE_FILENAME);
    const usageSlot = join(this.work, USAGE);
    const usage =
      r.phase === "pending" && r.usage ? await locations(usagePath, usageSlot, r.usage) : null;
    if (usage?.inWork) remaining.delete(USAGE);
    if (ready && usage) requireSafe(usage.atHome && !usage.inWork);
    requireSafe(remaining.size === 0);
    return { old, output, marker, usage, usagePath, usageSlot, control, work, rebuilt };
  }

  /** Set aside without overwriting even a destination that appeared after preflight. */
  async prepare(): Promise<void> {
    const { old, usageSlot, usagePath } = await this.inventory();
    for (const { home, slot, expected } of old) await this.move(home, slot, expected);
    if (this.record.usage) await this.move(usageSlot, usagePath, this.record.usage);
    await this.sync();
  }

  /** Both links remain recoverable until the verified source is removed. */
  async move(from: string, to: string, expected: Evidence): Promise<void> {
    await this.guard();
    await linkKnown(from, to, expected);
    await this.unlink(from, expected, to);
  }

  /** Delete only a single verified file or one end of an exact pair. */
  async unlink(path: string, expected: Evidence | string, other?: string): Promise<void> {
    await this.guard();
    if (other) await verifyFile(other, expected, 2);
    await verifyFile(path, expected, other ? 2 : 1);
    await fs.unlink(path);
  }

  async sync(): Promise<void> {
    await syncDir(this.home);
    await syncDir(this.work);
  }

  /** Keep the private hard link as an inode pin until commit or restoration. */
  async open(): Promise<FileHandle> {
    const { old, output } = await this.inventory();
    requireSafe(!output.atHome && old.every((entry) => !entry.atHome));
    const pin = join(this.work, OUTPUT);
    const staged = await verifyFile(pin, this.record.output);
    requireSafe(staged.stat.size === 0n);
    await linkKnown(pin, this.output, staged.evidence);
    await this.guard();
    const live = await verifyFile(this.output, staged.evidence, 2);
    const file = await openKnown(this.output, live.stat, constants.O_WRONLY | constants.O_APPEND);
    try {
      this.#revision = await file.stat({ bigint: true });
      return file;
    } catch (err) {
      await file.close();
      throw err;
    }
  }

  /** Stage and sync the complete binding before making either new file authoritative. */
  async publishMarker(reason: IncompleteReason): Promise<Evidence> {
    const r = this.record;
    requireSafe(r.marker && this.#revision && identity(this.#revision) === r.output);
    const staged = await verifyFile(this.markerPin, r.marker);
    requireSafe(staged.stat.size === 0n);
    const file = await openKnown(this.markerPin, staged.stat, constants.O_WRONLY);
    try {
      await file.writeFile(markerBody(r.chapter, this.#revision, reason));
      await file.sync();
    } finally {
      await file.close();
    }
    const written = await verifyFile(this.markerPin, r.marker);
    requireSafe(parseMarker(written.bytes, r.chapter, this.#revision) === reason);
    await linkKnown(this.markerPin, this.marker, written.evidence);
    return written.evidence;
  }

  /** A phase switch is irrevocable, even if the subsequent directory sync fails. */
  async commit(reason?: IncompleteReason, signal?: AbortSignal): Promise<void> {
    await this.inventory(true);
    const finalMarker = reason ? await this.publishMarker(reason) : undefined;
    await this.sync();
    const final = (await verifyFile(this.output, this.record.output, 2)).evidence;
    if (finalMarker) await verifyFile(this.marker, finalMarker, 2);
    else requireSafe(!(await lookup(this.marker)));
    const committed: Journal = { ...this.record, phase: "committed", final, finalMarker };
    try {
      await publish(
        this.store,
        committed,
        this.record,
        reason === "interrupted" ? signal : undefined,
      );
    } catch (err) {
      // A rename may have succeeded despite a reported error. Never infer rollback from the error.
      const durable = await readRecord(this.store, recordName(committed.series, committed.story));
      if (durable?.record.phase !== "committed" || durable.record.tx !== committed.tx) throw err;
      report("commit-sync", recordName(committed.series, committed.story));
      return;
    }
    try {
      await new Replacement(this.store, committed).cleanup();
    } catch {
      report("cleanup", recordName(committed.series, committed.story));
    }
  }

  /** Undo only pending output and replay missing or half-finished restores. */
  async restore(): Promise<void> {
    const { old, output, marker, usage, usagePath, usageSlot, control, rebuilt } =
      await this.inventory();
    if (control.paired) await this.unlink(control.temp, control.evidence, control.path);
    if (rebuilt) await this.unlink(join(this.home, STATUS), rebuilt);
    if (marker?.atHome && this.record.marker)
      await this.unlink(this.marker, this.record.marker, this.markerPin);
    if (output.atHome) await this.unlink(this.output, this.record.output, join(this.work, OUTPUT));
    if (usage && this.record.usage) {
      if (usage.atHome)
        await this.unlink(usagePath, this.record.usage, usage.inWork ? usageSlot : undefined);
      if (usage.inWork) await this.unlink(usageSlot, this.record.usage);
    }
    for (const { home, slot, expected, atHome, inWork } of old) {
      if (!atHome) await this.move(slot, home, expected);
      else if (inWork) await this.unlink(slot, expected, home);
    }
    await this.sync();
    const restored: Journal = { ...this.record, phase: "restored" };
    await publish(this.store, restored, this.record);
    await new Replacement(this.store, restored).cleanup();
  }

  /** Validate the entire remaining subset, then remove individual entries and the record last. */
  async cleanup(): Promise<void> {
    const { work, output, marker } = await this.inventory();
    const r = this.record;
    if (work) {
      if (r.final) {
        for (const [index, name] of this.names.entries()) {
          const expected = r.originals[index];
          const slot = join(this.work, name);
          if (!expected || !(await lookup(slot))) continue;
          await verifyFile(this.output, r.final, output.inWork ? 2 : 1);
          if (r.finalMarker) await verifyFile(this.marker, r.finalMarker, marker?.inWork ? 2 : 1);
          await this.unlink(slot, expected);
        }
      }
      if (marker?.inWork && r.marker)
        await this.unlink(
          this.markerPin,
          r.finalMarker ?? r.marker,
          r.finalMarker ? this.marker : undefined,
        );
      if (output.inWork)
        await this.unlink(
          join(this.work, OUTPUT),
          r.final ?? r.output,
          r.final ? this.output : undefined,
        );
      await this.guard();
      await fs.rmdir(this.work);
      await syncDir(this.store.dir);
    }
    const { control } = await this.guard(true);
    await fs.unlink(control.path);
    await syncDir(this.store.dir);
  }
}

/** Resolve a record fully, or block writes to this story until it can be resolved. */
export async function recoverSetAside(
  dataRoot: string,
  series: string,
  story: string,
): Promise<void> {
  try {
    const root = resolve(dataRoot);
    const id = await storyIdentity(root, series, story);
    const store = await authority(root);
    if (!store) return;
    const found = await readRecord(store, recordName(series, story));
    if (!found) return;
    const { record } = found;
    requireSafe(record.series === series && record.story === story && id === record.storyId);
    const tx = new Replacement(store, record);
    if (record.phase === "pending") await tx.restore();
    else await tx.cleanup();
  } catch (err) {
    throw err instanceof RecoveryConflict ? err : new RecoveryConflict(err);
  }
}

/** Publish evidence before moving anything. Preparation owns rollback until handoff. */
export async function setAsideLastChapter(
  dataRoot: string,
  series: string,
  story: string,
): Promise<ResendTransaction | null> {
  await recoverSetAside(dataRoot, series, story);
  return await prepareReplacement(dataRoot, series, story);
}

/** Called under the story lock after recovery and generation preflight. */
export async function prepareReplacement(
  dataRoot: string,
  series: string,
  story: string,
): Promise<ResendTransaction | null> {
  const root = resolve(dataRoot);
  const storyId = await storyIdentity(root, series, story);
  if (!storyId) return null;
  const home = join(root, series, story);
  const chapters = await listChapterFiles(home);
  const original = chapters.at(-1);
  if (!original) return null;
  const chapter = parseInt(original, 10);
  requireSafe(
    Number.isSafeInteger(chapter) &&
      chapter > 0 &&
      chapters.filter((name) => parseInt(name, 10) === chapter).length === 1,
  );
  const entries = [];
  let ledger: string | null = null;
  let revision: BigIntStats | undefined;
  for (const name of originals(chapter, original)) {
    const found = await inspect(join(home, name));
    requireSafe(!found || found.stat.nlink === 1n);
    if (name === original) revision = found?.stat;
    if (found && join(home, name) === markerPath(home, chapter))
      requireSafe(parseMarker(found.bytes, chapter, revision));
    entries.push(found?.evidence ?? null);
    if (found && name === USAGE_FILENAME) ledger = stageResendUsage(found.bytes, chapter);
  }
  requireSafe(entries[0]);
  const store = await authority(root, true);
  requireSafe(store);
  const tx = randomUUID();
  const work = join(store.dir, tx);
  const workId = await makePrivateDir(work);
  const output = await createFile(join(work, OUTPUT), "", true);
  const marker = await createFile(join(work, MARKER), "", true);
  const usage = ledger === null ? null : await createFile(join(work, USAGE), ledger, true);
  await syncDir(work);
  await syncDir(store.dir);
  const record: Journal = {
    version: 1,
    server: store.id,
    series,
    story,
    storyId,
    tx,
    workId,
    temp: `${tx}.pending`,
    chapter,
    original,
    replacement: `${String(chapter).padStart(3, "0")}.md`,
    originals: entries,
    usage,
    output: output.id,
    marker: marker.id,
    phase: "pending",
    final: null,
  };
  const replacement = new Replacement(store, record);
  try {
    await publish(store, record);
    await replacement.prepare();
    return replacement;
  } catch (err) {
    try {
      const published = await readRecord(store, recordName(series, story));
      if (published?.record.tx === tx) await recoverSetAside(root, series, story);
    } catch (failure) {
      throw new RecoveryConflict(failure);
    }
    throw err;
  }
}

/** Legacy discovery is diagnostic only. Skip reserved and hidden listing entries. */
async function visible(dir: string): Promise<string[]> {
  try {
    if (!(await directory(dir))) return [];
    return (await fs.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isDirectory() && !e.name.startsWith(".") && isValidParam(e.name))
      .map((e) => e.name);
  } catch {
    report("list", "public");
    return [];
  }
}

/** Pre-listen writable startup. Discover records independently of public story listings. */
export async function recoverAllSetAside(dataRoot: string): Promise<void> {
  const root = resolve(dataRoot);
  try {
    const store = await authority(root);
    if (store) {
      for (const name of await fs.readdir(store.dir)) {
        if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
        try {
          const found = await readRecord(store, name);
          requireSafe(found);
          await recoverSetAside(root, found.record.series, found.record.story);
        } catch {
          report("recover", name);
        }
      }
    }
  } catch {
    report("list", "journal");
  }
  for (const series of await visible(root)) {
    for (const story of await visible(join(root, series))) {
      try {
        await storyIdentity(root, series, story);
      } catch {
        report("inspect", recordName(series, story));
      }
    }
  }
}
