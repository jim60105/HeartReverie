// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import fs from "node:fs/promises";
import { join } from "node:path";
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";

type Fields = Record<string, unknown>;

async function writePlugin(dir: string, name: string, fields: Fields): Promise<void> {
  await fs.mkdir(join(dir, name), { recursive: true });
  const manifest = { name, displayName: name, ...fields };
  await fs.writeFile(join(dir, name, "plugin.json"), JSON.stringify(manifest));
  await fs.writeFile(join(dir, name, "text.md"), "text");
}

/** Loads the built-in plugins `demo` and `other` next to an external `demo` with these fields. */
async function load(fields: Fields) {
  const root = await makeTempDir({ prefix: "pm-types-" });
  await writePlugin(join(root, "builtin"), "demo", { displayName: "built-in" });
  await writePlugin(join(root, "builtin"), "other", {});
  await writePlugin(join(root, "external"), "demo", { displayName: "external", ...fields });
  const errorStub = stub(console, "error", () => {});
  const warnStub = stub(console, "warn", () => {});
  try {
    const pm = new PluginManager(
      join(root, "builtin"),
      join(root, "external"),
      new HookDispatcher(),
      join(root, "playground"),
    );
    await pm.init();
    const errors = errorStub.calls.map((call) => call.args.map(String).join(" "));
    return { pm, errors, dir: join(root, "external", "demo") };
  } finally {
    errorStub.restore();
    warnStub.restore();
  }
}

const loaded = (pm: PluginManager) =>
  pm
    .getPlugins()
    .map((p) => p.displayName)
    .sort();

test("a manifest field of a wrong type refuses only its plugin", async (t) => {
  const wrong: [field: string, value: unknown][] = [
    ["backendModule", 5],
    ["backendModule", ["handler.js"]],
    ["frontendModule", {}],
    ["promptFragments", {}],
    ["promptFragments", [null]],
    ["promptFragments", ["text.md"]],
    ["promptFragments", [["text.md"]]],
    ["promptFragments", [{ file: 5 }]],
    ["promptFragments", [{ file: "text.md", variable: {} }]],
    ["parameters", "name"],
    ["parameters", [null]],
    ["parameters", [{ name: 5 }]],
    ["hooks", {}],
    ["hooks", [{ stage: 5 }]],
  ];
  for (const [field, value] of wrong) {
    await t.step(`${field}: ${JSON.stringify(value)}`, async () => {
      const { pm, errors, dir } = await load({ [field]: value });
      assertEquals(loaded(pm), ["built-in", "other"]);
      // The parameter list reads the manifests of all plugins.
      assert(pm.getParameters().length > 0);
      assertEquals(errors.length, 1);
      assertStringIncludes(errors[0]!, `"plugin":"demo"`);
      assertStringIncludes(errors[0]!, `'${field}'`);
      assertStringIncludes(errors[0]!, JSON.stringify(dir));
    });
  }
});

test("null in an optional manifest field counts as absent", async () => {
  const { pm, errors } = await load({
    backendModule: null,
    frontendModule: null,
    promptFragments: [{ file: "text.md", variable: null }],
    parameters: null,
  });
  assertEquals(loaded(pm), ["external", "other"]);
  assertEquals(errors, []);
  assertEquals((await pm.getPromptVariables()).fragments, ["text"]);
});
