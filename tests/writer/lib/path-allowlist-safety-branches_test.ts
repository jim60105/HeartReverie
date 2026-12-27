// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Branch coverage for writer/lib/path-allowlist.ts + writer/lib/path-safety.ts.

import fs from "node:fs/promises";
import { dirname, join } from "node:path";
import { assert, assertEquals, assertRejects } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import {
  getHardcodedPathRoots,
  intersectXPathRoots,
  resolveDisplayRoot,
  resolveDisplayRoots,
  validatePathValue,
} from "../../../writer/lib/path-allowlist.ts";
import {
  atomicWriteWithBackup,
  isPathContained,
  PathSafetyError,
} from "../../../writer/lib/path-safety.ts";

test("getHardcodedPathRoots: returns 3 templated roots", () => {
  const roots = getHardcodedPathRoots("my-plug");
  assertEquals(roots.length, 3);
  assert(roots[2]?.includes("my-plug"));
});

test("resolveDisplayRoot + resolveDisplayRoots: trim trailing slash", () => {
  const root = resolveDisplayRoot("/srv", "playground/lore/");
  assert(root.endsWith("playground/lore"));
  const list = resolveDisplayRoots(["playground/a/", "playground/b"], "/srv");
  assertEquals(list.length, 2);
});

test("intersectXPathRoots: null xPathRoots returns full hardcoded list", () => {
  const out = intersectXPathRoots(["a/", "b/"], null);
  assertEquals(out, ["a/", "b/"]);
});

test("intersectXPathRoots: respects user opt-in subset, normalises slash", () => {
  const out = intersectXPathRoots(["a/", "b/", "c/"], ["a", "c/"]);
  assertEquals(out, ["a/", "c/"]);
});

test("validatePathValue: empty string rejected", async () => {
  const r = await validatePathValue("", ["/tmp"], "/tmp");
  assert(!r.ok);
  if (!r.ok) assertEquals(r.reason, "empty");
});

test("validatePathValue: absolute path rejected", async () => {
  const r = await validatePathValue("/etc/passwd", ["/tmp"], "/tmp");
  assert(!r.ok);
  if (!r.ok) assertEquals(r.reason, "absolute");
});

test("validatePathValue: parent traversal rejected", async () => {
  const r = await validatePathValue("../etc", ["/tmp"], "/tmp");
  assert(!r.ok);
  if (!r.ok) assertEquals(r.reason, "parent-traversal");
});

