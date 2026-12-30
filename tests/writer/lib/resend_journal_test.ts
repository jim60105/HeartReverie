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
import { join } from "node:path";
import { assert, assertEquals, assertRejects } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import {
  RecoveryConflict,
  recoverAllSetAside,
  recoverSetAside,
  setAsideLastChapter,
} from "../../../writer/lib/chapter-set-aside.ts";
import { createSafePath, isValidParam, RESEND_ROOT } from "../../../writer/lib/middleware.ts";
import { authority, recordName } from "../../../writer/lib/resend-journal.ts";

/** Capture names, content, identity and aliases without following a link, even a dangling one. */
async function snapshot(dir: string) {
  const files: Record<string, unknown> = {};
  async function walk(path: string) {
    const stat = await fs.lstat(path);
    files[path] = [
      stat.ino,
      stat.nlink,
      stat.mode,
      stat.isSymbolicLink()
        ? await fs.readlink(path)
        : stat.isFile()
          ? await fs.readFile(path, "hex")
          : null,
    ];
    if (stat.isDirectory()) for (const leaf of await fs.readdir(path)) await walk(join(path, leaf));
  }
  await walk(dir);
  return files;
}

async function fixture() {
  const base = await makeTempDir({ prefix: "resend-integrity-" });
  const root = join(base, "data");
  const home = join(root, "a", "b");
  const store = join(root, RESEND_ROOT);
  const sentinel = join(base, "outside");
  await fs.mkdir(home, { recursive: true });
  await fs.writeFile(sentinel, "outside");
  for (const name of [
    "001.md",
    "2.md",
    "002-state.yaml",
    "002-state-diff.yaml",
    "current-status.yaml",
    "unrelated",
  ]) {
    await fs.writeFile(join(home, name), name);
  }
  await fs.writeFile(join(home, "_usage.json"), "[ ]\n");
  return { root, home, store, base, sentinel };
}

/** Restart, request retry and a fresh resend must all preserve the evidence. */
async function blocked(base: string, root: string) {
  const before = await snapshot(base);
  await recoverAllSetAside(root);
  await assertRejects(() => recoverSetAside(root, "a", "b"), RecoveryConflict);
  await assertRejects(() => setAsideLastChapter(root, "a", "b"), RecoveryConflict);
  assertEquals(await snapshot(base), before);
}

async function pending() {
  const data = await fixture();
  const { root, store } = data;
  const tx = await setAsideLastChapter(root, "a", "b");
  assert(tx);
  const file = await tx.open();
  await file.writeFile("incomplete");
  await file.close();
  const record = join(store, recordName("a", "b"));
  const work = join(
    store,
    (await fs.readdir(store, { withFileTypes: true })).find((e) => e.isDirectory())!.name,
  );
  return { ...data, record, work };
}

