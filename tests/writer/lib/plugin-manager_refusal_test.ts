// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// An external plugin replaces the built-in plugin of its name while the
// directories are read. When a later check refuses the external one, the
// built-in one is loaded and nothing of the external one stays active.

import fs from "node:fs/promises";
import { join } from "node:path";
import { assert, assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { PluginSettingsAmbiguousOwnerError } from "../../../writer/lib/plugin-settings.ts";
import type { DynamicVariableContext, PluginRouteContext } from "../../../writer/types.ts";

const NAME = "same";
const BACKEND = { backendModule: "handler.js" };

interface Source {
  /** Manifest fields next to `name` and `displayName`. */
  readonly manifest?: Record<string, unknown>;
  readonly files?: Record<string, string>;
}

/** What the modules of the plugins did, as `<action> <label>`. */
const seen: string[] = [];

/** Module that records its import and every call; `after` ends its `register()`. */
const backend = (label: string, after = "") =>
  `const seen = globalThis.refusalSeen;
  seen.push("import ${label}");
  export async function register({ hooks, getSettings }) {
    hooks.onHandlerStart(() => seen.push("event ${label}"));
    hooks.register("post-response", () => { seen.push("hook ${label}"); });
    ${after}
  }
  export const getDynamicVariables = () => ({ from: "${label}" });
  export const registerRoutes = () => { seen.push("routes ${label}"); };`;

async function writePlugin(dir: string, name: string, displayName: string, source: Source) {
  await fs.mkdir(join(dir, name), { recursive: true });
  const manifest = { name, displayName, ...source.manifest };
  await fs.writeFile(join(dir, name, "plugin.json"), JSON.stringify(manifest));
  for (const [file, content] of Object.entries(source.files ?? {})) {
    await fs.writeFile(join(dir, name, file), content);
  }
}

/** Load a built-in and an external plugin, both named `name`, next to other built-in plugins. */
async function load(
  builtin: Source,
  external: Source,
  {
    name = NAME,
    others = {},
    saved,
  }: {
    name?: string;
    others?: Record<string, Source>;
    saved?: Record<string, unknown>;
  } = {},
) {
  seen.length = 0;
  const root = await makeTempDir({ prefix: "pm-refusal-" });
  const builtinDir = join(root, "builtin");
  const externalDir = join(root, "external");
  // Sorted, because the file system may list the directories as they were created.
  for (const [dir, source] of Object.entries({ ...others, [name]: builtin }).sort()) {
    await writePlugin(builtinDir, dir, dir === name ? "built-in" : dir, source);
  }
  await writePlugin(externalDir, name, "external", external);
  if (saved) {
    const dir = join(root, "playground", "_plugins", name);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(join(dir, "config.json"), JSON.stringify(saved));
  }

  const warnStub = stub(console, "warn", () => {});
  const errorStub = stub(console, "error", () => {});
  try {
    const hooks = new HookDispatcher();
    const pm = new PluginManager(builtinDir, externalDir, hooks, join(root, "playground"));
    await pm.init();
    const kept = warnStub.calls
      .map((call) => call.args.map(String).join(" "))
      .filter((line) => line.includes("the built-in plugin stays loaded"))
      .map((line) => JSON.parse(line.slice(line.indexOf("{"))) as Record<string, unknown>);
    return {
      pm,
      hooks,
      kept,
      logs: JSON.stringify([...warnStub.calls, ...errorStub.calls].map((call) => call.args)),
      builtinDir: join(builtinDir, name),
      externalDir: join(externalDir, name),
    };
  } finally {
    warnStub.restore();
    errorStub.restore();
  }
}

type Loaded = Awaited<ReturnType<typeof load>>;

const names = ({ pm }: Loaded) => pm.getPlugins().map((p) => p.displayName);

/** Use every active contribution of the backend modules and return what ran. */
async function useBackend({ pm, hooks }: Loaded) {
  seen.length = 0;
  await hooks.dispatch("post-response", {});
  for (const { registerRoutes } of pm.getPluginRouteRegistrars()) {
    await registerRoutes({} as PluginRouteContext);
  }
  const { from } = await pm.getDynamicVariables({} as DynamicVariableContext);
  return { ran: [...seen], from };
}

const usedBuiltin = {
  ran: ["event built-in", "hook built-in", "routes built-in"],
  from: "built-in",
};

test("a built-in plugin stays loaded when the external one is refused", async (t) => {
  (globalThis as Record<string, unknown>).refusalSeen = seen;

  const healthy: Source = { manifest: BACKEND, files: { "handler.js": backend("built-in") } };
  const fragment = (extra: Record<string, unknown> = {}) => ({
    ...BACKEND,
    promptFragments: [{ file: "a.md", variable: "a" }],
    ...extra,
  });
  const throwing: Source = {
    manifest: BACKEND,
    files: { "handler.js": backend("external", 'throw new Error("broken");') },
  };
  const unsafe: Source = {
    manifest: fragment(),
    files: { "handler.js": backend("external"), "a.md": '{{ include "b" }}' },
  };

  const cases: Record<string, { external: Source; importsExternal: boolean }> = {
    "its register() throws": { external: throwing, importsExternal: true },
    "its hooks do not match its manifest": {
      external: {
        manifest: { ...BACKEND, hooks: [] },
        files: { "handler.js": backend("external") },
      },
      importsExternal: true,
    },
    "a priority of its handlers cannot be compared": {
      external: {
        manifest: BACKEND,
        files: {
          "handler.js": backend(
            "external",
            'hooks.register("post-response", () => {}, { priority: Symbol("late") });',
          ),
        },
      },
      importsExternal: true,
    },
    "its module cannot be imported": {
      external: { manifest: BACKEND, files: { "handler.js": 'import "./missing.js";' } },
      importsExternal: false,
    },
    "its module lies outside its directory": {
      external: { manifest: { backendModule: "../handler.js" } },
      importsExternal: false,
    },
    "its fragment is unsafe": { external: unsafe, importsExternal: false },
    "its fragment is missing": {
      external: { manifest: fragment(), files: { "handler.js": backend("external") } },
      importsExternal: false,
    },
    "its fragment lies outside its directory": {
      external: {
        manifest: fragment({ promptFragments: [{ file: "../a.md", variable: "a" }] }),
        files: { "handler.js": backend("external") },
      },
      importsExternal: false,
    },
  };

  try {
    await t.step("registration and later callbacks see only the built-in view", async () => {
      const saved = {
        note: "sentinel-overlap",
        old: "sentinel-alias",
        secret: "sentinel-secret",
        extra: { nested: "sentinel-unknown" },
      };
      const builtin: Source = {
        manifest: {
          ...BACKEND,
          settingsSchema: {
            type: "object",
            "x-schema-version": 1,
            properties: {
              note: { type: "string", default: "local" },
              current: { type: "string", "x-previous-names": ["old"] },
              secret: { type: "string", writeOnly: true },
            },
          },
        },
        files: {
          "handler.js": `
            const record = async (read) => globalThis.refusalSeen.push(JSON.stringify(await read()));
            export async function register({ getSettings, hooks }) {
              await record(getSettings);
              hooks.register("post-response", async () => { await record(getSettings); });
            }
            export const getDynamicVariables = async ({ getSettings }) => ({ from: await getSettings() });
            export const registerRoutes = async ({ getSettings }) => { await record(getSettings); };`,
        },
      };
      const failures: Source[] = [
        { files: { "plugin.json": "{" } },
        { manifest: { name: "wrong" } },
        { manifest: { hooks: [{ stage: "strip-tags" }] } },
        unsafe,
        { manifest: BACKEND },
        {
          manifest: BACKEND,
          files: {
            "handler.js": backend("external", "throw new Error((await getSettings()).secret);"),
          },
        },
      ];
      for (const external of failures) {
        const { pm, hooks, logs } = await load(builtin, external, { saved });
        assert(!logs.includes("sentinel-"));
        const safe = { note: "local" };
        assertEquals(seen.at(-1), JSON.stringify(safe));
        seen.length = 0;
        await hooks.dispatch("post-response", {});
        for (const { registerRoutes } of pm.getPluginRouteRegistrars()) {
          await registerRoutes({
            getSettings: () => pm.getPluginSettings(NAME),
          } as PluginRouteContext);
        }
        assertEquals(seen, [JSON.stringify(safe), JSON.stringify(safe)]);
        assertEquals(await pm.getDynamicVariables({} as DynamicVariableContext), { from: safe });
      }
      const { pm } = await load(builtin, {}, { saved });
      assertEquals(await pm.getPluginSettings(NAME), saved);
    });

    for (const [reason, { external, importsExternal }] of Object.entries(cases)) {
      await t.step(reason, async () => {
        const loaded = await load(healthy, external);
        assertEquals(names(loaded), ["built-in"]);
        assertEquals(
          seen,
          importsExternal ? ["import external", "import built-in"] : ["import built-in"],
        );
        assertEquals(await useBackend(loaded), usedBuiltin);
        assertEquals(loaded.kept, [
          { plugin: NAME, refusedDir: loaded.externalDir, dir: loaded.builtinDir },
        ]);
      });
    }

    await t.step("the declared contributions are those of the built-in plugin", async () => {
      const declare = (label: string): Source => ({
        manifest: fragment({
          frontendStyles: [`${label}.css`],
          frontendImports: [`${label}.js`],
          actionButtons: [{ id: label, label }],
          promptStripTags: [label],
          settingsSchema: { type: "object", properties: { from: { default: label } } },
          parameters: [{ name: `${label}-parameter` }],
        }),
        files: {
          "handler.js": label === "external" ? "throw new Error('broken');" : backend(label),
          "a.md": label,
          [`${label}.css`]: "",
          [`${label}.js`]: "",
        },
      });
      const { pm } = await load(declare("builtin"), declare("external"));
      assertEquals(pm.getPluginStyles(NAME), ["builtin.css"]);
      assertEquals([...pm.getPluginAllowedJsFiles(NAME)], ["builtin.js"]);
      assertEquals(
        pm.getPluginActionButtons(NAME).map((b) => b.id),
        ["builtin"],
      );
      assertEquals(
        pm.getStripTagDeclarations().map((d) => d.tags),
        [["builtin"]],
      );
      assertEquals((await pm.getPluginSettings(NAME)).from, "builtin");
      assertEquals((await pm.getPromptVariables()).variables, { a: "builtin" });
      assertEquals(
        pm
          .getParameters()
          .filter((p) => p.source === NAME)
          .map((p) => p.name),
        ["builtin-parameter", "a"],
      );
    });

    await t.step("the built-in plugin needs no backend module", async () => {
      const loaded = await load({}, throwing);
      assertEquals(names(loaded), ["built-in"]);
      assertEquals(await useBackend(loaded), { ran: [], from: undefined });
      assertEquals(loaded.kept.length, 1);
    });

    await t.step("the order of the plugins does not change", async () => {
      // Refuse each plugin in turn: whatever order the file system lists them
      // in, only one of them is the last one.
      const all = ["aaa", "mmm", "zzz"];
      for (const name of all) {
        const others = Object.fromEntries(
          all.filter((other) => other !== name).map((other) => [other, healthy]),
        );
        const order = async (external: Source) => {
          const { pm, hooks } = await load(healthy, external, { name, others });
          return [
            pm.getPlugins().map((p) => p.name),
            hooks.introspect()["post-response"].map((h) => h.plugin),
          ];
        };
        const replaced = await order(healthy);
        assertEquals(await order(throwing), replaced);
        assertEquals(await order(unsafe), replaced);
      }
    });

    await t.step("no plugin is left when both are refused", async () => {
      for (const [builtin, external] of [
        [throwing, throwing],
        [unsafe, throwing],
        [throwing, unsafe],
        [unsafe, unsafe],
      ] as const) {
        const loaded = await load(builtin, external);
        assertEquals(names(loaded), []);
        assertEquals(await useBackend(loaded), { ran: [], from: undefined });
        assertEquals(loaded.hooks.getHandlerEventSubscribers(), {});
        assertEquals(loaded.kept, []);
      }
    });

    await t.step("the module of a replaced built-in plugin is not imported", async () => {
      const loaded = await load(healthy, {
        manifest: BACKEND,
        files: { "handler.js": backend("external") },
      });
      assertEquals(names(loaded), ["external"]);
      assertEquals(seen, ["import external"]);
      assertEquals(loaded.kept, []);
    });
  } finally {
    delete (globalThis as Record<string, unknown>).refusalSeen;
  }
});

test("a built-in plugin stays loaded when external discovery fails", async () => {
  const root = await makeTempDir({ prefix: "pm-discovery-" });
  const builtin = join(root, "builtin");
  const external = join(root, "external");
  const playground = join(root, "playground");
  const start = async (dir: string) => {
    const pm = new PluginManager(builtin, dir, new HookDispatcher(), playground);
    await pm.init();
    return pm;
  };
  const content = '{ "enabled": false, "note": "sentinel-discovery" }\n';
  const names = [NAME, "unrelated"];
  for (const name of names) {
    await writePlugin(builtin, name, "local", {
      manifest: {
        settingsSchema: {
          type: "object",
          "x-schema-version": 1,
          properties: { note: { default: "safe" }, enabled: { default: true } },
        },
      },
    });
    const dir = join(playground, "_plugins", name);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(join(dir, "config.json"), content);
  }
  await writePlugin(external, NAME, "replacement", {});
  const readdir = fs.readdir;
  const denied = stub(fs, "readdir", ((...args: Parameters<typeof readdir>) =>
    args[0] === external
      ? Promise.reject(Object.assign(new Error("permission denied"), { code: "EACCES" }))
      : readdir(...args)) as typeof readdir);
  try {
    const pm = await start(external);
    for (const name of names) {
      assertEquals(await pm.getPluginSettings(name), { note: "safe", enabled: false });
      await assertRejects(() => pm.savePluginSettings(name, {}), PluginSettingsAmbiguousOwnerError);
      assertEquals(
        await fs.readFile(join(playground, "_plugins", name, "config.json"), "utf8"),
        content,
      );
    }
  } finally {
    denied.restore();
  }
  const relative = await start("relative/external");
  assertEquals(await relative.getPluginSettings(NAME), { note: "safe", enabled: false });
  await assertRejects(
    () => relative.savePluginSettings(NAME, {}),
    PluginSettingsAmbiguousOwnerError,
  );

  const incomplete = join(root, "incomplete");
  await fs.mkdir(join(incomplete, NAME), { recursive: true });
  await fs.mkdir(join(incomplete, "other"));
  const warn = stub(console, "warn", () => {});
  try {
    const missing = await start(incomplete);
    assertEquals(await missing.getPluginSettings(NAME), { note: "safe", enabled: false });
    assertEquals(await missing.getPluginSettings("unrelated"), JSON.parse(content));
    const warnings = warn.calls.map((c) => c.args.join(" ")).join("\n");
    assert(warnings.includes(join(incomplete, NAME, "plugin.json")));
    assert(warnings.includes("ENOENT"));
    assert(!warnings.includes(join(incomplete, "other")));
    assert(!warnings.includes("sentinel-discovery"));
  } finally {
    warn.restore();
  }
  const absent = await start(join(root, "absent"));
  assertEquals(await absent.getPluginSettings(NAME), JSON.parse(content));
  const loaded = await start(external);
  assertEquals(loaded.getPluginDir(NAME), join(external, NAME));
  for (const name of names) {
    assertEquals(await loaded.getPluginSettings(name), JSON.parse(content));
    await loaded.savePluginSettings(name, { note: "new" });
    assertEquals((await loaded.getPluginSettings(name)).note, "new");
  }
});
