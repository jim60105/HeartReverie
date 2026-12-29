# Design

## Context

- `PluginSettingsService.getSettingsForResponse()` masks the fields in `audit.writeOnlyKeys`, which are the top-level fields with `writeOnly: true`. `GET /api/plugins` used `getSettings()`, which is meant for the plugins themselves.
- `validateAndPrepare()` replaces a `null` in such a field with the saved value before it checks the types, and `""` clears the field. A masked value can therefore not end up in the file.
- `#readDiskConfig()` logged a warning and returned `{}` for every failure. `getSettings()`, `validateAndPrepare()` and `commit()` could not tell a damaged file from a missing one.
- `usePlugins.ts` stores the `settings` of `GET /api/plugins` for the plugin frontends. Among the plugins of both repositories only `sd-webui-image-gen` declares a `writeOnly` field, and its frontend does not read it.

Other places that could send settings to the browser:

| Place | Result |
| --- | --- |
| `GET /api/plugins/:name/settings` | masks already |
| `PUT` and `POST /validate` | return only errors and warnings |
| `GET /api/plugins/action-buttons`, `GET /api/plugins/parameters` | contain no settings |
| Event `plugin-settings:changed` | stays in the browser and contains what the user has just entered |
| Log | contains the names of changed fields only |

## Goals / Non-Goals

**Goals:** no response of the core contains a write-only value, and no save destroys a file that the server could not read.

**Non-Goals:**

- Nested `writeOnly` fields. The mask and the merge support the top level only, and no plugin uses more.
- Repairing a damaged file, or reading parts of it.
- Writing `config.json` atomically. That would make damage less likely, but it is not needed to protect the content.
- A new message for a file that fails its schema. `x-legacy-warnings` handles that.

## Decisions

**`#readDiskConfig()` returns `{ ok: true, config } | { ok: false }`.** `ENOENT` is the only failure that counts as an empty file. No permission, a directory of that name, invalid JSON, and JSON that is no object count as unreadable. The log names the file but not the message of the JSON parser, because that message can quote the content.

**Refuse a save when either of its two reads fails.** `validateAndPrepare()` replaces a masked `null` with the saved value, so it needs the file. When this read fails, it treats the saved values as missing and says so with `unreadable`. The `PUT` route and `saveSettings()` check this flag first, for two reasons: the validation could otherwise blame a field, such as a masked password, instead of the file, and a later read that succeeds would let the settings be written without the password. `POST /validate` ignores the flag. `commit()` reads the file once more directly before writing. Every write passes through it, and it throws `PluginSettingsUnreadableError`, which the route maps to 409.

**Read the file also when the version of the schema is not supported.** The settings are the defaults then, but whether the file is unreadable does not depend on the schema.

**Keep `getSettings()` tolerant.** Hooks call it during a generation. An exception there would turn a damaged settings file into a failing chat. The notification in the reader tells the user that the defaults are in use.

**Answer `GET` with 409 instead of the defaults plus a flag.** `report-settings-load-failures` made the page show no form when the settings cannot be loaded, so a client that knows nothing about the new type already behaves safely. `GET /api/plugins` has to list the plugin, so it uses a flag there.

**Let the user decide when the file moves.** The server could rename a damaged file on its own during the next save, but the user would then hardly learn that the values changed. The separate endpoint renames only a file that is unreadable at this moment, so a double click or a late request does not move a good one. If another request has renamed the file in between, the answer is `{ "backup": null }`. The name contains the time, so an older backup is not overwritten.

**Emit `plugin-settings:changed` after a file was set aside.** The file can become unreadable while the reader is open. The plugin frontends then still hold the earlier values, whereas the form and the backend use the defaults.

**Mask by using `getPluginSettingsForResponse()` in the list.** Both routes then share one rule.

## Risks / Trade-offs

- [A file is damaged because the server stopped while writing it] → The content that was written stays in the backup.
- [A request reads the file while another one is writing it] → It can see a part of the content and report the file as unreadable. Nothing is written in this case, and the next attempt works. Atomic writes would remove this case; see the non-goals.
- [The volume does not allow renaming] → The endpoint answers with 500, the file stays, and the page keeps the button.
- Reader-only servers have no settings routes. Their reader shows the notification only.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In the user interface: the notification 「外掛設定無法讀取」, the explanation and the button 「保留舊檔並改用預設值」 on the settings page, 「已改用預設值」, 「無法保留舊檔」 and the reason of a refused save.
- In `docs/plugin-dev/settings.md`: the section 「無法讀取的 `config.json`」 and the rows of the table.
- In `docs/author/plugin-settings.md`: the end of the section 「設定值的存放位置」.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
index 2133e8e..d9308e2 100644
--- a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
+++ b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
@@ -2,6 +2,7 @@
 
 import { flushPromises, mount } from "@vue/test-utils";
 import PluginSettingsPage from "@/components/PluginSettingsPage.vue";
+import { onEvent } from "@/lib/event-bus";
 
 const notifyMock = vi.fn();
 
@@ -397,8 +398,11 @@ describe("PluginSettingsPage", () => {
     expect(notifyMock).not.toHaveBeenCalled();
   });
 
+  const unreadable = () => makeResponse(409, { type: "plugin-settings:unreadable", detail: "x" });
+
   const failures: Array<[string, () => Promise<Response>, string]> = [
     ["answers with an error", async () => makeResponse(500, { detail: "x" }), "500"],
+    ["cannot read the settings file", async () => unreadable(), "設定檔"],
     ["cannot be reached", () => Promise.reject(new TypeError("network")), ""],
   ];
 
@@ -470,6 +474,92 @@ describe("PluginSettingsPage", () => {
     },
   );
 