test("unsafe journal or inventory blocks recovery before the first mutation", async (t) => {
  type Data = Awaited<ReturnType<typeof pending>>;
  const cases: Record<string, (data: Data) => Promise<unknown>> = {
    "forged phase": async ({ record }) =>
      fs.writeFile(
        record,
        (await fs.readFile(record, "utf8")).replace('"phase":"pending"', '"phase":"committed"'),
      ),
    "wrong story": async ({ root, store, record }) => {
      const other = join(root, "a", "other");
      await fs.mkdir(other);
      await fs.writeFile(join(other, "001.md"), "another");
      await setAsideLastChapter(root, "a", "other");
      const foreign = join(store, recordName("a", "other"));
      await fs.rename(foreign, record);
    },
    "changed last digest": ({ work }) => fs.writeFile(join(work, "_usage.json"), "[  ]"),
    "same bytes different inode": async ({ work, base }) => {
      const path = join(work, "2.md");
      await fs.rename(path, join(base, "original"));
      await fs.writeFile(path, "2.md");
    },
    "unexpected backup": ({ work }) => fs.writeFile(join(work, "notes"), "keep"),
    "ambiguous target": ({ home }) => fs.writeFile(join(home, "02.md"), "keep"),
    "link at status": ({ home, sentinel }) =>
      fs.symlink(sentinel, join(home, "current-status.yaml")),
    "dangling link at status": ({ home, base }) =>
      fs.symlink(join(base, "missing"), join(home, "current-status.yaml")),
    "directory at status": ({ home }) => fs.mkdir(join(home, "current-status.yaml")),
    "status with two links": ({ home, sentinel }) =>
      fs.link(sentinel, join(home, "current-status.yaml")),
    "foreign state": ({ home }) => fs.writeFile(join(home, "002-state.yaml"), "keep"),
    "nonregular file": ({ home }) => fs.mkdir(join(home, "002-state.yaml")),
    "alias to backup": ({ work, base }) => fs.link(join(work, "2.md"), join(base, "alias")),
    "alias to output": ({ home, base }) => fs.link(join(home, "002.md"), join(base, "alias")),
    "unsafe permissions": ({ store }) => fs.chmod(store, 0o755),
    "shared record": ({ record }) => fs.chmod(record, 0o644),
    "shared identity": ({ store }) => fs.chmod(join(store, "identity"), 0o640),
    "missing work": ({ work, base }) => fs.rename(work, join(base, "missing")),
    "new story at old path": async ({ home, base }) => {
      await fs.rename(home, join(base, "moved"));
      await fs.mkdir(home);
    },
    "swapped work": async ({ work, base }) => {
      const swapped = join(base, "swapped");
      await fs.mkdir(swapped, { mode: 0o700 });
      for (const entry of await fs.readdir(work))
        await fs.rename(join(work, entry), join(swapped, entry));
      await fs.rmdir(work);
      await fs.rename(swapped, work);
    },
  };
  for (const [reason, change] of Object.entries(cases))
    await t.step(reason, async () => {
      const data = await pending();
      await change(data);
      await blocked(data.base, data.root);
    });
  for (const component of [
    "root",
    "series",
    "home",
    "store",
    "record",
    "identity",
    "work",
    "backup",
    "output",
    "usage",
  ])
    await t.step(`link at ${component}`, async () => {
      const { base, root, home, store, record, work } = await pending();
      const path = {
        root,
        series: join(root, "a"),
        home,
        store,
        record,
        identity: join(store, "identity"),
        work,
        backup: join(work, "2.md"),
        output: join(home, "002.md"),
        usage: join(home, "_usage.json"),
      }[component]!;
      const elsewhere = join(base, "external");
      await fs.rename(path, elsewhere);
      await fs.symlink(elsewhere, path);
      await blocked(base, root);
    });
});

test("a restart replaces a rebuilt status file with the one from before the resend", async (t) => {
  for (const previous of [true, false])
    for (const opened of [true, false])
      await t.step(`previous status: ${previous}, output opened: ${opened}`, async () => {
        const { root, home } = await fixture();
        const status = join(home, "current-status.yaml");
        if (!previous) await fs.unlink(status);
        const before = await snapshot(home);
        const tx = await setAsideLastChapter(root, "a", "b");
        assert(tx);
        // Servers without this recovery stopped before the output was opened.
        if (opened) await (await tx.open()).close();
        await fs.writeFile(status, "rebuilt");
        await recoverAllSetAside(root);
        assertEquals(await snapshot(home), before);
        assert(await setAsideLastChapter(root, "a", "b"));
      });
});

test("a running resend stops at an unsafe entry in place of the status file", async (t) => {
  const entries: Record<string, (path: string, sentinel: string) => Promise<unknown>> = {
    link: (path, sentinel) => fs.symlink(sentinel, path),
    directory: (path) => fs.mkdir(path),
    "two links": (path, sentinel) => fs.link(sentinel, path),
  };
  for (const [kind, create] of Object.entries(entries))
    for (const step of ["open", "commit"] as const)
      await t.step(`${kind} before ${step}`, async () => {
        const { base, root, home, sentinel } = await fixture();
        const tx = await setAsideLastChapter(root, "a", "b");
        assert(tx);
        if (step === "commit") await (await tx.open()).close();
        await create(join(home, "current-status.yaml"), sentinel);
        const before = await snapshot(base);
        await assertRejects(() => tx[step](), RecoveryConflict);
        assertEquals(await snapshot(base), before);
      });
});

