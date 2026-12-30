// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import fs from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { assert, assertEquals } from "@std/assert";
import type { WSContext } from "@hono/hono/ws";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { readerOnlyProblem } from "../../../writer/lib/reader-only.ts";
import { WsConnection } from "../../../writer/routes/ws-connection.ts";
import type { AppConfig, AppDeps, PluginRouteContext } from "../../../writer/types.ts";

/** The `POST` routes that reader-only mode allows. A new entry must not change any data. */
const CHECKS = new Set([
  "/api/templates/lint",
  "/api/templates/preview",
  "/api/stories/:series/:name/preview-prompt",
]);

/** Runs `use` while `HEARTREVERIE_READER_ONLY` has this value. */
async function withMode(value: string | undefined, use: () => Promise<void>): Promise<void> {
  const previous = { ...process.env };
  process.env.PASSPHRASE = "test-pass";
  if (value === undefined) delete process.env.HEARTREVERIE_READER_ONLY;
  else process.env.HEARTREVERIE_READER_ONLY = value;
  try {
    await use();
  } finally {
    for (const name of ["PASSPHRASE", "HEARTREVERIE_READER_ONLY"]) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
}

function makeDeps(root: string): AppDeps {
  return {
    config: {
      PLAYGROUND_DIR: root,
      READER_DIR: root,
      ROOT_DIR: root,
      PROMPT_FILE: join(root, "system.md"),
    } as unknown as AppConfig,
    safePath: createSafePath(root),
    hookDispatcher: new HookDispatcher(),
    verifyPassphrase,
    pluginManager: {
      getPlugins: () => [],
      getBuiltinDir: () => root,
      hasPlugin: () => true,
      hasSettingsSchema: () => false,
      getCombinedStripTagPatterns: () => null,
      getPluginRouteRegistrars: () => [
        {
          name: "demo",
          dir: root,
          registerRoutes: ({ app, basePath }: PluginRouteContext) => {
            app.get(`${basePath}/items`, (c) => c.text("items"));
            app.post(`${basePath}/items`, (c) => c.text("written"));
            app.post(`${basePath}/settings/items`, (c) => c.text("written"));
            app.delete("/demo/items", (c) => c.text("written"));
          },
        },
      ],
    } as unknown as PluginManager,
  } as unknown as AppDeps;
}

async function request(app: ReturnType<typeof createApp>, method: string, path: string) {
  const headers = { "X-Passphrase": "test-pass", "Content-Type": "application/json" };
  const body = method === "GET" || method === "HEAD" ? undefined : "{}";
  const res = await app.request(path, { method, headers, body });
  const problem = (await res
    .clone()
    .json()
    .catch(() => null)) as { type?: string } | null;
  return { status: res.status, refused: res.status === 403 && problem?.type === "reader-only" };
}

test("reader-only mode over HTTP", async (t) => {
  const root = await makeTempDir({ prefix: "reader-only-" });
  await fs.mkdir(join(root, "s", "n"), { recursive: true });
  await fs.writeFile(join(root, "s", "n", "001.md"), "one");
  const app = createApp(makeDeps(root));
  const writes = app.routes
    .filter(({ method }) => method !== "GET" && method !== "ALL")
    .map(({ method, path }) => ({
      method,
      route: path,
      path: path.replace(/:path\{[^}]*\}/, "a.md").replace(/:\w+/g, "1"),
    }));

  await t.step("refuses every route that is not listed as a check", () =>
    withMode("1", async () => {
      const status = await app.request("/api/prompt-status", {
        headers: { "X-Passphrase": "test-pass" },
      });
      assertEquals(await status.json(), {
        readerOnly: true,
        restrictedSyntax: true,
        source: "unavailable",
        promptRemapped: false,
      });
      const allowed = new Set<string>();
      for (const { method, route, path } of writes) {
        const { status, refused } = await request(app, method, path);
        if (/^\/api\/plugins\/:name\/settings/.test(route)) {
          assertEquals(status, 404, `${method} ${route}`);
        } else if (!refused) {
          assertEquals(method, "POST", route);
          allowed.add(route);
        }
      }
      assertEquals(allowed, CHECKS);
      // Nothing answers this method, and it is refused all the same.
      assert((await request(app, "PATCH", "/api/stories/s/n")).refused);
      assertEquals(await fs.readdir(join(root, "s", "n")), ["001.md"]);
      assertEquals(await fs.readdir(root), ["s"]);
    }),
  );

  await t.step("cannot be tricked by another method or another form of a path", () =>
    withMode("1", async () => {
      for (const [method, path] of [
        ["OPTIONS", "/demo/items"],
        ["PROPFIND", "/api/stories/s/n/init"],
        ["PUT", "/api/templates/lint"],
        ["DELETE", "/api/stories/s/n/preview-prompt"],
        ["POST", "/%61pi/stories/s/n/init"],
        ["POST", "/api/stories/s/n%0A/init"],
        ["POST", "/api/stories/s/n/init?x=/api/templates/lint"],
        ["POST", "/api/templates/lint/"],
        ["POST", "/api/templates//lint"],
        ["POST", "/api/templates/LINT"],
        ["POST", "/api/templates/lint%0A"],
        ["POST", "/x/api/templates/lint"],
      ] as const) {
        assert((await request(app, method, path)).refused, `${method} ${path}`);
      }
      const headers = { "X-Passphrase": "test-pass", "X-HTTP-Method-Override": "GET" };
      const res = await app.request("/api/stories/s/n/init", { method: "POST", headers });
      assertEquals(res.status, 403);
    }),
  );

  await t.step("answers the checks as usual", async () => {
    for (const route of CHECKS) {
      const path = route.replace(":series", "s").replace(":name", "n");
      let usual: unknown;
      await withMode(undefined, async () => {
        usual = await request(app, "POST", path);
      });
      await withMode("1", async () => assertEquals(await request(app, "POST", path), usual));
    }
  });

  await t.step("still reads, and still asks for the passphrase first", () =>
    withMode("1", async () => {
      for (const path of [
        "/api/auth/verify",
        "/api/stories",
        "/api/stories/s/n/chapters",
        "/api/stories/s/n/export",
        "/api/plugins/demo/items",
      ]) {
        assertEquals((await request(app, "GET", path)).status, 200, path);
        assertEquals((await request(app, "HEAD", path)).status, 200, path);
      }
      const res = await app.request("/api/stories/s/n/init", { method: "POST" });
      assertEquals(res.status, 401);
    }),
  );

  for (const value of [undefined, "0", "true"]) {
    await t.step(`refuses nothing while the variable is ${value}`, () =>
      withMode(value, async () => {
        for (const { method, route, path } of writes) {
          // The chat routes and the plugin action need more dependencies than this test has.
          if (/\/(?:chat|run-prompt)/.test(route)) continue;
          assertEquals((await request(app, method, path)).refused, false, `${method} ${route}`);
        }
      }),
    );
  }
});

