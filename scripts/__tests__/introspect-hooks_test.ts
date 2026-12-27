// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, assertEquals } from "@std/assert";
import { runScript, test } from "../../tests/_support/harness.ts";

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(here, "..", "introspect-hooks.ts");

test({
  name: "introspect-hooks CLI",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async (t) => {
    await t.step("exits 0 and emits valid JSON shape, no passphrase leak", async () => {
      const sentinel = "passphrase-sentinel-9f3a";
      const { code, stdout, stderr } = await runScript(scriptPath, {
        env: {
          PASSPHRASE: sentinel,
          PLUGIN_DIR: "",
          LOG_LEVEL: "error",
        },
        denoFlags: [
          "--allow-read",
          "--allow-write",
          "--allow-env",
          "--allow-net",
          "--allow-run",
        ],
      });
      assertEquals(code, 0, `non-zero exit; stderr=${stderr}`);

      const json = JSON.parse(stdout);
      for (
        const k of ["backend", "manifestDeclarations", "stripTags", "pipelineFields", "generatedAt"]
      ) {
        assert(k in json, `missing key '${k}' in CLI output`);
      }
      assert(!stdout.includes(sentinel), "passphrase sentinel leaked to stdout");
      assert(!stderr.includes(sentinel), "passphrase sentinel leaked to stderr");
    });
  },
});
