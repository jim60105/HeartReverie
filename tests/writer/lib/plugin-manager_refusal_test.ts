// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// An external plugin replaces the built-in plugin of its name while the
// directories are read. When a later check refuses the external one, the
// built-in one is loaded and nothing of the external one stays active.

import fs from "node:fs/promises";
import { join } from "node:path";
import { assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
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
  export async function register({ hooks }) {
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
  { name = NAME, others = {} }: { name?: string; others?: Record<string, Source> } = {},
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