test("legacy paths are never evidence, even in an otherwise clean story", async (t) => {
  for (const leaf of ["_resend", "_resend.discard"])
    for (const kind of ["empty", "forged", "link", "dangling"])
      await t.step(`${leaf} ${kind}`, async () => {
        const { base, root, home, sentinel } = await fixture();
        const path = join(home, leaf);
        if (kind === "link" || kind === "dangling")
          await fs.symlink(kind === "link" ? sentinel : join(base, "missing"), path);
        else {
          await fs.mkdir(path);
          if (kind === "forged") await fs.writeFile(join(path, "002.md"), "foreign chapter");
        }
        await blocked(base, root);
      });
});

test("preparation rejects malformed plans without touching unrelated chapters or usage", async (t) => {
  for (const kind of ["duplicate", "unsafe", "symlink", "usage", "entry", "uninitialized"])
    await t.step(kind, async () => {
      const { base, root, home, store, sentinel } = await fixture();
      if (kind === "duplicate") await fs.writeFile(join(home, "002.md"), "other");
      if (kind === "unsafe") await fs.writeFile(join(home, "9007199254740993.md"), "other");
      if (kind === "symlink") await fs.symlink(sentinel, join(home, "003.md"));
      if (kind === "usage" || kind === "entry")
        await fs.writeFile(join(home, "_usage.json"), kind === "usage" ? "{" : '[{"chapter":1}]');
      if (kind === "uninitialized") await fs.mkdir(store, { mode: 0o700 });
      const before = await snapshot(base);
      await assertRejects(() => setAsideLastChapter(root, "a", "b"));
      assertEquals(await snapshot(base), before);
    });
});

test("a setgid volume still produces private recovery directories", async () => {
  const { root, home, store } = await fixture();
  await fs.chmod(root, 0o2770);
  const before = await snapshot(home);
  await setAsideLastChapter(root, "a", "b");
  assertEquals((await fs.lstat(store)).mode & 0o7777, 0o700);
  await recoverSetAside(root, "a", "b");
  assertEquals(await snapshot(home), before);
});

test("an in-flight read of an absent private root and the first creator both succeed", async () => {
  const { root, store } = await fixture();
  const lstat = fs.lstat;
  let probing = false;
  let creator: Promise<unknown> | undefined;
  Object.assign(fs, {
    lstat: async (path: string, options: object) => {
      if (path === root && probing) throw new Error("competing probe before identity publication");
      if (path === store && !creator) {
        probing = true;
        creator = authority(root, true);
        try {
          return await lstat(path, options);
        } finally {
          probing = false;
        }
      }
      return await lstat(path, options);
    },
  });
  try {
    assertEquals(await authority(root), null);
    assert(await creator);
    assert(await authority(root));
  } finally {
    fs.lstat = lstat;
  }
});

test("concurrent stories share initialization, without adopting unrelated scratch", async () => {
  const { root, home, store } = await fixture();
  const second = join(root, "a", "c");
  await fs.mkdir(second);
  await fs.writeFile(join(second, "001.md"), "second");
  const before = await snapshot(home);
  await Promise.all(["b", "c"].map((name) => setAsideLastChapter(root, "a", name)));
  const scratch = join(store, "scratch");
  await fs.writeFile(scratch, "keep");
  await recoverAllSetAside(root);
  assertEquals(await snapshot(home), before);
  assertEquals(await fs.readFile(join(second, "001.md"), "utf8"), "second");
  assertEquals(await fs.readFile(scratch, "utf8"), "keep");
  assert(!isValidParam(RESEND_ROOT));
  assertEquals(createSafePath(root)(RESEND_ROOT, "identity"), null);
});
