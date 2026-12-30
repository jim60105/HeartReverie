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
import { fileURLToPath } from "node:url";
import { assert, assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { isNotFound } from "../../../writer/lib/errors.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { installLegacySpecifiers } from "../../../writer/runtime/legacy-specifiers.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";

async function makePluginDirs(
  rootBase: string,
  name: string,
  manifest: Record<string, unknown>,
): Promise<{ pluginsDir: string; playgroundDir: string }> {
  const pluginsDir = await fs.mkdtemp(join(rootBase, `pm-load-${name}-plugins-`));
  const playgroundDir = await fs.mkdtemp(join(rootBase, `pm-load-${name}-pg-`));
  const pDir = join(pluginsDir, name);
  await fs.mkdir(pDir, { recursive: true });
  await fs.writeFile(
    join(pDir, "plugin.json"),
    JSON.stringify({
      name,
      displayName: name,
      version: "1.0.0",
      ...manifest,
    }),
  );
  return { pluginsDir, playgroundDir };
}

test("plugin-manager schema-load audit", async (t) => {
  const tmpRoot = await makeTempDir({ prefix: "pm-schema-load-" });
  const logStub = stub(console, "log", () => {});
  const warnStub = stub(console, "warn", () => {});
  const errorStub = stub(console, "error", () => {});

  try {
    await t.step("missing x-schema-version: auto-migrates with warn once", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p1", {
        settingsSchema: {
          type: "object",
          properties: { a: { type: "string" } },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p1"), true);
      assertEquals(pm.getSchemaVersion("p1"), 1);
    });

    await t.step("x-schema-version=2: mismatch marker set, plugin still loads", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p2", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 2,
          properties: { a: { type: "string", default: "hello" } },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p2"), true);
      assert(pm.isSchemaVersionMismatch("p2"));
      // GET returns defaults
      const { settings, schemaVersionMismatch } = await pm.getPluginSettingsForResponse("p2");
      assertEquals(schemaVersionMismatch, true);
      assertEquals(settings, { a: "hello" });
      // PUT returns 409
      const r = await pm.validateAndPreparePluginSettings("p2", { a: "x" });
      assertEquals(r.schemaVersionMismatch, true);
      assertEquals(r.errors[0]?.messageKey, "schema_version_mismatch");
    });

    await t.step("x-show-when: non-sibling field is rejected", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p3", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            mode: { type: "string" },
            detail: {
              type: "string",
              "x-show-when": { field: "doesNotExist", equals: "x" },
            },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p3"), false);
    });

    await t.step("x-show-when: sibling reference is accepted", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p3b", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            mode: { type: "string", enum: ["a", "b"] },
            detail: {
              type: "string",
              "x-show-when": { field: "mode", equals: "b" },
            },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p3b"), true);
    });

    await t.step("x-show-when: zero or multiple operators are rejected", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p4", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            mode: { type: "string" },
            detail: {
              type: "string",
              "x-show-when": { field: "mode", equals: "x", in: ["y", "z"] },
            },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p4"), false);
    });

    await t.step("x-show-when overlapping with 'required' is rejected", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p5", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          required: ["detail"],
          properties: {
            mode: { type: "string" },
            detail: {
              type: "string",
              "x-show-when": { field: "mode", equals: "b" },
            },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p5"), false);
    });

    await t.step("x-previous-names: non-string-array is rejected", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p6", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            newName: { type: "string", "x-previous-names": "oldName" },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p6"), false);
    });

    await t.step("x-previous-names: cannot include current name", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p7", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            newName: { type: "string", "x-previous-names": ["newName"] },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p7"), false);
    });

    await t.step("x-previous-names: collision between two properties is rejected", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p8", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            a: { type: "string", "x-previous-names": ["shared"] },
            b: { type: "string", "x-previous-names": ["shared"] },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p8"), false);
    });

    await t.step("x-previous-names: valid setup accepted", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p9", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            newName: { type: "string", "x-previous-names": ["oldName"] },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p9"), true);
    });

    await t.step("x-path-roots: non-string-array is rejected", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p10", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            p: { type: "string", format: "path", "x-path-roots": "string-not-array" },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p10"), false);
    });

    await t.step("x-path-roots: empty intersection is rejected", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p11", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            p: { type: "string", format: "path", "x-path-roots": ["/etc/"] },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p11"), false);
    });

    await t.step("x-path-roots: narrowing subset accepted", async () => {
      const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "p12", {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: {
            p: {
              type: "string",
              format: "path",
              "x-path-roots": ["playground/lore/"],
            },
          },
        },
      });
      const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
      await pm.init();
      assertEquals(pm.hasSettingsSchema("p12"), true);
    });
  } finally {
    logStub.restore();
    warnStub.restore();
    errorStub.restore();
    await fs.rm(tmpRoot, { recursive: true }).catch(() => {});
  }
});

