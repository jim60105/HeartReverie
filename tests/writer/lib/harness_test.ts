// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// Tests for the portable harness. They use `node:assert` so the file runs on
// Bun without any installed package.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import process from "node:process";
import { makeTempDir, makeTempDirSync, runScript, test } from "../../_support/harness.ts";

const HARNESS_URL = new URL("../../_support/harness.ts", import.meta.url).href;

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await makeTempDir({ prefix: "harness-" });
  try {
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true });
  }
}

/**
 * Runs `body` as a test file of its own. `runScript` starts scripts, not test
 * runners, so it is not used here.
 */
async function runFixture(dir: string, body: string) {
  const file = join(dir, "fixture_test.ts");
  await fs.writeFile(file, `import { test } from ${JSON.stringify(HARNESS_URL)};\n${body}`);
  const args = ["test", "--no-env-file", file];
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status, output: stdout + stderr };
}

test("nested steps run in order and report success", async (t) => {
  const order: string[] = [];
  const passed = await t.step("outer", async (outer) => {
    assert.equal(outer.name, "outer");
    order.push("outer");
    assert.equal(await outer.step("inner", () => void order.push("inner")), true);
  });
  assert.equal(passed, true);
  assert.equal(await t.step("last", () => void order.push("last")), true);
  assert.deepEqual(order, ["outer", "inner", "last"]);
});

test("a failing step fails the test and later steps still run", async () => {
  await withTempDir(async (dir) => {
    const marker = join(dir, "marker");
    const { status, output } = await runFixture(
      dir,
      `import fs from "node:fs/promises";
test("fixture", async (t) => {
  const first = await t.step("outer step", async (outer) => {
    await outer.step("broken step", () => { throw new Error("broken on purpose"); });
  });
  await t.step("second step", () => fs.writeFile(${JSON.stringify(marker)}, String(first)));
});
`,
    );
    assert.notEqual(status, 0, output);
    assert.equal(await fs.readFile(marker, "utf8"), "false", "step() reports the failure");
    assert.match(output, /broken step/);
    assert.match(output, /broken on purpose/);
  });
});

// The checks are in a step: a harness that lost errors of the test body would
// lose a failed check in this body as well.
test("a test whose body throws fails without any step", async (t) => {
  await t.step("the runner reports the error", async () => {
    await withTempDir(async (dir) => {
      const { status, output } = await runFixture(
        dir,
        `test("fixture", () => { throw new Error("plain failure"); });\n`,
      );
      assert.notEqual(status, 0, output);
      assert.match(output, /plain failure/);
    });
  });
});

test("an error in the test body is reported along with a failed step", async () => {
  await withTempDir(async (dir) => {
    const { status, output } = await runFixture(
      dir,
      `test("fixture", async (t) => {
  await t.step("broken step", () => { throw new Error("error in the step"); });
  throw new Error("error in the body");
});
`,
    );
    assert.notEqual(status, 0, output);
    assert.match(output, /error in the step/);
    assert.match(output, /error in the body/);
  });
});

test("an unawaited step that fails still fails the test", async () => {
  await withTempDir(async (dir) => {
    const { status, output } = await runFixture(
      dir,
      `test("fixture", (t) => {
  t.step("late step", async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    throw new Error("late error");
  });
});
`,
    );
    assert.notEqual(status, 0, output);
    assert.match(output, /fixture > late step: Error: late error/);
  });
});

test("every call form registers a test and ignored tests do not run", async () => {
  await withTempDir(async (dir) => {
    const { status, output } = await runFixture(
      dir,
      `const ran = (name: string) => () => console.log("ran:" + name + ";");
test("a", ran("name-fn"));
test("b", { ignore: false }, ran("name-options-fn"));
test({ name: "c" }, ran("definition-fn"));
test({ name: "d", fn: ran("definition") });
test("e", { ignore: true }, ran("ignored-options"));
test({ name: "f", ignore: true, fn: ran("ignored-definition") });
`,
    );
    assert.equal(status, 0, output);
    assert.deepEqual(
      [...output.matchAll(/ran:([a-z-]+);/g)].map((m) => m[1]),
      ["name-fn", "name-options-fn", "definition-fn", "definition"],
    );
  });
});

test("temporary directories are created inside the system's one", async () => {
  for (const options of [undefined, { prefix: "harness-" }, { prefix: "" }]) {
    for (const dir of [await makeTempDir(options), makeTempDirSync(options)]) {
      try {
        assert.ok((await fs.stat(dir)).isDirectory());
        assert.equal(dirname(dir), tmpdir());
        assert.ok(basename(dir).startsWith(options?.prefix ?? ""));
      } finally {
        await fs.rm(dir, { recursive: true });
      }
    }
  }
});

