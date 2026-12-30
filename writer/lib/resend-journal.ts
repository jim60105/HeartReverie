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

/** Server-owned evidence for one last-chapter replacement. Story files never authorize recovery. */
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import fs, { type FileHandle } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { ChatAbortError, ChatError } from "./chat-types.ts";
import { isNotFound } from "./errors.ts";
import { isValidParam, RESEND_ROOT } from "./middleware.ts";
import { USAGE_FILENAME } from "./usage.ts";

/** A request must not proceed until recovery has completed. */
export class RecoveryConflict extends ChatError {
  constructor(cause?: unknown) {
    super("conflict", "Story recovery required", 409);
    this.cause = cause;
  }
}

/** Fail closed on contradictory evidence. */
export function requireSafe(condition: unknown): asserts condition {
  if (!condition) throw new RecoveryConflict();
}

export interface Evidence {
  id: string;
  size: number;
  digest: string;
}

export interface Journal {
  version: 1;
  server: string;
  series: string;
  story: string;
  storyId: string;
  tx: string;
  workId: string;
  temp: string;
  chapter: number;
  original: string;
  replacement: string;
  originals: (Evidence | null)[];
  usage: Evidence | null;
  output: string;
  // Absent only in signed journals written before incomplete resends.
  marker?: string;
  finalMarker?: Evidence;
  phase: "pending" | "committed" | "restored";
  final: Evidence | null;
}

export interface Authority {
  root: string;
  dir: string;
  id: string;
  secret: string;
}

