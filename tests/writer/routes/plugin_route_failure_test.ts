// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import process from "node:process";
import { assertEquals, assertStringIncludes } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp, initPluginRoutes } from "../../../writer/app.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import type { AppConfig, AppDeps, PluginRouteContext } from "../../../writer/types.ts";

/** Adds `GET <basePath>/early`, then runs `after`. */
const registrar =
  (after: () => void | Promise<void>) =>
  ({ app, basePath }: PluginRouteContext) => {
    app.get(`${basePath}/early`, (c) => c.text("early"));
    return after();
  };

const fail = () => {
  throw new Error("broken on purpose");
};

test("a plugin whose registerRoutes() fails does not stop the server", async () => {
  const root = await makeTempDir({ prefix: "plugin-routes-" });
  const plugins = {
    throwing: registrar(fail),
    rejecting: registrar(async () => {
      await Promise.resolve();
      fail();
    }),
    healthy: registrar(() => {}),
  };
  const deps = {
    config: { PLAYGROUND_DIR: root, READER_DIR: root, ROOT_DIR: root } as unknown as AppConfig,
    safePath: createSafePath(root),
    hookDispatcher: new HookDispatcher(),
    verifyPassphrase,
    pluginManager: {
      getPlugins: () => [],
      getBuiltinDir: () => root,
      hasPlugin: () => true,
      hasSettingsSchema: () => true,
      getPluginSettingsSchema: () => ({ type: "object" }),
      getPluginRouteRegistrars: () =>
        Object.entries(plugins).map(([name, registerRoutes]) => ({
          name,
          registerRoutes,
          dir: `/plugins/${name}`,
        })),
    } as unknown as PluginManager,
  } as unknown as AppDeps;

  const previous = process.env.PASSPHRASE;
  process.env.PASSPHRASE = "test-pass";
  const errorStub = stub(console, "error", () => {});
  try {
    const app = createApp(deps);
    await initPluginRoutes(app);
    const status = async (path: string) =>
      (await app.request(`/api/plugins/${path}`, { headers: { "X-Passphrase": "test-pass" } }))
        .status;

    assertEquals(await status("healthy/early"), 200);
    // The routes that were added before the error are hidden, those of the core are not.
    for (const name of ["throwing", "rejecting"]) {
      assertEquals(await status(`${name}/early`), 404, name);
      assertEquals(await status(`${name}/settings-schema`), 200, name);
    }

    const errors = errorStub.calls.map((call) => call.args.map(String).join(" "));
    assertEquals(errors.length, 2);
    for (const [index, name] of ["throwing", "rejecting"].entries()) {
      assertStringIncludes(errors[index]!, `"plugin":"${name}"`);
      assertStringIncludes(errors[index]!, `/plugins/${name}`);
      assertStringIncludes(errors[index]!, "broken on purpose");
    }
  } finally {
    errorStub.restore();
    if (previous === undefined) delete process.env.PASSPHRASE;
    else process.env.PASSPHRASE = previous;
  }
});