test("validatePathValue: existing path inside root passes", async () => {
  const tmp = await makeTempDir({ prefix: "pa-ok-" });
  try {
    const root = join(tmp, "playground", "lore");
    await fs.mkdir(root, { recursive: true });
    const file = join(root, "x.md");
    await fs.writeFile(file, "hi");
    const r = await validatePathValue("playground/lore/x.md", [root], tmp);
    assert(r.ok);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("validatePathValue: candidate ancestor resolved when leaf missing", async () => {
  const tmp = await makeTempDir({ prefix: "pa-leaf-" });
  try {
    const root = join(tmp, "playground", "lore");
    await fs.mkdir(root, { recursive: true });
    const r = await validatePathValue(
      "playground/lore/not-yet-created.md",
      [root],
      tmp,
    );
    assert(r.ok);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("validatePathValue: outside allowlist rejected", async () => {
  const tmp = await makeTempDir({ prefix: "pa-out-" });
  try {
    const root = join(tmp, "playground", "lore");
    const other = join(tmp, "elsewhere");
    await fs.mkdir(root, { recursive: true });
    await fs.mkdir(other, { recursive: true });
    const r = await validatePathValue("elsewhere/x.md", [root], tmp);
    assert(!r.ok);
    if (!r.ok) assertEquals(r.reason, "outside-allowlist");
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("validatePathValue: nonexistent root falls back to lexical match", async () => {
  // Use a never-existing root path so the realPath() catch branch executes.
  const tmp = await makeTempDir({ prefix: "pa-no-root-" });
  try {
    const fakeRoot = join(tmp, "does-not-exist");
    // Place a real file outside fakeRoot; nothing should match.
    await fs.writeFile(join(tmp, "x.md"), "hi");
    const r = await validatePathValue("x.md", [fakeRoot], tmp);
    assert(!r.ok);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("isPathContained: equal + descendant + sibling", () => {
  assert(isPathContained("/a/b", "/a/b"));
  assert(isPathContained("/a/b", "/a/b/c"));
  assert(!isPathContained("/a/b", "/a/bb"));
  assert(!isPathContained("/a/b", "/x"));
});

test("atomicWriteWithBackup: parent-missing when allowedBase absent", async () => {
  await assertRejects(
    () =>
      atomicWriteWithBackup(
        "/tmp/never-1/file.txt",
        "x",
        "/tmp/does-not-exist-allowed-base-xxx",
      ),
    PathSafetyError,
    "allowedBase does not exist",
  );
});

test("atomicWriteWithBackup: parent-missing when target dir absent", async () => {
  const base = await makeTempDir({ prefix: "aw-base-" });
  try {
    await assertRejects(
      () =>
        atomicWriteWithBackup(
          join(base, "no-such-dir", "file.txt"),
          "x",
          base,
        ),
      PathSafetyError,
      "target parent does not exist",
    );
  } finally {
    await fs.rm(base, { recursive: true });
  }
});

test("atomicWriteWithBackup: containment violation when target outside base", async () => {
  const base = await makeTempDir({ prefix: "aw-cv-base-" });
  const outside = await makeTempDir({ prefix: "aw-cv-out-" });
  try {
    await assertRejects(
      () =>
        atomicWriteWithBackup(
          join(outside, "file.txt"),
          "x",
          base,
        ),
      PathSafetyError,
      "escapes allowed base",
    );
  } finally {
    await fs.rm(base, { recursive: true });
    await fs.rm(outside, { recursive: true });
  }
});

test("atomicWriteWithBackup: symlink target is rejected", async () => {
  const base = await makeTempDir({ prefix: "aw-sl-" });
  try {
    const real = join(base, "real.txt");
    const link = join(base, "link.txt");
    await fs.writeFile(real, "real");
    await fs.symlink(real, link);
    await assertRejects(
      () => atomicWriteWithBackup(link, "x", base),
      PathSafetyError,
      "refusing to write through symlink",
    );
  } finally {
    await fs.rm(base, { recursive: true });
  }
});

test("atomicWriteWithBackup: writes new file (no backup)", async () => {
  const base = await makeTempDir({ prefix: "aw-new-" });
  try {
    const target = join(base, "new.txt");
    const r = await atomicWriteWithBackup(target, "hello", base);
    assertEquals(r.ok, true);
    assertEquals(r.backupPath, null);
    assertEquals(await fs.readFile(target, "utf8"), "hello");
  } finally {
    await fs.rm(base, { recursive: true });
  }
});

test("atomicWriteWithBackup: existing target produces .bak", async () => {
  const base = await makeTempDir({ prefix: "aw-bak-" });
  try {
    const target = join(base, "x.txt");
    await fs.writeFile(target, "v1");
    const r1 = await atomicWriteWithBackup(target, "v2", base);
    assertEquals(r1.backupPath, target + ".bak");
    assertEquals(await fs.readFile(target, "utf8"), "v2");
    assertEquals(await fs.readFile(target + ".bak", "utf8"), "v1");

    // Second write rotates the old .bak to a timestamped name and replaces it.
    const r2 = await atomicWriteWithBackup(target, "v3", base);
    assertEquals(r2.backupPath, target + ".bak");
    assertEquals(await fs.readFile(target + ".bak", "utf8"), "v2");
    // At least one rotated backup file should exist.
    let rotated = 0;
    for (const entry of await fs.readdir(dirname(target), { withFileTypes: true })) {
      if (entry.name.startsWith("x.txt.bak.")) rotated++;
    }
    assert(rotated >= 1, "expected timestamped rotated backup to exist");
  } finally {
    await fs.rm(base, { recursive: true });
  }
});
