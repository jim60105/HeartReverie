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
import process from "node:process";
import { assert, assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import { Hono } from "@hono/hono";
import { makeTempDir, test } from "../../_support/harness.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { PluginSettingsUnreadableError } from "../../../writer/lib/plugin-settings.ts";
import { registerPluginRoutes } from "../../../writer/routes/plugins.ts";
import { registerPluginSettingsRoutes } from "../../../writer/routes/plugin-settings.ts";
import type { AppConfig } from "../../../writer/types.ts";

const SECRET = "s3cret-value";

/** A failure of a file system call, such as `EIO`. */
function systemError(code: string): Error {
  return Object.assign(new Error(`${code}: test`), { code });
}

/** An app with the plugin `demo`, whose settings directory is `dir`. */
async function setup(schemaVersion = 1) {
  const root = await makeTempDir({ prefix: "plugin-settings-file-" });
  const dir = join(root, "playground", "_plugins", "demo");
  await fs.mkdir(join(root, "plugins", "demo"), { recursive: true });
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    join(root, "plugins", "demo", "plugin.json"),
    JSON.stringify({
      name: "demo",
      displayName: "Demo",
      settingsSchema: {
        "x-schema-version": schemaVersion,
        type: "object",
        properties: {
          note: { type: "string", default: "default note" },
          password: { type: "string", writeOnly: true },
        },
      },
    }),
  );
  const pluginManager = new PluginManager(
    join(root, "plugins"),
    undefined,
    new HookDispatcher(),
    join(root, "playground"),
  );
  await pluginManager.init();
  const app = new Hono();
  registerPluginRoutes(app, { pluginManager, config: {} as AppConfig });
  registerPluginSettingsRoutes(app, { pluginManager });
  const request = async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(
      new Request(`http://localhost/api/plugins${path}`, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await res.text();
    return { status: res.status, text, body: text ? JSON.parse(text) : null };
  };
  return { dir, file: join(dir, "config.json"), pluginManager, request };
}

test("settings file of a plugin", async (t) => {
  const warnStub = stub(console, "warn", () => {});
  const logStub = stub(console, "log", () => {});
  try {
    await t.step("the plugin list masks writeOnly fields, and saving it keeps them", async () => {
      const { file, request } = await setup();
      await fs.writeFile(file, JSON.stringify({ note: "mine", password: SECRET }));

      const list = await request("GET", "");
      assertEquals(list.status, 200);
      assert(!list.text.includes(SECRET));
      const [plugin] = list.body;
      assertEquals(plugin.settings, { note: "mine", password: null });
      assertEquals(plugin.settingsUnreadable, false);

      const saved = await request("PUT", "/demo/settings", { ...plugin.settings, note: "new" });
      assertEquals(saved.status, 200);
      assertEquals(JSON.parse(await fs.readFile(file, "utf8")), { note: "new", password: SECRET });
    });

    const unusable: Record<string, string> = {
      "cut off": `{"password":"${SECRET}","note":"mi`,
      "not JSON": SECRET,
      empty: "",
      "an array": "[]",
      null: "null",
    };
    for (const [kind, content] of Object.entries(unusable)) {
      await t.step(`a file that is ${kind} is reported and stays as it is`, async () => {
        const { file, pluginManager, request } = await setup();
        await fs.writeFile(file, content);

        const list = await request("GET", "");
        assertEquals(list.body[0].settings, { note: "default note" });
        assertEquals(list.body[0].settingsUnreadable, true);

        for (const [method, body] of [
          ["GET", undefined],
          ["PUT", { note: "new" }],
          ["PUT", { note: 5 }],
        ] as const) {
          const res = await request(method, "/demo/settings", body);
          assertEquals([res.status, res.body.type], [409, "plugin-settings:unreadable"], method);
          assert(res.body.detail.includes("_plugins/demo/config.json"));
          assert(!res.text.includes(SECRET));
        }
        await assertRejects(
          () => pluginManager.savePluginSettings("demo", { note: "new" }),
          PluginSettingsUnreadableError,
        );
        const valid = await request("POST", "/demo/settings/validate", { note: "new" });
        assertEquals([valid.status, valid.body], [200, { errors: [], warnings: [] }]);
        const invalid = await request("POST", "/demo/settings/validate", { note: 5 });
        assertEquals([invalid.status, invalid.body.errors[0].path], [200, "note"]);

        assertEquals(await fs.readFile(file, "utf8"), content);
        assertEquals(await pluginManager.getPluginSettings("demo"), { note: "default note" });
      });
    }

    await t.step("a path that cannot be read as a file is reported too", async () => {
      const { file, request } = await setup();
      await fs.mkdir(file);
      assertEquals((await request("GET", "/demo/settings")).status, 409);
      assertEquals((await request("PUT", "/demo/settings", { note: "new" })).status, 409);
    });

    await t.step("a damaged file is also reported when the schema is not supported", async () => {
      const { file, request } = await setup(99);
      await fs.writeFile(file, unusable["cut off"]!);
      assertEquals((await request("GET", "")).body[0].settingsUnreadable, true);
      for (const [method, body] of [
        ["GET", undefined],
        ["PUT", { note: "new" }],
      ] as const) {
        const res = await request(method, "/demo/settings", body);
        assertEquals([res.status, res.body.type], [409, "plugin-settings:unreadable"], method);
      }
    });

    // A save reads the file twice: for the validation, and directly before writing.
    for (const failing of [1, 2]) {
      await t.step(`a save keeps the file when its read ${failing} fails`, async () => {
        const { file, pluginManager, request } = await setup();
        const content = JSON.stringify({ note: "mine", password: SECRET });
        await fs.writeFile(file, content);
        const readFile = fs.readFile;
        const settings = { note: "new", password: null };
        const saveWithFailure = async <T>(save: () => Promise<T>): Promise<T> => {
          let reads = 0;
          const readStub = stub(fs, "readFile", ((...args: Parameters<typeof readFile>) =>
            args[0] === file && ++reads === failing
              ? Promise.reject(systemError("EIO"))
              : readFile(...args)) as typeof readFile);
          try {
            return await save();
          } finally {
            readStub.restore();
            assert(reads >= failing, "the save has not reached the failing read");
          }
        };

        const res = await saveWithFailure(() => request("PUT", "/demo/settings", settings));
        assertEquals([res.status, res.body.type], [409, "plugin-settings:unreadable"]);
        await saveWithFailure(() =>
          assertRejects(
            () => pluginManager.savePluginSettings("demo", settings),
            PluginSettingsUnreadableError,
          ),
        );
        assertEquals(await fs.readFile(file, "utf8"), content);
      });
    }

    await t.step("setting the file aside keeps its content and allows saving", async () => {
      const { dir, file, request } = await setup();
      await fs.writeFile(file, unusable["cut off"]!);

      const res = await request("POST", "/demo/settings/set-aside");
      assertEquals(res.status, 200);
      assert(/^config\.json\.bak-[\w-]+$/.test(res.body.backup));
      assertEquals(await fs.readdir(dir), [res.body.backup]);
      assertEquals(await fs.readFile(join(dir, res.body.backup), "utf8"), unusable["cut off"]);

      assertEquals((await request("GET", "/demo/settings")).body.note, "default note");
      assertEquals((await request("PUT", "/demo/settings", { note: "new" })).status, 200);
      assertEquals((await fs.readdir(dir)).length, 2);
    });

    await t.step("a usable or missing file is not set aside", async () => {
      const { dir, file, request } = await setup();
      assertEquals((await request("POST", "/demo/settings/set-aside")).body, { backup: null });
      await fs.writeFile(file, '{"note":"mine"}');
      assertEquals((await request("POST", "/demo/settings/set-aside")).body, { backup: null });
      assertEquals(await fs.readdir(dir), ["config.json"]);
    });

    for (const [code, status, body] of [
      ["EACCES", 500, undefined],
      ["ENOENT", 200, { backup: null }], // another request has renamed the file in the meantime
    ] as const) {
      await t.step(`setting the file aside answers with ${status} on ${code}`, async () => {
        const { dir, file, request } = await setup();
        await fs.writeFile(file, unusable["cut off"]!);
        const renameStub = stub(fs, "rename", () => Promise.reject(systemError(code)));
        try {
          const res = await request("POST", "/demo/settings/set-aside");
          assertEquals(res.status, status);
          if (body) assertEquals(res.body, body);
          else assertEquals(res.body.status, status);
          assertEquals(renameStub.calls.length, 1);
        } finally {
          renameStub.restore();
        }
        assertEquals(await fs.readdir(dir), ["config.json"]);
        assertEquals(await fs.readFile(file, "utf8"), unusable["cut off"]);
      });
    }

    await t.step("the route is hidden without a schema and in reader-only mode", async () => {
      const { request } = await setup();
      assertEquals((await request("POST", "/other/settings/set-aside")).status, 404);
      const previous = process.env.HEARTREVERIE_READER_ONLY;
      process.env.HEARTREVERIE_READER_ONLY = "1";
      try {
        assertEquals((await request("POST", "/demo/settings/set-aside")).status, 404);
      } finally {
        if (previous === undefined) delete process.env.HEARTREVERIE_READER_ONLY;
        else process.env.HEARTREVERIE_READER_ONLY = previous;
      }
    });

    await t.step("the log does not quote the file", () => {
      const lines = [...warnStub.calls, ...logStub.calls].map((c) => c.args.join(" "));
      assert(lines.some((line) => line.includes("Plugin config is no JSON object")));
      assert(!lines.some((line) => line.includes(SECRET)));
    });
  } finally {
    warnStub.restore();
    logStub.restore();
  }
});
