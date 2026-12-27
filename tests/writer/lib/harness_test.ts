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
import { fileURLToPath } from "node:url";
import { makeTempDir, makeTempDirSync, runScript, test } from "../../_support/harness.ts";

const HARNESS_URL = new URL("../../_support/harness.ts", import.meta.url).href;
const DENO_CONFIG = fileURLToPath(new URL("../../../deno.json", import.meta.url));

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await makeTempDir({ prefix: "harness-" });
  try {
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true });
  }
}

/**
 * Keeps the coverage data of a child process out of the parent's report, which
 * could not find the deleted temporary files. Has no effect on Bun.
 */
const ownCoverage = (dir: string) => ({ DENO_COVERAGE_DIR: join(dir, "coverage") });

/**
 * Runs `body` as a test file of its own, with the current runtime's test
 * runner. `runScript` starts scripts, not test runners, so it is not used here.
 */
async function runFixture(dir: string, body: string) {
  const file = join(dir, "fixture_test.ts");
  await fs.writeFile(file, `import { test } from ${JSON.stringify(HARNESS_URL)};\n${body}`);
  const args = "Deno" in globalThis
    ? ["test", "-A", `--config=${DENO_CONFIG}`, file]
    : ["test", "--no-env-file", file];
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
    env: { ...process.env, ...ownCoverage(dir) },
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

// Deno rejects unawaited steps by itself, whatever they do.
test("an unawaited step that fails still fails the test on Bun", {
  ignore: "Deno" in globalThis,
}, async () => {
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
test("b", { sanitizeOps: false, sanitizeResources: false }, ran("name-options-fn"));
test({ name: "c" }, ran("definition-fn"));
test({ name: "d", fn: ran("definition") });
test("e", { ignore: true }, ran("ignored-options"));
test({ name: "f", ignore: true, fn: ran("ignored-definition") });
`,
    );
    assert.equal(status, 0, output);
    assert.deepEqual([...output.matchAll(/ran:([a-z-]+);/g)].map((m) => m[1]), [
      "name-fn",
      "name-options-fn",
      "definition-fn",
      "definition",
    ]);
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
      env: { HARNESS_TEST_VALUE: "passed on", ...ownCoverage(dir) },
    });
    assert.equal(result.code, 3);
    assert.equal(result.stdout.trim(), `passed on ${await fs.realpath(dir)} --first second arg`);
    assert.match(result.stderr, /to stderr/);
  });
});

test("runScript limits the script to the permissions in denoFlags", {
  ignore: !("Deno" in globalThis),
}, async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "script.ts");
    await fs.writeFile(
      file,
      `import fs from "node:fs";
fs.readFileSync(import.meta.filename);
console.log("read");
fs.writeFileSync("out.txt", "");
`,
    );
    const result = await runScript(file, {
      cwd: dir,
      env: ownCoverage(dir),
      denoFlags: ["--no-prompt", "--allow-read"],
    });
    assert.equal(result.code, 1);
    assert.equal(result.stdout.trim(), "read");
    assert.match(result.stderr, /--allow-write/);
  });
});
