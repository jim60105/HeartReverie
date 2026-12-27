// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

import { assertEquals, assertStringIncludes } from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";

const scriptPath = join(dirname(fromFileUrl(import.meta.url)), "..", "coverage.ts");

/** Run the script with the permission flags its `deno.json` task uses. */
async function run(flags: string[], ...args: string[]) {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["run", "--no-prompt", ...flags, scriptPath, ...args],
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  return { code, stdout: text(stdout), stderr: text(stderr) };
}

Deno.test("coverage CLI merges reports, prints the total and applies the threshold", async () => {
  const tmp = await Deno.makeTempDir();
  try {
    const backend = join(tmp, "backend.lcov");
    const frontend = join(tmp, "frontend.lcov");
    const merged = join(tmp, "merged.lcov");
    await Deno.writeTextFile(backend, "SF:a.ts\nDA:1,1\nDA:2,1\nend_of_record"); // no final newline
    await Deno.writeTextFile(frontend, "SF:b.ts\nDA:1,3\nDA:2,0\nend_of_record\n");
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
      await Deno.readTextFile(merged),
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
    await Deno.remove(tmp, { recursive: true });
  }
});