+  it("offers to set an unreadable settings file aside, and then shows the defaults", async () => {
+    installFetch({
+      schema: { type: "object", properties: { greeting: { type: "string" } } },
+      settings: { greeting: "default" },
+    });
+    const inner = globalThis.fetch;
+    let aside = false;
+    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
+      if (url.endsWith("/settings") && !aside) return unreadable();
+      if (url.endsWith("/settings/set-aside") && init?.method === "POST") {
+        aside = true;
+        return makeResponse(200, { backup: "config.json.bak-1" });
+      }
+      return inner(url, init);
+    });
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    expect(wrapper.find("form").exists()).toBe(false);
+
+    const changed = vi.fn();
+    const stop = onEvent("plugin-settings:changed", changed);
+    await wrapper.get(".error-message button").trigger("click");
+    await flushPromises();
+    stop();
+    expect(changed.mock.calls).toEqual([[{ name: "demo", settings: { greeting: "default" } }]]);
+    expect(notifyMock.mock.calls[0]![0].body).toContain("config.json.bak-1");
+    expect((wrapper.get("input[type='text']").element as HTMLInputElement).value).toBe("default");
+  });
+
+  it("keeps the page when the settings file cannot be set aside", async () => {
+    installFetch({ schema: { type: "object", properties: {} } });
+    const inner = globalThis.fetch;
+    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
+      if (url.endsWith("/settings")) return unreadable();
+      if (url.endsWith("/settings/set-aside")) return makeResponse(500, {});
+      return inner(url, init);
+    });
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    await wrapper.get(".error-message button").trigger("click");
+    await flushPromises();
+    expect(notifyMock.mock.calls[0]![0].level).toBe("error");
+    expect(wrapper.find(".error-message button").exists()).toBe(true);
+  });
+
+  it("names a new failure instead of the unreadable file it has set aside", async () => {
+    installFetch({ schema: { type: "object", properties: {} } });
+    const inner = globalThis.fetch;
+    let aside = false;
+    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
+      if (url.endsWith("/settings/set-aside")) {
+        aside = true;
+        return makeResponse(200, { backup: "config.json.bak-1" });
+      }
+      if (!url.endsWith("/settings")) return inner(url, init);
+      if (aside) throw new TypeError("network");
+      return unreadable();
+    });
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    await wrapper.get(".error-message button").trigger("click");
+    await flushPromises();
+    expect(wrapper.find("form").exists()).toBe(false);
+    expect(wrapper.find(".error-message button").exists()).toBe(false);
+    expect(wrapper.get(".error-message").text()).toContain("網路錯誤");
+  });
+
+  it("keeps the edits when the server refuses to overwrite an unreadable file", async () => {
+    installFetch({
+      schema: { type: "object", properties: { greeting: { type: "string" } } },
+      settings: { greeting: "hi" },
+    });
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    await wrapper.find("input[type='text']").setValue("edited");
+    const inner = globalThis.fetch;
+    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
+      init?.method === "PUT" ? unreadable() : inner(url, init),
+    );
+    await wrapper.find("form").trigger("submit");
+    await flushPromises();
+    expect(notifyMock.mock.calls[0]![0].level).toBe("error");
+    expect(notifyMock.mock.calls[0]![0].body).toContain("設定檔");
+    expect((wrapper.get("input[type='text']").element as HTMLInputElement).value).toBe("edited");
+  });
+
   it("names the schema as the cause when neither it nor the settings load", async () => {
     vi.stubGlobal("fetch", async (url: string) =>
       makeResponse(url.endsWith("/settings-schema") ? 503 : 500, {}),
diff --git a/reader-src/src/composables/__tests__/usePlugins.test.ts b/reader-src/src/composables/__tests__/usePlugins.test.ts
index 6496af3..9ff021b 100644
--- a/reader-src/src/composables/__tests__/usePlugins.test.ts
+++ b/reader-src/src/composables/__tests__/usePlugins.test.ts
@@ -47,6 +47,28 @@ describe("usePlugins", () => {
     expect(p.pluginsSettled.value).toBe(true);
   });
 
+  it("reports the plugins whose saved settings cannot be read", async () => {
+    const notify = vi.fn();
+    vi.doMock("@/composables/useNotification", () => ({ useNotification: () => ({ notify }) }));
+    try {
+      const plugin = (name: string, settingsUnreadable: boolean) => ({
+        name,
+        displayName: `外掛 ${name}`,
+        hasSettings: true,
+        settings: {},
+        settingsUnreadable,
+      });
+      mockFetch([plugin("a", true), plugin("b", false)]);
+      await (await getPlugins()).initPlugins();
+      expect(notify).toHaveBeenCalledTimes(1);
+      expect(notify.mock.calls[0]![0].level).toBe("warning");
+      expect(notify.mock.calls[0]![0].body).toContain("外掛 a");
+      expect(notify.mock.calls[0]![0].body).not.toContain("外掛 b");
+    } finally {
+      vi.doUnmock("@/composables/useNotification");
+    }
+  });
+
   it("initPlugins only runs once", async () => {
     mockFetch([]);
     const p = await getPlugins();
diff --git a/tests/writer/routes/plugin-settings-file_test.ts b/tests/writer/routes/plugin-settings-file_test.ts
new file mode 100644
index 0000000..bef2106
--- /dev/null
+++ b/tests/writer/routes/plugin-settings-file_test.ts
@@ -0,0 +1,262 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// This program is free software: you can redistribute it and/or modify
+// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
+// the Free Software Foundation, either version 3 of the License, or
+// (at your option) any later version.
+//
+// This program is distributed in the hope that it will be useful,
+// but WITHOUT ANY WARRANTY; without even the implied warranty of
+// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
+// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
+//
+// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
+// along with this program.  If not, see <https://www.gnu.org/licenses/>.
+
+import fs from "node:fs/promises";
+import { join } from "node:path";
+import process from "node:process";
+import { assert, assertEquals, assertRejects } from "@std/assert";
+import { stub } from "@std/testing/mock";
+import { Hono } from "@hono/hono";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+import { PluginSettingsUnreadableError } from "../../../writer/lib/plugin-settings.ts";
+import { registerPluginRoutes } from "../../../writer/routes/plugins.ts";
+import { registerPluginSettingsRoutes } from "../../../writer/routes/plugin-settings.ts";
+import type { AppConfig } from "../../../writer/types.ts";
+
+const SECRET = "s3cret-value";
+
+/** A failure of a file system call, such as `EIO`. */
+function systemError(code: string): Error {
+  return Object.assign(new Error(`${code}: test`), { code });
+}
+
+/** An app with the plugin `demo`, whose settings directory is `dir`. */
+async function setup(schemaVersion = 1) {
+  const root = await makeTempDir({ prefix: "plugin-settings-file-" });
+  const dir = join(root, "playground", "_plugins", "demo");
+  await fs.mkdir(join(root, "plugins", "demo"), { recursive: true });
+  await fs.mkdir(dir, { recursive: true });
+  await fs.writeFile(
+    join(root, "plugins", "demo", "plugin.json"),
+    JSON.stringify({
+      name: "demo",
+      displayName: "Demo",
+      settingsSchema: {
+        "x-schema-version": schemaVersion,
+        type: "object",
+        properties: {
+          note: { type: "string", default: "default note" },
+          password: { type: "string", writeOnly: true },
+        },
+      },
+    }),
+  );
+  const pluginManager = new PluginManager(
+    join(root, "plugins"),
+    undefined,
+    new HookDispatcher(),
+    join(root, "playground"),
+  );
+  await pluginManager.init();
+  const app = new Hono();
+  registerPluginRoutes(app, { pluginManager, config: {} as AppConfig });
+  registerPluginSettingsRoutes(app, { pluginManager });
+  const request = async (method: string, path: string, body?: unknown) => {
+    const res = await app.fetch(
+      new Request(`http://localhost/api/plugins${path}`, {
+        method,
+        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
+      }),
+    );
+    const text = await res.text();
+    return { status: res.status, text, body: text ? JSON.parse(text) : null };
+  };
+  return { dir, file: join(dir, "config.json"), pluginManager, request };
+}
+
+test("settings file of a plugin", async (t) => {
+  const warnStub = stub(console, "warn", () => {});
+  const logStub = stub(console, "log", () => {});
+  try {
+    await t.step("the plugin list masks writeOnly fields, and saving it keeps them", async () => {
+      const { file, request } = await setup();
+      await fs.writeFile(file, JSON.stringify({ note: "mine", password: SECRET }));
+
+      const list = await request("GET", "");
+      assertEquals(list.status, 200);
+      assert(!list.text.includes(SECRET));
+      const [plugin] = list.body;
+      assertEquals(plugin.settings, { note: "mine", password: null });
+      assertEquals(plugin.settingsUnreadable, false);
+
+      const saved = await request("PUT", "/demo/settings", { ...plugin.settings, note: "new" });
+      assertEquals(saved.status, 200);
+      assertEquals(JSON.parse(await fs.readFile(file, "utf8")), { note: "new", password: SECRET });
+    });
+
+    const unusable: Record<string, string> = {
+      "cut off": `{"password":"${SECRET}","note":"mi`,
+      "not JSON": SECRET,
+      empty: "",
+      "an array": "[]",
+      null: "null",
+    };
+    for (const [kind, content] of Object.entries(unusable)) {
+      await t.step(`a file that is ${kind} is reported and stays as it is`, async () => {
+        const { file, pluginManager, request } = await setup();
+        await fs.writeFile(file, content);
+
+        const list = await request("GET", "");
+        assertEquals(list.body[0].settings, { note: "default note" });
+        assertEquals(list.body[0].settingsUnreadable, true);
+
+        for (const [method, body] of [
+          ["GET", undefined],
+          ["PUT", { note: "new" }],
+          ["PUT", { note: 5 }],
+        ] as const) {
+          const res = await request(method, "/demo/settings", body);
+          assertEquals([res.status, res.body.type], [409, "plugin-settings:unreadable"], method);
+          assert(res.body.detail.includes("_plugins/demo/config.json"));
+          assert(!res.text.includes(SECRET));
+        }
+        await assertRejects(
+          () => pluginManager.savePluginSettings("demo", { note: "new" }),
+          PluginSettingsUnreadableError,
+        );
+        const valid = await request("POST", "/demo/settings/validate", { note: "new" });
+        assertEquals([valid.status, valid.body], [200, { errors: [], warnings: [] }]);
+        const invalid = await request("POST", "/demo/settings/validate", { note: 5 });
+        assertEquals([invalid.status, invalid.body.errors[0].path], [200, "note"]);
+
+        assertEquals(await fs.readFile(file, "utf8"), content);
+        assertEquals(await pluginManager.getPluginSettings("demo"), { note: "default note" });
+      });
+    }
+
+    await t.step("a path that cannot be read as a file is reported too", async () => {
+      const { file, request } = await setup();
+      await fs.mkdir(file);
+      assertEquals((await request("GET", "/demo/settings")).status, 409);
+      assertEquals((await request("PUT", "/demo/settings", { note: "new" })).status, 409);
+    });
+
+    await t.step("a damaged file is also reported when the schema is not supported", async () => {
+      const { file, request } = await setup(99);
+      await fs.writeFile(file, unusable["cut off"]!);
+      assertEquals((await request("GET", "")).body[0].settingsUnreadable, true);
+      for (const [method, body] of [
+        ["GET", undefined],
+        ["PUT", { note: "new" }],
+      ] as const) {
+        const res = await request(method, "/demo/settings", body);
+        assertEquals([res.status, res.body.type], [409, "plugin-settings:unreadable"], method);
+      }
+    });
+
+    // A save reads the file twice: for the validation, and directly before writing.
+    for (const failing of [1, 2]) {
+      await t.step(`a save keeps the file when its read ${failing} fails`, async () => {
+        const { file, pluginManager, request } = await setup();
+        const content = JSON.stringify({ note: "mine", password: SECRET });
+        await fs.writeFile(file, content);
+        const readFile = fs.readFile;
+        const settings = { note: "new", password: null };
+        const saveWithFailure = async <T>(save: () => Promise<T>): Promise<T> => {
+          let reads = 0;
+          const readStub = stub(fs, "readFile", ((...args: Parameters<typeof readFile>) =>
+            args[0] === file && ++reads === failing
+              ? Promise.reject(systemError("EIO"))
+              : readFile(...args)) as typeof readFile);
+          try {
+            return await save();
+          } finally {
+            readStub.restore();
+            assert(reads >= failing, "the save has not reached the failing read");
+          }
+        };
+
+        const res = await saveWithFailure(() => request("PUT", "/demo/settings", settings));
+        assertEquals([res.status, res.body.type], [409, "plugin-settings:unreadable"]);
+        await saveWithFailure(() =>
+          assertRejects(
+            () => pluginManager.savePluginSettings("demo", settings),
+            PluginSettingsUnreadableError,
+          ),
+        );
+        assertEquals(await fs.readFile(file, "utf8"), content);
+      });
+    }
+
+    await t.step("setting the file aside keeps its content and allows saving", async () => {
+      const { dir, file, request } = await setup();
+      await fs.writeFile(file, unusable["cut off"]!);
+
+      const res = await request("POST", "/demo/settings/set-aside");
+      assertEquals(res.status, 200);
+      assert(/^config\.json\.bak-[\w-]+$/.test(res.body.backup));
+      assertEquals(await fs.readdir(dir), [res.body.backup]);
+      assertEquals(await fs.readFile(join(dir, res.body.backup), "utf8"), unusable["cut off"]);
+
+      assertEquals((await request("GET", "/demo/settings")).body.note, "default note");
+      assertEquals((await request("PUT", "/demo/settings", { note: "new" })).status, 200);
+      assertEquals((await fs.readdir(dir)).length, 2);
+    });
+
+    await t.step("a usable or missing file is not set aside", async () => {
+      const { dir, file, request } = await setup();
+      assertEquals((await request("POST", "/demo/settings/set-aside")).body, { backup: null });
+      await fs.writeFile(file, '{"note":"mine"}');
+      assertEquals((await request("POST", "/demo/settings/set-aside")).body, { backup: null });
+      assertEquals(await fs.readdir(dir), ["config.json"]);
+    });
+
+    for (const [code, status, body] of [
+      ["EACCES", 500, undefined],
+      ["ENOENT", 200, { backup: null }], // another request has renamed the file in the meantime
+    ] as const) {
+      await t.step(`setting the file aside answers with ${status} on ${code}`, async () => {
+        const { dir, file, request } = await setup();
+        await fs.writeFile(file, unusable["cut off"]!);
+        const renameStub = stub(fs, "rename", () => Promise.reject(systemError(code)));
+        try {
+          const res = await request("POST", "/demo/settings/set-aside");
+          assertEquals(res.status, status);
+          if (body) assertEquals(res.body, body);
+          else assertEquals(res.body.status, status);
+          assertEquals(renameStub.calls.length, 1);
+        } finally {
+          renameStub.restore();
+        }
+        assertEquals(await fs.readdir(dir), ["config.json"]);
+        assertEquals(await fs.readFile(file, "utf8"), unusable["cut off"]);
+      });
+    }
+
+    await t.step("the route is hidden without a schema and in reader-only mode", async () => {
+      const { request } = await setup();
+      assertEquals((await request("POST", "/other/settings/set-aside")).status, 404);
+      const previous = process.env.HEARTREVERIE_READER_ONLY;
+      process.env.HEARTREVERIE_READER_ONLY = "1";
+      try {
+        assertEquals((await request("POST", "/demo/settings/set-aside")).status, 404);
+      } finally {
+        if (previous === undefined) delete process.env.HEARTREVERIE_READER_ONLY;
+        else process.env.HEARTREVERIE_READER_ONLY = previous;
+      }
+    });
+
+    await t.step("the log does not quote the file", () => {
+      const lines = [...warnStub.calls, ...logStub.calls].map((c) => c.args.join(" "));
+      assert(lines.some((line) => line.includes("Plugin config is no JSON object")));
+      assert(!lines.some((line) => line.includes(SECRET)));
+    });
+  } finally {
+    warnStub.restore();
+    logStub.restore();
+  }
+});
````

### Patch: code

````diff
diff --git a/reader-src/src/components/PluginSettingsPage.vue b/reader-src/src/components/PluginSettingsPage.vue
index 5bfaa95..2d15711 100644
--- a/reader-src/src/components/PluginSettingsPage.vue
+++ b/reader-src/src/components/PluginSettingsPage.vue
@@ -51,6 +51,10 @@ const warnings = ref<ValidationError[]>([]);
 const loading = ref(true);
 const saving = ref(false);
 const generalError = ref("");
+/** Type of the answer while the server can neither read nor overwrite the settings file. */
+const UNREADABLE = "plugin-settings:unreadable";
+const settingsUnreadable = ref(false);
+const settingAside = ref(false);
 
 // x-actions support (preserved from previous page)
 interface SchemaAction {
@@ -135,11 +139,16 @@ async function loadSchema(): Promise<void> {
 
 /** Replaces the form with the saved settings. Returns why that failed, or `null`. */
 async function loadSettings(): Promise<string | null> {
+  settingsUnreadable.value = false;
   try {
     const res = await apiFetch(`/api/plugins/${pluginName}/settings`, {
       throwOnError: false,
     });
-    if (!res.ok) return `HTTP ${res.status}`;
+    if (!res.ok) {
+      const problem = (await res.json().catch(() => null)) as { type?: string } | null;
+      settingsUnreadable.value = problem?.type === UNREADABLE;
+      return settingsUnreadable.value ? "設定檔無法讀取" : `HTTP ${res.status}`;
+    }
     const body = (await res.json()) as Record<string, unknown>;
     const lw = body["x-legacy-warnings"];
     legacyWarnings.value = Array.isArray(lw) ? (lw as ValidationError[]) : [];
@@ -202,6 +211,41 @@ async function loadAll(): Promise<void> {
   loading.value = false;
 }
 
+/** Keeps the unreadable file under another name and starts with the defaults. */
+async function setAsideSettings(): Promise<void> {
+  settingAside.value = true;
+  try {
+    const res = await apiFetch(`/api/plugins/${pluginName}/settings/set-aside`, {
+      method: "POST",
+      throwOnError: false,
+    });
+    if (!res.ok) {
+      notifyFailure("無法保留舊檔", `HTTP ${res.status}`);
+      return;
+    }
+    const { backup } = (await res.json()) as { backup: string | null };
+    if (backup !== null) {
+      notify({
+        title: "已改用預設值",
+        body: `${pluginDisplayName.value || pluginName}：原本的設定檔已改名為 ${backup}`,
+        level: "success",
+      });
+    }
+    await loadAll();
+    // The plugins may still use what was saved when the reader loaded them.
+    if (!generalError.value) {
+      emitEvent("plugin-settings:changed", {
+        name: pluginName,
+        settings: JSON.parse(JSON.stringify(settings.value)),
+      });
+    }
+  } catch {
+    notifyFailure("無法保留舊檔", "網路錯誤");
+  } finally {
+    settingAside.value = false;
+  }
+}
+
 function onRootUpdate(value: unknown): void {
   if (value && typeof value === "object" && !Array.isArray(value)) {
     settings.value = { ...(value as Record<string, unknown>) };
@@ -250,6 +294,7 @@ async function save(): Promise<void> {
       warnings?: ValidationError[];
       detail?: string;
       title?: string;
+      type?: string;
     };
     errors.value = Array.isArray(payload.errors) ? payload.errors : [];
     warnings.value = Array.isArray(payload.warnings) ? payload.warnings : [];
@@ -269,7 +314,9 @@ async function save(): Promise<void> {
         "儲存失敗",
         errors.value.length > 0
           ? "部分欄位不符合規則"
-          : payload.detail || payload.title || `HTTP ${res.status}`,
+          : payload.type === UNREADABLE
+            ? "設定檔無法讀取，伺服器為了保留其內容而沒有寫入。重新載入頁面後可以改用預設值"
+            : payload.detail || payload.title || `HTTP ${res.status}`,
       );
     }
   } catch {
@@ -393,6 +440,19 @@ onMounted(() => {
     <h2 class="page-title">{{ pluginDisplayName || pluginName }} 設定</h2>
 
     <p v-if="loading" class="status-message">載入中…</p>
+    <div v-else-if="generalError && settingsUnreadable && schema" class="status-message error-message" role="alert">
+      <p>
+        無法讀取這個外掛的設定檔（<code>_plugins/{{ pluginName }}/config.json</code>），外掛目前使用預設值。檔案內容沒有更動，可以修正檔案後重新載入頁面，或保留舊檔並改用預設值。
+      </p>
+      <button
+        type="button"
+        class="action-btn themed-btn"
+        :disabled="settingAside"
+        @click="setAsideSettings"
+      >
+        保留舊檔並改用預設值
+      </button>
+    </div>
     <p v-else-if="generalError" class="status-message error-message">{{ generalError }}</p>
 
     <template v-else-if="schema">
diff --git a/reader-src/src/composables/usePlugins.ts b/reader-src/src/composables/usePlugins.ts
index 8945a17..09efa28 100644
--- a/reader-src/src/composables/usePlugins.ts
+++ b/reader-src/src/composables/usePlugins.ts
@@ -149,6 +149,17 @@ function injectPluginStyles(pluginList: PluginDescriptor[]): void {
   }
 }
 
+/** The plugins run with their defaults in this case, which the user would not notice otherwise. */
+function reportUnreadableSettings(pluginList: PluginDescriptor[]): void {
+  const names = pluginList.filter((p) => p.settingsUnreadable).map((p) => p.displayName);
+  if (names.length === 0) return;
+  useNotification().notify({
+    title: "外掛設定無法讀取",
+    body: `${names.join("、")}：設定檔無法讀取，目前使用預設值。可以到外掛的設定頁處理。`,
+    level: "warning",
+  });
+}
+
 async function doInit(): Promise<void> {
   const pluginList = await apiFetchJson<PluginDescriptor[]>("/api/plugins", {
     errorMessage: "Failed to fetch /api/plugins",
@@ -170,6 +181,7 @@ async function doInit(): Promise<void> {
     }
   }
   subscribeSettingsChanged();
+  reportUnreadableSettings(pluginList);
 
   compileDisplayStripPatterns(pluginList);
   injectPluginStyles(pluginList);
diff --git a/reader-src/src/types/index.ts b/reader-src/src/types/index.ts
index 5417ff5..aeae8ee 100644
--- a/reader-src/src/types/index.ts
+++ b/reader-src/src/types/index.ts
@@ -51,6 +51,8 @@ export interface PluginDescriptor {
   actionButtons?: ActionButtonDescriptor[];
   hasSettings?: boolean;
   settings?: Record<string, unknown>;
+  /** `true` when the saved settings cannot be read; `settings` then holds the defaults. */
+  settingsUnreadable?: boolean;
   /**
    * Manifest hook declarations. Always present (defaulted to `[]` by the
    * backend) in the `/api/plugins` response. Used at boot time by
diff --git a/writer/lib/plugin-manager.ts b/writer/lib/plugin-manager.ts
index 65d5397..f368438 100644
--- a/writer/lib/plugin-manager.ts
+++ b/writer/lib/plugin-manager.ts
@@ -15,7 +15,6 @@
 
 import fs from "node:fs/promises";
 import { isAbsolute, join } from "node:path";
-import type { ValidationError } from "./schema-validator.ts";
 import type {
   ActionButtonDescriptor,
   DynamicVariableContext,
@@ -24,7 +23,11 @@ import type {
 } from "../types.ts";
 import { HookDispatcher } from "./hooks.ts";
 import { createLogger } from "./logger.ts";
-import { PluginSettingsService } from "./plugin-settings.ts";
+import {
+  PluginSettingsService,
+  type PreparedSettings,
+  type SettingsForResponse,
+} from "./plugin-settings.ts";
 import { validateDependsOnDAG } from "./plugin-depends-on-dag.ts";
 import {
   getCombinedStripTagPatterns as stripTagsGetCombinedPatterns,
@@ -371,11 +374,7 @@ export class PluginManager {
     return this.#settings.getSettings(name);
   }
 
-  getPluginSettingsForResponse(name: string): Promise<{
-    settings: Record<string, unknown>;
-    legacyWarnings: ValidationError[];
-    schemaVersionMismatch: boolean;
-  }> {
+  getPluginSettingsForResponse(name: string): Promise<SettingsForResponse> {
     return this.#settings.getSettingsForResponse(name);
   }
 
@@ -386,15 +385,7 @@ export class PluginManager {
   validateAndPreparePluginSettings(
     name: string,
     body: Record<string, unknown>,
-  ): Promise<{
-    errors: ValidationError[];
-    warnings: ValidationError[];
-    finalSettings: Record<string, unknown>;
-    changedPaths: string[];
-    durationMs: number;
-    malformedChangedPaths: boolean;
-    schemaVersionMismatch: boolean;
-  }> {
+  ): Promise<PreparedSettings> {
     return this.#settings.validateAndPrepare(name, body);
   }
 
@@ -402,6 +393,10 @@ export class PluginManager {
     return this.#settings.commit(name, finalSettings);
   }
 
+  setAsideUnreadablePluginSettings(name: string): Promise<string | null> {
+    return this.#settings.setAsideUnreadable(name);
+  }
+
   getEffectivePathRoots(name: string): { display: string[]; absolute: string[] } | null {
     return this.#settings.getEffectivePathRoots(name);
   }
diff --git a/writer/lib/plugin-settings.ts b/writer/lib/plugin-settings.ts
index d3d42b6..5086258 100644
--- a/writer/lib/plugin-settings.ts
+++ b/writer/lib/plugin-settings.ts
@@ -68,6 +68,28 @@ export interface SettingsForResponse {
   settings: Record<string, unknown>;
   legacyWarnings: ValidationError[];
   schemaVersionMismatch: boolean;
+  /** `true` when `config.json` exists but cannot be used; `settings` then holds the defaults. */
+  unreadable: boolean;
+}
+
+/** The outcome of {@link PluginSettingsService.validateAndPrepare}. */
+export interface PreparedSettings extends ValidateAndPrepareResult {
+  /**
+   * `true` when `config.json` exists but cannot be used. The saved values then count as missing,
+   * so `finalSettings` must not be written.
+   */
+  unreadable: boolean;
+}
+
+/** `config.json` as read from disk. A missing file is a usable, empty configuration. */
+type DiskConfig = { ok: true; config: Record<string, unknown> } | { ok: false };
+
+/** Thrown instead of writing over a `config.json` whose content could not be read. */
+export class PluginSettingsUnreadableError extends Error {
+  override readonly name = "PluginSettingsUnreadableError";
+  constructor(readonly configPath: string) {
+    super(`The settings file ${configPath} exists but cannot be read as a JSON object`);
+  }
 }
 
 export class PluginSettingsService {
@@ -109,26 +131,34 @@ export class PluginSettingsService {
    * shaping (mask + legacy warnings) use {@link getSettingsForResponse}.
    */
   async getSettings(name: string): Promise<Record<string, unknown>> {
+    return (await this.#loadSettings(name)).settings;
+  }
+
+  /** {@link getSettings}, together with whether `config.json` had to be ignored. */
+  async #loadSettings(
+    name: string,
+  ): Promise<{ settings: Record<string, unknown>; unreadable: boolean }> {
     const entry = this.#plugins.get(name);
     if (!entry) throw new Error(`Unknown plugin: ${name}`);
 
     const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
     const audit = entry.settingsAudit;
 
+    const defaults = extractSchemaDefaults(schema);
+    const disk = await this.#readDiskConfig(name);
+
     if (audit?.versionMismatch) {
-      return extractSchemaDefaults(schema);
+      return { settings: defaults, unreadable: !disk.ok };
     }
 
-    const defaults = extractSchemaDefaults(schema);
-
-    const saved = await this.#readDiskConfig(name);
+    const saved = disk.ok ? disk.config : {};
     // Strip x-legacy from the in-memory view immediately — it must never
     // leak past this method.
-    delete (saved as Record<string, unknown>)["x-legacy"];
+    delete saved["x-legacy"];
 
     const renamed = applyPreviousNamesMigration(saved, audit);
 
-    return { ...defaults, ...renamed };
+    return { settings: { ...defaults, ...renamed }, unreadable: !disk.ok };
   }
 
   /**
@@ -144,16 +174,17 @@ export class PluginSettingsService {
     const audit = entry.settingsAudit;
     const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
 
+    const { settings: merged, unreadable } = await this.#loadSettings(name);
+
     if (audit?.versionMismatch) {
       return {
-        settings: extractSchemaDefaults(schema),
+        settings: merged,
         legacyWarnings: [],
         schemaVersionMismatch: true,
+        unreadable,
       };
     }
 
-    const merged = await this.getSettings(name);
-
     // Validate the post-rename payload to produce legacy warnings.
     let legacyWarnings: ValidationError[] = [];
     if (schema) {
@@ -176,7 +207,7 @@ export class PluginSettingsService {
       }
     }
 
-    return { settings: merged, legacyWarnings, schemaVersionMismatch: false };
+    return { settings: merged, legacyWarnings, schemaVersionMismatch: false, unreadable };
   }
 
   /**
@@ -186,9 +217,12 @@ export class PluginSettingsService {
    * The legacy substring contract (`"Settings validation failed: ..."`) is
    * preserved on `throw` so existing call sites that catch by substring keep
    * working until they migrate to the new structured envelope.
+   *
+   * @throws {PluginSettingsUnreadableError} When a file exists whose content cannot be read.
    */
   async saveSettings(name: string, settings: Record<string, unknown>): Promise<void> {
     const result = await this.validateAndPrepare(name, settings);
+    if (result.unreadable) throw new PluginSettingsUnreadableError(this.#configPath(name));
     if (result.errors.length > 0) {
       throw new Error(
         "Settings validation failed: " +
@@ -200,45 +234,69 @@ export class PluginSettingsService {
 
   /**
    * Two-phase validation + writeOnly short-circuit. Does not write to disk.
-   * See {@link ValidateAndPrepareResult} for the envelope shape and
+   * An unreadable file counts as empty; a caller that writes the result has
+   * to check `unreadable`, because `null` could not be replaced by the saved
+   * value. See {@link ValidateAndPrepareResult} for the envelope shape and
    * {@link "./plugin-settings-validate.ts"} for the algorithm.
    */
-  async validateAndPrepare(
-    name: string,
-    body: Record<string, unknown>,
-  ): Promise<ValidateAndPrepareResult> {
+  async validateAndPrepare(name: string, body: Record<string, unknown>): Promise<PreparedSettings> {
     const start = performance.now();
     const entry = this.#plugins.get(name);
     if (!entry) throw new Error(`Unknown plugin: ${name}`);
     const audit = entry.settingsAudit;
     const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
-    const onDisk = await this.#readDiskConfig(name);
-    return runValidateAndPrepare(body, {
+    const disk = await this.#readDiskConfig(name);
+    const result = await runValidateAndPrepare(body, {
       name,
       schema,
       audit,
-      onDisk,
+      onDisk: disk.ok ? disk.config : {},
       projectRoot: this.#projectRoot(),
       pathRoots: this.#getEffectivePathRootsForPlugin(name),
       start,
     });
+    return { ...result, unreadable: !disk.ok };
   }
 
   /**
    * Persist a validated settings object to disk. Caller is responsible for
-   * having invoked {@link validateAndPrepare} first.
+   * having invoked {@link validateAndPrepare} first, and for not passing on
+   * the settings of an `unreadable` result.
+   *
+   * @throws {PluginSettingsUnreadableError} When a file exists whose content cannot be read.
    */
   async commit(name: string, finalSettings: Record<string, unknown>): Promise<void> {
     const entry = this.#plugins.get(name);
     if (!entry) throw new Error(`Unknown plugin: ${name}`);
 
-    const configDir = join(this.#playgroundDir, "_plugins", name);
-    await fs.mkdir(configDir, { recursive: true, mode: 0o775 });
-    const configPath = join(configDir, "config.json");
+    const configPath = this.#configPath(name);
+    if (!(await this.#readDiskConfig(name)).ok) throw new PluginSettingsUnreadableError(configPath);
+    await fs.mkdir(dirname(configPath), { recursive: true, mode: 0o775 });
     await fs.writeFile(configPath, JSON.stringify(finalSettings, null, 2) + "\n");
     log.debug("Plugin settings saved", { plugin: name });
   }
 
+  /**
+   * Rename a `config.json` that cannot be read, so that the plugin starts with its defaults and
+   * the old content stays available next to the new file.
+   *
+   * @returns The new file name, or `null` when there was nothing to set aside.
+   */
+  async setAsideUnreadable(name: string): Promise<string | null> {
+    if (!this.#plugins.has(name)) throw new Error(`Unknown plugin: ${name}`);
+    if ((await this.#readDiskConfig(name)).ok) return null;
+    const configPath = this.#configPath(name);
+    const backup = `config.json.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
+    try {
+      await fs.rename(configPath, join(dirname(configPath), backup));
+    } catch (err: unknown) {
+      if (isNotFound(err)) return null; // Another request has just renamed it.
+      throw err;
+    }
+    log.info("Unreadable plugin settings set aside", { plugin: name, backup });
+    return backup;
+  }
+
   /**
    * Returns the effective display + absolute path-root lists for a plugin
    * (used for `format: "path"` validation and the `schema-meta` endpoint).
@@ -279,22 +337,29 @@ export class PluginSettingsService {
     return { display, absolute };
   }
 
-  async #readDiskConfig(name: string): Promise<Record<string, unknown>> {
-    const configPath = join(this.#playgroundDir, "_plugins", name, "config.json");
+  #configPath(name: string): string {
+    return join(this.#playgroundDir, "_plugins", name, "config.json");
+  }
+
+  async #readDiskConfig(name: string): Promise<DiskConfig> {
+    const configPath = this.#configPath(name);
+    let raw: string;
+    try {
+      raw = await fs.readFile(configPath, "utf8");
+    } catch (err: unknown) {
+      if (isNotFound(err)) return { ok: true, config: {} };
+      log.warn("Failed to read plugin config", { plugin: name, error: errorMessage(err) });
+      return { ok: false };
+    }
     try {
-      const raw = await fs.readFile(configPath, "utf8");
       const parsed: unknown = JSON.parse(raw);
       if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
-        return parsed as Record<string, unknown>;
-      }
-    } catch (err: unknown) {
-      if (!isNotFound(err)) {
-        log.warn("Failed to read plugin config", {
-          plugin: name,
-          error: errorMessage(err),
-        });
+        return { ok: true, config: parsed as Record<string, unknown> };
       }
+    } catch {
+      // The message of the parser can quote the file, which may hold a password.
     }
-    return {};
+    log.warn("Plugin config is no JSON object", { plugin: name, path: configPath });
+    return { ok: false };
   }
 }
diff --git a/writer/routes/plugin-settings.ts b/writer/routes/plugin-settings.ts
index 6f6e5ac..0947236 100644
--- a/writer/routes/plugin-settings.ts
+++ b/writer/routes/plugin-settings.ts
@@ -14,11 +14,12 @@
 // along with this program.  If not, see <https://www.gnu.org/licenses/>.
 
 import process from "node:process";
-import { problemJson } from "../lib/errors.ts";
+import { errorMessage, problemJson } from "../lib/errors.ts";
 import type { Context, Hono } from "@hono/hono";
 import type { AppDeps } from "../types.ts";
 import { createLogger } from "../lib/logger.ts";
 import { getHardcodedPathRoots } from "../lib/path-allowlist.ts";
+import { PluginSettingsUnreadableError } from "../lib/plugin-settings.ts";
 
 const log = createLogger("plugin");
 
@@ -40,6 +41,19 @@ function readerOnlyGuard(c: Context): Response | null {
   return null;
 }
 
+/** Answer for a `config.json` that exists but cannot be used. It never quotes the file. */
+function unreadableResponse(c: Context, name: string): Response {
+  return c.json(
+    problemJson(
+      "Conflict",
+      409,
+      `The settings file _plugins/${name}/config.json cannot be read as a JSON object`,
+      { type: "plugin-settings:unreadable" },
+    ),
+    409,
+  );
+}
+
 export function registerPluginSettingsRoutes(
   app: Hono,
   deps: Pick<AppDeps, "pluginManager">,
@@ -54,7 +68,9 @@ export function registerPluginSettingsRoutes(
     if (!pluginManager.hasSettingsSchema(name)) {
       return c.json(problemJson("Not Found", 404, "Plugin has no settings"), 404);
     }
-    const { settings, legacyWarnings } = await pluginManager.getPluginSettingsForResponse(name);
+    const { settings, legacyWarnings, unreadable } =
+      await pluginManager.getPluginSettingsForResponse(name);
+    if (unreadable) return unreadableResponse(c, name);
     const body: Record<string, unknown> = { ...settings };
     if (legacyWarnings.length > 0) {
       body["x-legacy-warnings"] = legacyWarnings;
@@ -124,6 +140,9 @@ export function registerPluginSettingsRoutes(
       body as Record<string, unknown>,
     );
 
+    // Before the errors, which can blame a field whose saved value could not be read.
+    if (result.unreadable) return unreadableResponse(c, name);
+
     if (result.schemaVersionMismatch) {
       return c.json({ errors: result.errors, warnings: [] }, 409);
     }
@@ -138,7 +157,12 @@ export function registerPluginSettingsRoutes(
       );
     }
 
-    await pluginManager.commitPluginSettings(name, result.finalSettings);
+    try {
+      await pluginManager.commitPluginSettings(name, result.finalSettings);
+    } catch (err: unknown) {
+      if (err instanceof PluginSettingsUnreadableError) return unreadableResponse(c, name);
+      throw err;
+    }
     log.info("Plugin settings updated", {
       plugin: name,
       changedPaths: result.changedPaths,
@@ -148,6 +172,25 @@ export function registerPluginSettingsRoutes(
     return c.json({ errors: [], warnings: result.warnings });
   });
 
+  app.post("/api/plugins/:name/settings/set-aside", async (c) => {
+    const guard = readerOnlyGuard(c);
+    if (guard) return guard;
+
+    const name = c.req.param("name");
+    if (!pluginManager.hasSettingsSchema(name)) {
+      return c.json(problemJson("Not Found", 404, "Plugin has no settings"), 404);
+    }
+    try {
+      return c.json({ backup: await pluginManager.setAsideUnreadablePluginSettings(name) });
+    } catch (err: unknown) {
+      log.error("Failed to set aside plugin settings", { plugin: name, error: errorMessage(err) });
+      return c.json(
+        problemJson("Internal Server Error", 500, "Failed to rename the settings file"),
+        500,
+      );
+    }
+  });
+
   app.post("/api/plugins/:name/settings/validate", async (c) => {
     const guard = readerOnlyGuard(c);
     if (guard) return guard;
diff --git a/writer/routes/plugins.ts b/writer/routes/plugins.ts
index eb43745..aba0601 100644
--- a/writer/routes/plugins.ts
+++ b/writer/routes/plugins.ts
@@ -32,10 +32,10 @@ export function registerPluginRoutes(
   app.get("/api/plugins", async (c) => {
     const plugins = await Promise.all(
       pluginManager.getPlugins().map(async (p) => {
-        let settings: Record<string, unknown> = {};
-        if (p.settingsSchema) {
-          settings = await pluginManager.getPluginSettings(p.name);
-        }
+        // The view for responses masks the `writeOnly` fields.
+        const { settings, unreadable } = p.settingsSchema
+          ? await pluginManager.getPluginSettingsForResponse(p.name)
+          : { settings: {}, unreadable: false };
         return {
           name: p.name,
           displayName: p.displayName,
@@ -45,6 +45,7 @@ export function registerPluginRoutes(
           tags: p.tags || [],
           hasSettings: !!p.settingsSchema,
           settings,
+          settingsUnreadable: unreadable,
           hasFrontendModule: !!p.frontendModule,
           displayStripTags: p.displayStripTags || [],
           frontendStyles: pluginManager
````

### Patch: docs

````diff
diff --git a/.agents/skills/heartreverie-create-plugin/references/hook-api.md b/.agents/skills/heartreverie-create-plugin/references/hook-api.md
index c393d87..c2c86bc 100644
--- a/.agents/skills/heartreverie-create-plugin/references/hook-api.md
+++ b/.agents/skills/heartreverie-create-plugin/references/hook-api.md
@@ -226,7 +226,7 @@ A backend module may also export `registerRoutes(context)` to mount custom HTTP
 | `basePath` | `string` | The mount prefix, e.g. `/api/plugins/sd-webui-image-gen`. |
 | `logger` | `Logger` | Pre-scoped logger for this plugin. |
 | `getSettings` | `() => Promise<Record<string, unknown>>` | Reads the merged saved settings (defaults from `settingsSchema` ∪ values from `playground/_plugins/<name>/config.json`). Returns `{}` if the plugin declares no `settingsSchema`. |
-| `saveSettings` | `(settings) => Promise<void>` | Validates against the schema (if any) then writes the file. Throws on validation failure. |
+| `saveSettings` | `(settings) => Promise<void>` | Validates against the schema (if any) then writes the file. Throws on validation failure, and while `config.json` cannot be read as a JSON object. |
 | `config` | `AppConfig` | The shared app config (passphrase mode, paths, etc.). |
 
 **TypeScript example:**
diff --git a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
index ffafab2..4d0d2fa 100644
--- a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
+++ b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
@@ -212,11 +212,12 @@ A plugin declares user-configurable settings by adding a `settingsSchema` object
 
 When `settingsSchema` is present:
 
-- `GET /api/plugins` reports `hasSettings: true` for the plugin.
+- `GET /api/plugins` reports `hasSettings: true` for the plugin, and its `settings` with `writeOnly` fields masked to `null`.
 - The reader shows a settings tab at `/settings/plugins/<name>` with an auto-generated form (writer mode only; reader-only deployments respond 404).
 - `GET /api/plugins/<name>/settings-schema` returns the full schema (including every `x-*` keyword, passed through unchanged).
 - `GET /api/plugins/<name>/settings` returns `{ ...defaults from schema, ...saved values }`, with `writeOnly` fields masked to `null` and any `x-previous-names` migration applied in-memory. If the on-disk file violates the current schema, a non-blocking `x-legacy-warnings: ValidationError[]` field is included.
 - `PUT /api/plugins/<name>/settings` validates with two-phase validation (see below) and writes to `playground/_plugins/<name>/config.json`.
+- While `config.json` exists but cannot be read as a JSON object, both answer 409 with `type: "plugin-settings:unreadable"`, `getSettings()` returns the defaults and `saveSettings()` throws. `POST /api/plugins/<name>/settings/set-aside` renames the file and returns `{ backup: string | null }`.
 - `POST /api/plugins/<name>/settings/validate` runs validation only, never writes — always 200.
 - `GET /api/plugins/<name>/settings/schema-meta` returns `{ schemaVersion, pathRoots, formats }`.
 
diff --git a/docs/author/plugin-settings.md b/docs/author/plugin-settings.md
index 2fbe44d..bd90e57 100644
--- a/docs/author/plugin-settings.md
+++ b/docs/author/plugin-settings.md
@@ -53,6 +53,11 @@ playground/_plugins/<pluginName>/config.json
 
 備份 `playground/` 時，這些設定會一併保留；切換 `PLAYGROUND_DIR` 時，對應外掛的設定會跟著切換。
 
+若 `config.json` 損壞而無法讀取，外掛會使用預設值，閱讀器則顯示「外掛設定無法讀取」的通知，檔案內容不會更動。這時有兩種處理方式：
+
+- 自行修正檔案，再重新載入頁面。
+- 在該外掛的設定頁按下「保留舊檔並改用預設值」。舊檔會改名為 `config.json.bak-<時間>` 並留在同一個目錄，需要時可以從中取回原本的設定值。
+
 ## 表單欄位的呈現方式
 
 設定頁的欄位類型（文字、數字、下拉、多選、顏色、路徑選擇等）由外掛在 manifest 中宣告。常見的欄位行為：
diff --git a/docs/plugin-dev/settings.md b/docs/plugin-dev/settings.md
index a82ad65..21337c1 100644
--- a/docs/plugin-dev/settings.md
+++ b/docs/plugin-dev/settings.md
@@ -134,23 +134,34 @@
 
 路由回應 `{ "ok": true }` 或 `{ "ok": false, "error": "原因" }`，閱讀器依 `ok` 顯示「✓ 連線成功」或「✗ 原因」，不看 HTTP 狀態碼。回應不是 JSON，或請求沒有送達時，顯示「✗ 網路錯誤，無法執行操作」。
 
-`writeOnly: true` 的欄位：`GET` 回應遮蔽為 `null`；`PUT` 收到 `null` 表示「保留現值」（短路在型別檢查之前），`""` 表示「清空」，其他值正常驗證後寫入。
+`writeOnly: true` 的欄位：`GET /api/plugins/:name/settings` 與 `GET /api/plugins` 的回應都遮蔽為 `null`；`PUT` 收到 `null` 表示「保留現值」（短路在型別檢查之前），`""` 表示「清空」，其他值正常驗證後寫入。外掛前端的 `getSettings()` 讀取 `GET /api/plugins` 的回應，所以不要用它取得這類欄位的值。
 
 ## Settings 端點
 
 | 端點 | 說明 |
 |------|------|
 | `GET /api/plugins/:name/settings-schema` | 回傳完整 JSON Schema（含所有 `x-*` 關鍵字）。未宣告時 404 |
-| `GET /api/plugins/:name/settings` | 預設值 + `config.json` 合併。`writeOnly` 欄位遮蔽為 `null`；`x-previous-names` 在記憶體內遷移；若 disk 有違反目前 schema 的舊值，會附帶 `x-legacy-warnings: ValidationError[]` 不阻擋 GET |
-| `PUT /api/plugins/:name/settings` | 結構化驗證；接收選填的頂層 `_changedPaths: string[]` 欄位做兩階段驗證 |
+| `GET /api/plugins/:name/settings` | 預設值 + `config.json` 合併。`writeOnly` 欄位遮蔽為 `null`；`x-previous-names` 在記憶體內遷移；若 disk 有違反目前 schema 的舊值，會附帶 `x-legacy-warnings: ValidationError[]` 不阻擋 GET。`config.json` 無法讀取時回 409 |
+| `PUT /api/plugins/:name/settings` | 結構化驗證；接收選填的頂層 `_changedPaths: string[]` 欄位做兩階段驗證。`config.json` 無法讀取時回 409，不寫入檔案 |
 | `POST /api/plugins/:name/settings/validate` | 純驗證，永不落盤；永遠回 200 + envelope |
+| `POST /api/plugins/:name/settings/set-aside` | 將無法讀取的 `config.json` 改名，之後改用預設值。回傳 `{ backup: string \| null }`，檔案可以讀取或不存在時為 `null` |
 | `GET /api/plugins/:name/settings/schema-meta` | 回傳 `{ schemaVersion, pathRoots, formats }` |
 
 所有端點皆受 passphrase middleware 保護；reader-only 部署（`HEARTREVERIE_READER_ONLY=1`）時全部回 404。
 
+### 無法讀取的 `config.json`
+
+檔案不存在時使用預設值。檔案存在，但內容不是 JSON 物件或無法讀取時，伺服器不會覆蓋它：
+
+- `GET` 與 `PUT` 回 409，`type` 為 `plugin-settings:unreadable`，`detail` 寫明檔案位置，但不包含檔案內容。
+- `getSettings()` 回傳預設值並記錄警告，外掛仍可執行；`saveSettings()` 會擲回錯誤。
+- `GET /api/plugins` 將該外掛的 `settingsUnreadable` 設為 `true`，閱讀器據此顯示通知。
+
+使用者可以修正檔案，或在設定頁按下「保留舊檔並改用預設值」。後者呼叫 `set-aside`，把檔案改名為同一目錄下的 `config.json.bak-<時間>`。
+
 ### 結構化錯誤封套
 
-`PUT` 的成功與失敗回應都含 `{ errors: ValidationError[], warnings: ValidationError[] }`。`ValidationError` shape：
+除了 `config.json` 無法讀取時的 409，`PUT` 的成功與失敗回應都含 `{ errors: ValidationError[], warnings: ValidationError[] }`。`ValidationError` shape：
 
 ```
 { "path": "items[0].name", "keyword": "pattern", "messageKey": "pattern", "params": { "pattern": "^[a-z]+$" } }
diff --git a/docs/reference/api.md b/docs/reference/api.md
index 1811fdd..53f4bdd 100644
--- a/docs/reference/api.md
+++ b/docs/reference/api.md
@@ -94,6 +94,7 @@ PUT 請求主體格式與單一篇章回應格式相同。建立新篇章回傳
 | GET | `/api/plugins/:name/settings-schema` | 取得 JSON Schema |
 | GET | `/api/plugins/:name/settings` | 取得已合併預設值的設定 |
 | PUT | `/api/plugins/:name/settings` | 驗證並儲存新設定 |
+| POST | `/api/plugins/:name/settings/set-aside` | 將無法讀取的設定檔改名，改用預設值 |
 | POST | `/api/plugins/:pluginName/run-prompt` | 由動作按鈕觸發 LLM 回合 |
 | ANY | `/api/plugins/:name/*` | 外掛自訂路由命名空間 |
 
````
