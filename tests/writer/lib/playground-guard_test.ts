// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// The refused calls below name files that do not exist, and the guard stops them before they
// reach the file system.

import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { join, relative } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { takeRefusedCalls } from "../../_support/playground-guard.ts";
import { makeTempDir, test } from "../../_support/harness.ts";
import { PLAYGROUND_DIR } from "../../../writer/lib/config.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PRIVATE = join(ROOT, "playground", "no-such-directory", "file.md");
const REFUSED = "must not touch the story data";

test("the server modules use a temporary data directory in the tests", () => {
  assert(relative(join(ROOT, "playground"), PLAYGROUND_DIR).startsWith(".."), PLAYGROUND_DIR);
});

test("file access below playground/ of the checkout is refused", async () => {
  const source = join(await makeTempDir(), "source.md");
  await fs.writeFile(source, "playground/file.md");
  const calls = [
    () => fs.writeFile(PRIVATE, "text"),
    () => fs.readFile(pathToFileURL(PRIVATE), "utf8"),
    () => fs.rm(relative(process.cwd(), PRIVATE)),
    () => fs.copyFile(source, PRIVATE),
    () => fs.rename(PRIVATE, source),
    () => fs.writeFile(join(ROOT, "playground", "..no-such-directory", "file.md"), "text"),
  ];
  try {
    for (const call of calls) await assertRejects(call, Error, REFUSED);
  } finally {
    assertEquals(takeRefusedCalls().length, calls.length);
  }
  assertEquals(await fs.readFile(source, "utf8"), "playground/file.md");
});

test("a test file fails when the code under test hides the refusal", async () => {
  const dir = await makeTempDir();
  const file = join(dir, "fixture_test.ts");
  await fs.writeFile(
    file,
    `import fs from "node:fs/promises";
import { test } from "bun:test";
test("fixture", async () => {
  await fs.mkdir(${JSON.stringify(PRIVATE)}).catch(() => {});
});
`,
  );
  // Starts in the checkout, so that `bunfig.toml` has to load the guard. Without the guard, the
  // call fails as well, because the parent directory does not exist.
  const { status, stdout, stderr } = spawnSync(process.execPath, ["test", "--no-env-file", file], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert(status !== 0, stdout + stderr);
  assertStringIncludes(stdout + stderr, `touched the story data: fs.mkdir(${PRIVATE})`);
});