test("settings follow the manifest that is loaded, not one that it replaces", async (t) => {
  const tmpRoot = await makeTempDir({ prefix: "pm-override-" });
  const logStub = stub(console, "log", () => {});
  const warnStub = stub(console, "warn", () => {});
  const errorStub = stub(console, "error", () => {});

  /** Loads a built-in and an external plugin of the same name, with `saved` as its settings. */
  async function load(
    builtin: Record<string, unknown>,
    external: Record<string, unknown>,
    saved: Record<string, unknown>,
  ): Promise<PluginManager> {
    const { pluginsDir, playgroundDir } = await makePluginDirs(tmpRoot, "same", builtin);
    const other = await makePluginDirs(tmpRoot, "same", external);
    const configDir = join(playgroundDir, "_plugins", "same");
    await fs.mkdir(configDir, { recursive: true });
    await fs.writeFile(join(configDir, "config.json"), JSON.stringify(saved));
    const pm = new PluginManager(pluginsDir, other.pluginsDir, new HookDispatcher(), playgroundDir);
    await pm.init();
    return pm;
  }

  const schema = (properties: Record<string, unknown>, version = 1) => ({
    settingsSchema: { type: "object", "x-schema-version": version, properties },
  });
  const secret = schema({ key: { type: "string", writeOnly: true } });
  const overrideWarnings = () =>
    warnStub.calls.filter((c) => String(c.args[0]).includes("Plugin override")).length;

  try {
    await t.step(
      "a refused override leaves only built-in defaults and explicit disablement",
      async () => {
        const refused = { hooks: [{ stage: "strip-tags" }] };
        const properties = {
          key: { type: "string", writeOnly: true, default: "local" },
          now: { type: "string", "x-previous-names": ["old"] },
          nested: { type: "object", default: { safe: true } },
          enabled: { type: "boolean", default: true },
        };
        const saved = {
          enabled: false,
          key: "sentinel-key",
          old: "sentinel-old",
          nested: { secret: "sentinel-nested" },
          unknown: "sentinel-extra",
          "x-legacy": { removed: "sentinel-legacy" },
        };
        warnStub.calls.length = 0;
        for (const version of [1, 2]) {
          const pm = await load(
            schema(properties, version),
            { ...schema({}, 2), ...refused },
            saved,
          );
          assertEquals(pm.isSchemaVersionMismatch("same"), version === 2);
          const safe = { key: "local", nested: { safe: true }, enabled: false };
          assertEquals(await pm.getPluginSettings("same"), safe);
          const response = await pm.getPluginSettingsForResponse("same");
          assertEquals(response.settings, { ...safe, key: null });
          assertEquals(response.legacyWarnings, []);
          const result = await pm.validateAndPreparePluginSettings("same", { key: null });
          assertEquals(result.finalSettings, {});
          assert(!JSON.stringify(result).includes("sentinel-"));
        }
        assertEquals(overrideWarnings(), 0);
        for (const enabled of [undefined, "false", true]) {
          const pm = await load(schema({ enabled: { default: false } }), refused, { enabled });
          assertEquals(await pm.getPluginSettings("same"), { enabled: false });
        }
        const alias = await load(
          schema({ key: { type: "string", writeOnly: true, "x-previous-names": ["enabled"] } }),
          refused,
          { enabled: false },
        );
        assertEquals(await alias.getPluginSettings("same"), { enabled: false });
        const prepared = await alias.validateAndPreparePluginSettings("same", { key: null });
        assertEquals(prepared.finalSettings, {});
        assertEquals(prepared.changedPaths, ["enabled"]);
      },
    );

    await t.step(
      "a successful override still migrates aliases and keeps masked secrets",
      async () => {
        const supported = await load(
          schema({}, 2),
          schema({
            key: { type: "string", writeOnly: true },
            note: { type: "string", "x-previous-names": ["old"] },
          }),
          { key: "s3cret", old: "previous" },
        );
        assertEquals(supported.isSchemaVersionMismatch("same"), false);
        assertEquals(await supported.getPluginSettings("same"), {
          key: "s3cret",
          note: "previous",
        });
        // The masked value comes back from the client as `null` and keeps the stored secret.
        await supported.savePluginSettings("same", { key: null, note: "new" });
        assertEquals(await supported.getPluginSettings("same"), { key: "s3cret", note: "new" });
        assertEquals((await supported.getPluginSettingsForResponse("same")).settings, {
          key: null,
          note: "new",
        });
      },
    );

    await t.step("an external plugin masks its own secrets only", async () => {
      warnStub.calls.length = 0;
      const pm = await load(
        secret,
        schema({ key: { type: "string" }, other: { type: "string", writeOnly: true } }),
        { key: "plain", other: "s3cret" },
      );
      assertEquals(overrideWarnings(), 1);
      assertEquals((await pm.getPluginSettingsForResponse("same")).settings, {
        key: "plain",
        other: null,
      });
    });

    await t.step(
      "an external plugin without a usable schema has no rules of the built-in",
      async () => {
        const builtin = schema({
          key: { type: "string", writeOnly: true },
          now: { type: "string", "x-previous-names": ["old"] },
        });
        const saved = { key: "plain", old: "value" };
        const rejected = { settingsSchema: { type: "array" } };
        for (const external of [{}, rejected]) {
          const pm = await load(builtin, external, saved);
          assertEquals(pm.hasSettingsSchema("same"), false);
          assertEquals((await pm.getPluginSettingsForResponse("same")).settings, saved);
          const unsupported = await load(schema({}, 2), external, saved);
          assertEquals(unsupported.isSchemaVersionMismatch("same"), false);
        }
      },
    );

    await t.step("each manifest without x-schema-version is reported", async () => {
      warnStub.calls.length = 0;
      const unversioned = { settingsSchema: { type: "object", properties: {} } };
      await load(unversioned, unversioned, {});
      const missing = warnStub.calls.filter((c) =>
        String(c.args[0]).includes("missing x-schema-version"),
      );
      assertEquals(missing.length, 2);
    });
  } finally {
    logStub.restore();
    warnStub.restore();
    errorStub.restore();
    await fs.rm(tmpRoot, { recursive: true }).catch(() => {});
  }
});