/** Only an absent optional leaf counts as a miss. */
export async function lookup(path: string): Promise<BigIntStats | null> {
  try {
    return await fs.lstat(path, { bigint: true });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Keep full device and inode precision even on large volumes. */
export function identity(stat: BigIntStats): string {
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}

/** Reject shared or foreign control files, including links to them. */
function privateMode(stat: BigIntStats, mode: number): void {
  requireSafe(Number(stat.uid) === process.geteuid?.() && (Number(stat.mode) & 0o7777) === mode);
}

/** Check directories one path component at a time, starting at the configured root. */
export async function directory(path: string, privateDir = false): Promise<string | null> {
  const stat = await lookup(path);
  if (!stat) return null;
  requireSafe(stat.isDirectory());
  if (privateDir) privateMode(stat, 0o700);
  return identity(stat);
}

/** Never treat even an empty directory or dangling legacy link as disposable. */
export async function storyIdentity(
  root: string,
  series: string,
  story: string,
): Promise<string | null> {
  for (const leaf of [series, story]) requireSafe(leaf && leaf !== "." && isValidParam(leaf));
  if (!(await directory(root)) || !(await directory(join(root, series)))) return null;
  const home = join(root, series, story);
  // A regular file in place of a story is absent for route-level existence
  // checks. A journal referring to that missing directory still conflicts.
  const stat = await lookup(home);
  if (!stat || stat.isFile()) return null;
  requireSafe(stat.isDirectory());
  const id = identity(stat);
  requireSafe(
    !(await lookup(join(home, "_resend"))) && !(await lookup(join(home, "_resend.discard"))),
  );
  return id;
}

/** Compare the descriptor with the lstat result before reading or writing it. */
export async function openKnown(
  path: string,
  stat: BigIntStats,
  flags: number,
): Promise<FileHandle> {
  const file = await fs.open(path, flags | constants.O_NOFOLLOW);
  try {
    const actual = await file.stat({ bigint: true });
    requireSafe(
      identity(actual) === identity(stat) &&
        actual.nlink === stat.nlink &&
        actual.mode === stat.mode,
    );
    return file;
  } catch (err) {
    await file.close();
    throw err;
  }
}

/** Sync a directory without following a substituted link. */
export async function syncDir(path: string): Promise<void> {
  const stat = await lookup(path);
  requireSafe(stat);
  requireSafe(stat.isDirectory());
  const dir = await openKnown(path, stat, constants.O_DIRECTORY | constants.O_RDONLY);
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

/** Read only regular files. Two links require a later check of both recorded endpoints. */
export async function inspect(path: string, control = false) {
  const stat = await lookup(path);
  if (!stat) return null;
  requireSafe(stat.isFile() && (stat.nlink === 1n || stat.nlink === 2n));
  if (control) privateMode(stat, 0o600);
  const file = await openKnown(path, stat, constants.O_RDONLY);
  try {
    const bytes = await file.readFile();
    const evidence = {
      id: identity(stat),
      size: bytes.length,
      digest: createHash("sha256").update(bytes).digest("hex"),
    };
    requireSafe(BigInt(bytes.length) === stat.size);
    return { stat, evidence, bytes };
  } finally {
    await file.close();
  }
}

/** Mutable output is identified by its pinned inode until commit. */
export async function verifyFile(path: string, expected: Evidence | string, links = 1) {
  const found = await inspect(path);
  requireSafe(found && found.stat.nlink === BigInt(links));
  if (typeof expected === "string") requireSafe(found.evidence.id === expected);
  else
    requireSafe(
      found.evidence.id === expected.id &&
        found.evidence.size === expected.size &&
        found.evidence.digest === expected.digest,
    );
  return found;
}

/** Exclusive publication. A crash may leave precisely this pair of names. */
export async function linkKnown(
  from: string,
  to: string,
  expected: Evidence | string,
): Promise<void> {
  await verifyFile(from, expected);
  await fs.link(from, to);
  await verifyFile(from, expected, 2);
  await verifyFile(to, expected, 2);
}

/** Write all bytes and close successfully before publishing a name. */
export async function createFile(path: string, body: string, shared = false): Promise<Evidence> {
  const file = await fs.open(path, "wx", 0o600);
  try {
    if (shared) await file.chmod(0o664);
    await file.writeFile(body);
    await file.sync();
    const stat = await file.stat({ bigint: true });
    const evidence = {
      id: identity(stat),
      size: Buffer.byteLength(body),
      digest: createHash("sha256").update(body).digest("hex"),
    };
    await verifyFile(path, evidence);
    return evidence;
  } finally {
    await file.close();
  }
}

const initializing = new Map<string, Promise<Authority | null>>();

/** A setgid data volume can add 02000 even to a requested 0700. Never chmod existing storage. */
export async function makePrivateDir(path: string): Promise<string> {
  await fs.mkdir(path, { mode: 0o700 });
  const stat = await lookup(path);
  requireSafe(stat);
  requireSafe(stat.isDirectory() && Number(stat.uid) === process.geteuid?.());
  if ((Number(stat.mode) & 0o7777) !== 0o700) {
    const dir = await openKnown(path, stat, constants.O_DIRECTORY | constants.O_RDONLY);
    try {
      await dir.chmod(0o700);
      await dir.sync();
    } finally {
      await dir.close();
    }
  }
  const id = await directory(path, true);
  requireSafe(id && id === identity(stat));
  return id;
}

/** Never initialize a directory that already existed without a valid server identity. */
async function load(root: string, create: boolean): Promise<Authority | null> {
  if (!(await directory(root))) return null;
  const dir = join(root, RESEND_ROOT);
  const path = join(dir, "identity");
  let id = await directory(dir, true);
  if (!id) {
    if (!create) return null;
    id = await makePrivateDir(dir);
    await createFile(path, randomBytes(32).toString("hex"));
    await syncDir(dir);
    await syncDir(root);
  }
  const key = await inspect(path, true);
  requireSafe(key?.stat.nlink === 1n);
  const secret = key.bytes.toString();
  requireSafe(/^[a-f0-9]{64}$/.test(secret));
  return { root, dir, id, secret };
}

/** Share initialization across stories, never cache trust across requests. */
export async function authority(dataRoot: string, create = false): Promise<Authority | null> {
  const root = resolve(dataRoot);
  // A creator must also wait for a read already probing an absent root. Otherwise
  // the reader could see mkdir before the creator has published the identity.
  while (initializing.has(root)) {
    const active = await initializing.get(root);
    if (active || !create) return active ?? null;
  }
  const promise = load(root, create);
  initializing.set(root, promise);
  try {
    return await promise;
  } finally {
    initializing.delete(root);
  }
}

/** Encode each component independently so ambiguous concatenations never share a key. */
export function recordName(series: string, story: string): string {
  const hash = createHash("sha256");
  for (const part of [series, story]) hash.update(`${Buffer.byteLength(part)}:`).update(part);
  return `${hash.digest("hex")}.json`;
}

/** Exact fixed inventory. No filename supplied by a story manifest is used. */
export function originals(chapter: number, original: string, includeMarker = true): string[] {
  const padded = String(chapter).padStart(3, "0");
  return [
    original,
    `${padded}-state.yaml`,
    `${padded}-state-diff.yaml`,
    "current-status.yaml",
    USAGE_FILENAME,
    ...(includeMarker ? [`${padded}-incomplete.json`] : []),
  ];
}

/** Bind the payload to this account's private store, independently of all story content. */
function seal(store: Authority, body: string): string {
  return createHmac("sha256", store.secret).update(store.id).update(body).digest("hex");
}

/** Authenticate bytes before interpreting identifiers or constructing any story path. */
export async function readRecord(store: Authority, name: string) {
  requireSafe(/^[a-f0-9]{64}\.json$/.test(name));
  requireSafe((await directory(store.root)) && (await directory(store.dir, true)) === store.id);
  const path = join(store.dir, name);
  const file = await inspect(path, true);
  if (!file) return null;
  const raw = file.bytes.toString();
  const body = raw.slice(65);
  requireSafe(raw.slice(0, 65) === `${seal(store, body)}\n`);
  const record: Journal = JSON.parse(body);
  const { series, story, tx, chapter, original, phase } = record;
  requireSafe(
    record.version === 1 && record.server === store.id && name === recordName(series, story),
  );
  requireSafe(/^[a-f0-9-]{36}$/.test(tx) && record.temp === `${tx}.pending`);
  requireSafe(
    Number.isSafeInteger(chapter) &&
      chapter > 0 &&
      /^\d+\.md$/.test(original) &&
      parseInt(original, 10) === chapter,
  );
  requireSafe(record.replacement === `${String(chapter).padStart(3, "0")}.md`);
  requireSafe(
    record.originals.length === originals(chapter, original, record.marker !== undefined).length &&
      record.originals[0],
  );
  requireSafe(phase === "pending" || phase === "committed" || phase === "restored");
  requireSafe(phase === "committed" ? record.final?.id === record.output : record.final === null);
  if (record.finalMarker)
    requireSafe(phase === "committed" && record.finalMarker.id === record.marker);
  const temp = join(store.dir, record.temp);
  const paired = file.stat.nlink === 2n;
  if (paired) {
    requireSafe(phase === "pending");
    await verifyFile(temp, file.evidence, 2);
  } else requireSafe(!(await lookup(temp)));
  return { record, path, temp, paired, evidence: file.evidence };
}

/** Recheck the durable transaction and phase at the point of use. */
export async function current(store: Authority, record: Journal) {
  const checked = await authority(store.root);
  requireSafe(checked?.id === store.id && checked.secret === store.secret);
  const found = await readRecord(store, recordName(record.series, record.story));
  requireSafe(found && JSON.stringify(found.record) === JSON.stringify(record));
  return found;
}

/** Only phase transitions may replace an existing verified record. */
export async function publish(
  store: Authority,
  record: Journal,
  previous?: Journal,
  signal?: AbortSignal,
): Promise<void> {
  const path = join(store.dir, recordName(record.series, record.story));
  const temp = join(store.dir, previous ? `${randomUUID()}.tmp` : record.temp);
  const body = JSON.stringify(record);
  const evidence = await createFile(temp, `${seal(store, body)}\n${body}`);
  if (previous) {
    requireSafe(!(await current(store, previous)).paired);
    await verifyFile(temp, evidence);
    if (signal?.aborted) {
      await fs.unlink(temp);
      throw new ChatAbortError("Generation aborted by client");
    }
    await fs.rename(temp, path);
  } else {
    await linkKnown(temp, path, evidence);
    await fs.unlink(temp);
  }
  await syncDir(store.dir);
}