test("reader-only mode over the WebSocket", async (t) => {
  /** Sends a message with these fields and returns the answers. */
  const exchange = async (message: Record<string, unknown>) => {
    const conn = new WsConnection({ safePath: createSafePath("/nonexistent") } as AppDeps);
    const answers: Record<string, unknown>[] = [];
    const ws = {
      readyState: 1,
      send: (data: string) => answers.push(JSON.parse(data)),
      close: () => {},
    } as unknown as WSContext;
    const send = (data: unknown) =>
      conn.onMessage(ws, new MessageEvent("message", { data: JSON.stringify(data) }));
    try {
      await send({ type: "auth", passphrase: "test-pass" });
      assertEquals(answers.splice(0), [{ type: "auth:ok" }]);
      await send(message);
      return answers;
    } finally {
      conn.dispose();
    }
  };

  for (const type of ["chat:send", "chat:resend", "chat:continue"]) {
    await t.step(`refuses ${type}`, () =>
      withMode("1", async () => {
        const answers = await exchange({ type, id: "1", series: "s", story: "n", message: "m" });
        assertEquals(answers, [
          { type: "chat:error", id: "1", detail: readerOnlyProblem().detail },
        ]);
      }),
    );
  }

  await t.step("refuses plugin-action:run", () =>
    withMode("1", async () => {
      const message = { type: "plugin-action:run", correlationId: "1", pluginName: "demo" };
      assertEquals(await exchange(message), [
        { type: "plugin-action:error", correlationId: "1", problem: readerOnlyProblem() },
      ]);
    }),
  );

  await t.step("refuses a type that it does not know", () =>
    withMode("1", async () => {
      assertEquals(await exchange({ type: "future:write" }), [
        { type: "error", detail: readerOnlyProblem().detail },
      ]);
    }),
  );

  for (const type of ["subscribe", "chat:abort", "plugin-action:abort"]) {
    await t.step(`answers ${type} as usual`, async () => {
      const message = { type, id: "1", correlationId: "1", series: "s", story: "n" };
      let usual: unknown;
      await withMode(undefined, async () => {
        usual = await exchange(message);
      });
      await withMode("1", async () => assertEquals(await exchange(message), usual));
    });
  }
});