test("runScript returns the exit code and the captured output", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "script.ts");
    await fs.writeFile(
      file,
      `import process from "node:process";
console.log(process.env.HARNESS_TEST_VALUE, process.cwd(), ...process.argv.slice(2));
console.error("to stderr");
process.exit(3);
`,
    );
    const result = await runScript(file, {
      args: ["--first", "second arg"],
      cwd: dir,
      env: { HARNESS_TEST_VALUE: "passed on" },
    });
    assert.equal(result.code, 3);
    assert.equal(result.stdout.trim(), `passed on ${await fs.realpath(dir)} --first second arg`);
    assert.match(result.stderr, /to stderr/);
  });
});

test("temporary directories are removed after the tests of a file", async () => {
  await withTempDir(async (dir) => {
    const list = join(dir, "list");
    const { status, output } = await runFixture(
      dir,
      `import fs from "node:fs/promises";
import { makeTempDir, makeTempDirSync } from ${JSON.stringify(HARNESS_URL)};
test("fixture", async () => {
  const dirs = [await makeTempDir(), makeTempDirSync()];
  await fs.writeFile(dirs[0] + "/file", "");
  await fs.writeFile(${JSON.stringify(list)}, dirs.join("\\n"));
});
`,
    );
    assert.equal(status, 0, output);
    for (const created of (await fs.readFile(list, "utf8")).split("\n")) {
      await assert.rejects(fs.stat(created), { code: "ENOENT" });
    }
  });
});

test("the removal of temporary directories spares everything else", async () => {
  await withTempDir(async (dir) => {
    // The fixture prints the paths that have to be gone and the ones that have to stay.
    const { status, output } = await runFixture(
      dir,
      `import fs from "node:fs/promises";
import { basename, join } from "node:path";
import process from "node:process";
import { makeTempDir, makeTempDirSync } from ${JSON.stringify(HARNESS_URL)};
const at = (...names) => join(${JSON.stringify(dir)}, ...names);
const gone = [], kept = [];
async function put(...names) {
  await fs.mkdir(at(...names), { recursive: true });
  await fs.writeFile(at(...names, "file"), "");
  kept.push(at(...names, "file"));
}
test("fixture", async () => {
  await put("outside");
  await put("tmp");
  await put("other-tmp");

  // A link in TMPDIR that later leads to a directory with the same content.
  await fs.symlink(at("tmp"), at("link"));
  process.env.TMPDIR = at("link");
  const linked = basename(await makeTempDir());
  gone.push(at("tmp", linked));
  await fs.unlink(at("link"));
  await fs.symlink(at("other-tmp"), at("link"));
  await put("other-tmp", linked);

  process.env.TMPDIR = at("tmp");
  const withLink = makeTempDirSync();
  await fs.symlink(at("outside"), join(withLink, "link"));
  gone.push(withLink);

  const becameLink = makeTempDirSync();
  await fs.rmdir(becameLink);
  await fs.symlink(at("outside"), becameLink);
  kept.push(becameLink);

  const replaced = basename(makeTempDirSync());
  await fs.rmdir(at("tmp", replaced));
  await put("tmp", replaced);

  // A parent that becomes a link to a directory with the same content.
  await fs.mkdir(at("parent"));
  process.env.TMPDIR = at("parent");
  const nested = basename(makeTempDirSync());
  await fs.rename(at("parent"), at("moved"));
  await put("decoy", nested);
  await fs.symlink(at("decoy"), at("parent"));

  // A relative TMPDIR, also when the working directory changes while the directory is created.
  process.env.TMPDIR = "tmp";
  const created = makeTempDir();
  await put("cwd", "tmp");
  process.chdir(at("cwd"));
  const relative = basename(await created);
  gone.push(at("tmp", relative));
  await put("cwd", "tmp", relative);

  await fs.writeFile(${JSON.stringify(join(dir, "result"))}, JSON.stringify({ gone, kept }));
});
`,
    );
    assert.equal(status, 0, output);
    const { gone, kept } = JSON.parse(await fs.readFile(join(dir, "result"), "utf8"));
    assert.equal(gone.length, 3);
    for (const path of gone) await assert.rejects(fs.lstat(path), { code: "ENOENT" }, path);
    for (const path of kept) await fs.lstat(path);
  });
});

test("a temporary directory that cannot be removed fails the run but not the clean-up", async () => {
  await withTempDir(async (dir) => {
    const list = join(dir, "list");
    const { status, output } = await runFixture(
      dir,
      `import fs from "node:fs/promises";
import { makeTempDirSync } from ${JSON.stringify(HARNESS_URL)};
test("fixture", async () => {
  process.env.TMPDIR = await fs.realpath(${JSON.stringify(dir)});
  const dirs = [makeTempDirSync(), makeTempDirSync()];
  await fs.writeFile(${JSON.stringify(list)}, dirs.join("\\n"));
  const rm = fs.rm;
  fs.rm = (path, options) =>
    path === dirs[0] ? Promise.reject(new Error("still in use")) : rm(path, options);
});
`,
    );
    assert.notEqual(status, 0);
    assert.match(output, /still in use/);
    const [stuck, removed] = (await fs.readFile(list, "utf8")).split("\n");
    await fs.stat(stuck!);
    await assert.rejects(fs.stat(removed!), { code: "ENOENT" });
  });
});
