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
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, assertEquals, assertStrictEquals, assertStringIncludes } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { installLegacySpecifiers } from "../../../writer/runtime/legacy-specifiers.ts";

const CORE_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Writes a plugin whose backend consists of `source`, and returns the file's URL. */
async function writePlugin(pluginsDir: string, name: string, source: string): Promise<string> {
  const dir = join(pluginsDir, name);
  const backend = join(dir, "backend.ts");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(backend, source);
  await fs.writeFile(
    join(dir, "plugin.json"),
    JSON.stringify({
      name,
      displayName: name,
      version: "1.0.0",
      description: name,
      type: "hook",
      backendModule: "./backend.ts",
    }),
  );
  return pathToFileURL(backend).href;
}

/** Installs a package that exports its own name and `marker` next to a plugin. */
async function installPackage(pluginDir: string, name: string, marker: string): Promise<void> {
  const dir = join(pluginDir, "node_modules", name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name, version: "1.0.0", type: "module", exports: "./index.js" }),
  );
  await fs.writeFile(join(dir, "index.js"), `export default ${JSON.stringify(marker)};\n`);
}

test("installLegacySpecifiers does nothing on Deno", { ignore: "Bun" in globalThis }, () => {
  installLegacySpecifiers(CORE_ROOT);
});

test({
  name: "legacy import specifiers in plugin backends",
  ignore: !("Bun" in globalThis),
  fn: async (t) => {
    installLegacySpecifiers(CORE_ROOT);
    installLegacySpecifiers(CORE_ROOT);
    const pluginsDir = await makeTempDir({ prefix: "legacy-specifiers-" });
    try {
      await t.step("jsr and npm specifiers use the packages of the core", async () => {
        const url = await writePlugin(
          pluginsDir,
          "uses-core",
          `import { parse } from "jsr:@std/yaml@^1";
import { stringify } from "jsr:@std/yaml@^1.0.5/stringify";
import vento from "npm:ventojs";
import { SourceError } from "npm:ventojs@^2.3.1/core/errors.js";
export const result = [parse, stringify, vento, SourceError];
`,
        );
        const { result } = await import(url);
        const core = [
          (await import("@std/yaml")).parse,
          (await import("@std/yaml/stringify")).stringify,
          (await import("ventojs")).default,
          (await import("ventojs/core/errors.js")).SourceError,
        ];
        assertEquals(result.length, core.length);
        core.forEach((value, i) => assertStrictEquals(result[i], value));
      });

      await t.step("a copy installed with the plugin wins over the core's", async () => {
        const url = await writePlugin(
          pluginsDir,
          "own-packages",
          `import only from "npm:only-in-plugin@1.2.3";
import vento from "npm:ventojs@^2.3.1";
export const result = [only, vento];
`,
        );
        await installPackage(join(pluginsDir, "own-packages"), "only-in-plugin", "only copy");
        await installPackage(join(pluginsDir, "own-packages"), "ventojs", "plugin's ventojs");
        const { result } = await import(url);
        assertEquals(result, ["only copy", "plugin's ventojs"]);
      });

      await t.step("a missing package only fails the plugin that needs it", async () => {
        const specifier = "npm:not-installed-anywhere@^1/sub.js";
        await writePlugin(
          pluginsDir,
          "needs-missing",
          `import missing from "${specifier}";
export function register() { return missing; }
`,
        );
        await writePlugin(
          pluginsDir,
          "needs-yaml",
          `import { parse } from "jsr:@std/yaml@^1";
export function register() { parse("a: 1"); }
`,
        );
        const errors: string[] = [];
        const errorStub = stub(console, "error", (...args: unknown[]) => {
          errors.push(args.join(" "));
        });
        let loaded: string[];
        try {
          const manager = new PluginManager(
            pluginsDir,
            undefined,
            new HookDispatcher(),
            pluginsDir,
          );
          await manager.init();
          loaded = manager.getPlugins().map((plugin) => plugin.name);
        } finally {
          errorStub.restore();
        }
        assert(loaded.includes("needs-yaml"), `loaded: ${loaded}`);
        assert(!loaded.includes("needs-missing"), `loaded: ${loaded}`);
        assertStringIncludes(errors.join("\n"), `Cannot resolve \\"${specifier}\\"`);
        assertStringIncludes(errors.join("\n"), "Run `bun install`");
      });
    } finally {
      await fs.rm(pluginsDir, { recursive: true, force: true });
    }
  },
});
