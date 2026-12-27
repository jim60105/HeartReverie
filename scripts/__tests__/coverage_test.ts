// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

import fs from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertEquals, assertStringIncludes } from "@std/assert";
import { makeTempDir, runScript, test } from "../../tests/_support/harness.ts";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "..", "coverage.ts");

/** Run the script with the permission flags its `deno.json` task uses. */
function run(flags: string[], ...args: string[]) {
  return runScript(scriptPath, { args, denoFlags: ["--no-prompt", ...flags] });
}

test("coverage CLI merges reports, prints the total and applies the threshold", async () => {
  const tmp = await makeTempDir();
  try {
    const backend = join(tmp, "backend.lcov");
    const frontend = join(tmp, "frontend.lcov");
    const merged = join(tmp, "merged.lcov");
    await fs.writeFile(backend, "SF:a.ts\nDA:1,1\nDA:2,1\nend_of_record"); // no final newline
    await fs.writeFile(frontend, "SF:b.ts\nDA:1,3\nDA:2,0\nend_of_record\n");
    const read = ["--allow-read"];

    const merge = await run(
      ["--allow-read", "--allow-write"],
      "merge",
      backend,
      frontend,
      merged,
    );
    assertEquals(merge.code, 0, merge.stderr);
    assertEquals(
      await fs.readFile(merged, "utf8"),
      "SF:a.ts\nDA:1,1\nDA:2,1\nend_of_record\nSF:b.ts\nDA:1,3\nDA:2,0\nend_of_record\n",
    );

    const summary = await run(read, "summary", merged);
    assertEquals(summary.code, 0, summary.stderr);
    assertStringIncludes(summary.stdout, "75.00%");

    assertEquals((await run(read, "gate", merged, "74")).code, 0);
    assertEquals((await run(read, "gate", merged, "75")).code, 1);
    assertEquals((await run(read, "gate", merged, "high")).code, 2);
    assertEquals((await run(read)).code, 2);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});
