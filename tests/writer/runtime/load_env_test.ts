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

import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { assert, assertEquals } from "@std/assert";

const LOADER = new URL("../../../writer/runtime/load-env.ts", import.meta.url).href;

interface ChildResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Import the loader in a child process whose working directory is `cwd`. */
function runChild(cwd: string, env: Record<string, string>): Promise<ChildResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["run", "-A", "child.ts"],
      { cwd, env: { ...process.env, ...env } },
      (err, stdout, stderr) => resolve({ code: err ? Number(err.code ?? 1) : 0, stdout, stderr }),
    );
  });
}

async function withChildDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(join(tmpdir(), "load-env-"));
  try {
    await fs.writeFile(
      join(dir, "child.ts"),
      `import ${JSON.stringify(LOADER)};
import process from "node:process";
const own = Object.entries(process.env).filter(([key]) => key.startsWith("HRTEST_"));
console.log(JSON.stringify(Object.fromEntries(own)));
`,
    );
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

Deno.test("load-env: .env supplies only variables that are not already defined", async () => {
  await withChildDir(async (dir) => {
    await fs.writeFile(
      join(dir, ".env"),
      "HRTEST_SET=file\nHRTEST_BLANK=file\nHRTEST_NEW='from file' # comment\n",
    );
    await fs.writeFile(join(dir, ".env.local"), "HRTEST_NEW=local\nHRTEST_LOCAL=local\n");
    const { code, stdout, stderr } = await runChild(dir, {
      HRTEST_SET: "process",
      HRTEST_BLANK: "",
    });
    assertEquals(code, 0, stderr);
    assertEquals(JSON.parse(stdout), {
      HRTEST_SET: "process",
      HRTEST_BLANK: "",
      HRTEST_NEW: "from file",
    });
  });
});

Deno.test("load-env: a byte-order mark does not hide the first variable", async () => {
  await withChildDir(async (dir) => {
    await fs.writeFile(join(dir, ".env"), "\uFEFFHRTEST_FIRST=1\r\nHRTEST_SECOND=2\r\n");
    const { code, stdout, stderr } = await runChild(dir, {});
    assertEquals(code, 0, stderr);
    assertEquals(JSON.parse(stdout), { HRTEST_FIRST: "1", HRTEST_SECOND: "2" });
  });
});

Deno.test("load-env: a missing .env is ignored, an unreadable one is not", async () => {
  await withChildDir(async (dir) => {
    const missing = await runChild(dir, {});
    assertEquals(missing.code, 0, missing.stderr);
    assertEquals(JSON.parse(missing.stdout), {});

    await fs.mkdir(join(dir, ".env"));
    const unreadable = await runChild(dir, {});
    assert(unreadable.code !== 0, "a read error must stop startup");
  });
});