test("real HeartReverie_Plugins manifests load cleanly (task 12.2)", async () => {
  const pluginsDir = new URL("../../../../HeartReverie_Plugins", import.meta.url).pathname;

  // Skip when sibling plugin repo is not present (e.g., standalone CI checkout).
  try {
    const stat = await fs.stat(pluginsDir);
    assert(stat.isDirectory(), `${pluginsDir} should be a directory`);
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }

  const playgroundDir = await makeTempDir({ prefix: "pm-real-plugins-pg-" });
  const logStub = stub(console, "log", () => {});
  const warnStub = stub(console, "warn", () => {});
  const errorStub = stub(console, "error", () => {});

  try {
    installLegacySpecifiers(fileURLToPath(new URL("../../..", import.meta.url)));
    const pm = new PluginManager(pluginsDir, undefined, new HookDispatcher(), playgroundDir);
    await pm.init();
    // Enumerate every directory that ships a plugin.json with settingsSchema.
    const schemaBearing: string[] = [];
    for (const entry of await fs.readdir(pluginsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      try {
        const txt = await fs.readFile(join(pluginsDir, entry.name, "plugin.json"), "utf8");
        const m = JSON.parse(txt);
        if (m && m.settingsSchema) schemaBearing.push(m.name ?? entry.name);
      } catch {
        // not a plugin dir
      }
    }
    assert(schemaBearing.length > 0, "expected at least one schema-bearing plugin");
    for (const name of schemaBearing) {
      assert(
        pm.hasSettingsSchema(name),
        `manifest ${name} should load cleanly under the new schema gate; ` +
          `if its packages are missing, run \`bun install\` in ${pluginsDir}`,
      );
    }
  } finally {
    logStub.restore();
    warnStub.restore();
    errorStub.restore();
    await fs.rm(playgroundDir, { recursive: true }).catch(() => {});
  }
});
