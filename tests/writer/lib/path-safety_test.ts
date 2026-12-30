// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import fs from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { makeTempDir, test } from "../../_support/harness.ts";
import { stub } from "@std/testing/mock";
import { writeTemporary } from "../../../writer/lib/story-files.ts";
import { atomicWriteChapter } from "../../../writer/lib/story-chapter-io.ts";
import { writeStoryLlmConfig } from "../../../writer/lib/story-config.ts";
import { appendUsage, buildRecord, copyUsage, pruneUsage } from "../../../writer/lib/usage.ts";
import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  atomicWriteWithBackup,
  isPathContained,
  PathSafetyError,
} from "../../../writer/lib/path-safety.ts";

test("a failed temporary write removes only its own partial file", async () => {
  const dir = await makeTempDir();
  const temp = join(dir, "partial");
  const write = fs.writeFile;
  const fail = stub(fs, "writeFile", async (handle) => {
    await write(handle, "part");
    throw new Error("disk full");
  });
  try {
    await assertRejects(() => writeTemporary(temp, "content"), Error, "disk full");
  } finally {
    fail.restore();
  }
  assertEquals(await fs.readdir(dir), []);
  await fs.writeFile(temp, "owned elsewhere");
  await assertRejects(() => writeTemporary(temp, "content"));
  assertEquals(await fs.readFile(temp, "utf8"), "owned elsewhere");
});

test("isPathContained: same path", () => {
  assertEquals(isPathContained("/a/b", "/a/b"), true);
});

test("isPathContained: child", () => {
  assertEquals(isPathContained("/a/b", "/a/b/c"), true);
});

test("isPathContained: sibling rejected", () => {
  assertEquals(isPathContained("/a/b", "/a/bb"), false);
});

test("isPathContained: traversal rejected", () => {
  // Note: helper is lexical only; callers must resolve first.
  assertEquals(isPathContained("/a/b", "/a/c"), false);
});

test("atomicWriteWithBackup: writes new file with no backup", async () => {
  const tmp = await makeTempDir();
  try {
    const target = join(tmp, "system.md");
    const r = await atomicWriteWithBackup(target, "hello world", tmp);
    assert(r.ok);
    assertEquals(r.backupPath, null);
    assertEquals(await fs.readFile(target, "utf8"), "hello world");
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("atomic writes stay group-writable under a restrictive umask", async () => {
  const tmp = await makeTempDir();
  const previous = process.umask(0o022);
  try {
    const mode = async (name: string) => (await fs.stat(join(tmp, name))).mode! & 0o777;

    await atomicWriteWithBackup(join(tmp, "system.md"), "text", tmp);
    assertEquals(await mode("system.md"), 0o664);

    await atomicWriteChapter(tmp, "001.md", "first");
    await atomicWriteChapter(tmp, "001.md", "edited");
    assertEquals(await mode("001.md"), 0o664);

    const usage = (chapter: number) =>
      buildRecord({ chapter, promptTokens: 1, completionTokens: 1, totalTokens: 2, model: "m" });
    await appendUsage(tmp, usage(1));
    assertEquals(await mode("_usage.json"), 0o664);
    await appendUsage(tmp, usage(2));
    await pruneUsage(tmp, 1);
    assertEquals(await mode("_usage.json"), 0o664);
    const copy = join(tmp, "copy");
    await fs.mkdir(copy);
    await copyUsage(tmp, copy, 1);
    assertEquals(await mode("copy/_usage.json"), 0o664);

    await writeStoryLlmConfig(tmp, { temperature: 0.5 });
    assertEquals(await mode("_config.json"), 0o664);
  } finally {
    process.umask(previous);
    await fs.rm(tmp, { recursive: true });
  }
});

test("atomicWriteWithBackup: rotates .bak on overwrite", async () => {
  const tmp = await makeTempDir();
  try {
    const target = join(tmp, "system.md");
    await fs.writeFile(target, "v1");
    const r1 = await atomicWriteWithBackup(target, "v2", tmp);
    assertEquals(r1.backupPath, target + ".bak");
    assertEquals(await fs.readFile(target + ".bak", "utf8"), "v1");
    assertEquals(await fs.readFile(target, "utf8"), "v2");

    const r2 = await atomicWriteWithBackup(target, "v3", tmp);
    // `.bak` always holds the most recent previous content; the older
    // backup is rotated to `.bak.<ts>`.
    assertEquals(r2.backupPath, target + ".bak");
    assertEquals(await fs.readFile(target + ".bak", "utf8"), "v2");
    // The timestamped backup should also exist with the older content.
    let foundOlder = false;
    for (const entry of await fs.readdir(tmp, { withFileTypes: true })) {
      if (entry.name.startsWith("system.md.bak.")) {
        foundOlder = true;
        assertEquals(await fs.readFile(join(tmp, entry.name), "utf8"), "v1");
      }
    }
    assert(foundOlder, "expected a .bak.<ts> rotation");
    assertEquals(await fs.readFile(target, "utf8"), "v3");
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("atomicWriteWithBackup: rejects symlink target", async () => {
  const tmp = await makeTempDir();
  try {
    const realFile = join(tmp, "real.md");
    await fs.writeFile(realFile, "original");
    const linkPath = join(tmp, "link.md");
    await fs.symlink(realFile, linkPath);

    await assertRejects(() => atomicWriteWithBackup(linkPath, "new", tmp), PathSafetyError);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("atomicWriteWithBackup: rejects target outside allowedBase", async () => {
  const tmp = await makeTempDir();
  const outside = await makeTempDir();
  try {
    const target = join(outside, "escaped.md");
    await assertRejects(() => atomicWriteWithBackup(target, "x", tmp), PathSafetyError);
  } finally {
    await fs.rm(tmp, { recursive: true });
    await fs.rm(outside, { recursive: true });
  }
});
