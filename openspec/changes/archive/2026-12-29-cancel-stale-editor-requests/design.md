# Design

## Context

Both pages delay their requests with `setTimeout`. `PluginSettingsPage.vue` clears its timer in `onBeforeUnmount`, but the router reuses the component when only the plugin name changes, so nothing is unmounted. `loadAll()` runs again through `watch(pluginName)`, and the answers of the first run still write into the same refs. `TemplateEditorPage.vue` clears nothing.

Measured in a browser on the base commit: an edit followed by a click on another plugin sends `POST /api/plugins/polish/settings/validate`; with settings that arrive one second late, the page of `polish` shows the form of `context-compaction`; an edit in the template editor followed by a click on another page sends `POST /api/templates/preview` after the page is gone.

## Goals / Non-Goals

**Goals:** no timer, validation or loaded setting of a plugin reaches the page of another one, and a closed template editor sends no preview.

**Non-Goals:**

- `runLint()` and `runPreview()` whose request is already sent when the template editor closes. Their results go to a component that no longer renders.
- Source and lint requests that follow a list, source or save request which the template editor sent before it closed. They change nothing on the server.
- The debounce in `VentoCodeEditor.vue`.
- A warning about unsaved edits when the user opens another plugin.

## Decisions

**One page instance per plugin.** The route passes the plugin name as `key`, so Vue unmounts the page of the first plugin and creates a new one. That covers loading, saving, validation and every request that somebody adds later. A check of the plugin name after each `await` was rejected, because every request would need it. The page reads the name once, and `watch(pluginName)` and the reset of the display name go.

**A counter for overtaken validations.** Two validations of the same plugin can still answer in the wrong order.

**A save reports what was sent.** The form stays editable while the save runs. `save()` read the form again after the answer, so an edit made in between reached `plugin-settings:changed` and counted as saved. It now keeps a copy of the sent settings and uses that copy for the event and for the comparison with later edits.

**No preview starts after the template editor closed.** `runLintAndPreview()` waits for the lint answer before it starts the preview. Clearing the timer does not stop that preview, which would carry the last edit, so `runPreview()` also returns when the page is closed.

**The test for the display name moves.** "does not leak the previous plugin's displayName on route change A→B" simulates the reused page with a mocked route. The new file uses the real router and covers the same case in its first test.

### Patch

Based on commit `3bc610f`. Apply it in two steps with these commands, where `$D` is this file:

```bash
sed -n '/^```diff$/,/^```$/p' "$D" | sed '/^```/d' > "$T/pages.patch"
git apply --include='reader-src/src/components/__tests__/*' "$T/pages.patch"
git apply --exclude='reader-src/src/components/__tests__/*' "$T/pages.patch"
```

```diff
diff --git a/reader-src/src/components/PluginSettingsPage.vue b/reader-src/src/components/PluginSettingsPage.vue
index 1b83744..09d275d 100644
--- a/reader-src/src/components/PluginSettingsPage.vue
+++ b/reader-src/src/components/PluginSettingsPage.vue
@@ -31,11 +31,12 @@ import type { ValidationError } from "@/lib/validation-i18n";
 import { formatValidationError } from "@/lib/validation-i18n";
 import { diffPaths, isPathHidden } from "./schema-field-helpers";
 
-const route = useRoute();
 const router = useRouter();
 const { notify } = useNotification();
 
-const pluginName = computed(() => route.params.pluginName as string);
+// The router gives every plugin its own instance of this page, so the name is
+// fixed for as long as the instance lives.
+const pluginName = useRoute().params.pluginName as string;
 const pluginDisplayName = ref<string>("");
 
 const registry = markRaw(createDefaultWidgetRegistry());
@@ -118,7 +119,7 @@ async function loadSchema(): Promise<void> {
   schema.value = null;
   generalError.value = "";
   try {
-    const res = await apiFetch(`/api/plugins/${pluginName.value}/settings-schema`, {
+    const res = await apiFetch(`/api/plugins/${pluginName}/settings-schema`, {
       throwOnError: false,
     });
     if (!res.ok) {
@@ -133,7 +134,7 @@ async function loadSchema(): Promise<void> {
 
 async function loadSettings(): Promise<void> {
   try {
-    const res = await apiFetch(`/api/plugins/${pluginName.value}/settings`, {
+    const res = await apiFetch(`/api/plugins/${pluginName}/settings`, {
       throwOnError: false,
     });
     if (!res.ok) return;
@@ -151,7 +152,7 @@ async function loadSettings(): Promise<void> {
 
 async function loadSchemaMeta(): Promise<void> {
   try {
-    const res = await apiFetch(`/api/plugins/${pluginName.value}/settings/schema-meta`, {
+    const res = await apiFetch(`/api/plugins/${pluginName}/settings/schema-meta`, {
       throwOnError: false,
     });
     if (!res.ok) return;
@@ -166,14 +167,14 @@ async function loadDisplayName(): Promise<void> {
     const res = await apiFetch(`/api/plugins`, { throwOnError: false });
     if (!res.ok) return;
     const list = (await res.json()) as Array<Record<string, unknown>>;
-    const match = list.find((p) => p.name === pluginName.value);
+    const match = list.find((p) => p.name === pluginName);
     if (match && typeof match.displayName === "string" && match.displayName.length > 0) {
       pluginDisplayName.value = match.displayName;
     }
   } catch (err) {
     console.warn(
       "[PluginSettingsPage] failed to resolve displayName for",
-      pluginName.value,
+      pluginName,
       err,
     );
   }
@@ -183,10 +184,6 @@ async function loadAll(): Promise<void> {
   loading.value = true;
   errors.value = [];
   warnings.value = [];
-  // Reset displayName BEFORE the fetch so a route change from plugin A → B
-  // never leaves A's label visible. If /api/plugins fails or omits B, the
-  // heading falls back to the slug via `pluginDisplayName || pluginName`.
-  pluginDisplayName.value = "";
   await Promise.all([loadSchema(), loadSettings(), loadSchemaMeta(), loadDisplayName()]);
   loading.value = false;
 }
@@ -214,11 +211,13 @@ async function save(): Promise<void> {
   saving.value = true;
   generalError.value = "";
   try {
+    // The form stays editable while the request runs, so keep what was sent.
+    const sent = JSON.parse(JSON.stringify(settings.value)) as Record<string, unknown>;
     const body = {
-      ...settings.value,
+      ...sent,
       _changedPaths: computeChangedPaths(),
     };
-    const res = await apiFetch(`/api/plugins/${pluginName.value}/settings`, {
+    const res = await apiFetch(`/api/plugins/${pluginName}/settings`, {
       method: "PUT",
       headers: { "Content-Type": "application/json" },
       body: JSON.stringify(body),
@@ -235,13 +234,13 @@ async function save(): Promise<void> {
     if (res.ok) {
       notify({
         title: "設定已儲存",
-        body: `${pluginDisplayName.value || pluginName.value} 設定更新成功`,
+        body: `${pluginDisplayName.value || pluginName} 設定更新成功`,
         level: "success",
       });
-      originalSettings.value = JSON.parse(JSON.stringify(settings.value));
+      originalSettings.value = sent;
       emitEvent("plugin-settings:changed", {
-        name: pluginName.value,
-        settings: { ...settings.value },
+        name: pluginName,
+        settings: { ...sent },
       });
     } else {
       // Only fall back to a generic message when no structured errors arrived.
@@ -287,14 +286,16 @@ onBeforeUnmount(() => {
   if (validateTimer !== null) clearTimeout(validateTimer);
 });
 
+let validateRun = 0;
 async function runValidate(): Promise<void> {
   if (!schema.value) return;
+  const run = ++validateRun;
   try {
     const body = {
       ...settings.value,
       _changedPaths: computeChangedPaths(),
     };
-    const res = await apiFetch(`/api/plugins/${pluginName.value}/settings/validate`, {
+    const res = await apiFetch(`/api/plugins/${pluginName}/settings/validate`, {
       method: "POST",
       headers: { "Content-Type": "application/json" },
       body: JSON.stringify(body),
@@ -305,6 +306,7 @@ async function runValidate(): Promise<void> {
       errors?: ValidationError[];
       warnings?: ValidationError[];
     };
+    if (run !== validateRun) return; // a newer validation has started
     errors.value = Array.isArray(payload.errors) ? payload.errors : [];
     warnings.value = Array.isArray(payload.warnings) ? payload.warnings : [];
   } catch {
@@ -343,10 +345,6 @@ async function executeAction(action: SchemaAction): Promise<void> {
 onMounted(() => {
   void loadAll();
 });
-
-watch(pluginName, () => {
-  void loadAll();
-});
 </script>
 
 <template>
diff --git a/reader-src/src/components/TemplateEditorPage.vue b/reader-src/src/components/TemplateEditorPage.vue
index c9dd026..6976ded 100644
--- a/reader-src/src/components/TemplateEditorPage.vue
+++ b/reader-src/src/components/TemplateEditorPage.vue
@@ -16,7 +16,7 @@
 -->
 <script setup lang="ts">
 import { errorMessage } from "@/lib/errors";
-import { computed, nextTick, onMounted, ref, watch } from "vue";
+import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
 import { createPatch } from "diff";
 import TemplateFileTree from "./TemplateFileTree.vue";
 import TemplateEditor from "./VentoCodeEditor.vue";
@@ -175,6 +175,12 @@ function schedulePreview(): void {
   }, 500);
 }
 
+let closed = false;
+onBeforeUnmount(() => {
+  closed = true;
+  if (previewTimer) clearTimeout(previewTimer);
+});
+
 async function runLintAndPreview(): Promise<void> {
   await runLint();
   await runPreview();
@@ -218,7 +224,8 @@ function parseInlineFixture(): Record<string, unknown> | null {
 }
 
 async function runPreview(): Promise<void> {
-  if (!selectedPath.value) return;
+  // A lint answer that arrives after the page is closed ends up here, too.
+  if (closed || !selectedPath.value) return;
   if (errorCount.value > 0) {
     preview.value = null;
     previewError.value = "Lint 有錯誤，預覽已暫停";
diff --git a/reader-src/src/components/__tests__/PluginSettingsPage.route.test.ts b/reader-src/src/components/__tests__/PluginSettingsPage.route.test.ts
new file mode 100644
index 0000000..5d7b75b
--- /dev/null
+++ b/reader-src/src/components/__tests__/PluginSettingsPage.route.test.ts
@@ -0,0 +1,121 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import { flushPromises, mount } from "@vue/test-utils";
+import { createMemoryHistory, createRouter, RouterView } from "vue-router";
+import { onEvent } from "@/lib/event-bus";
+import { settingsChildren } from "@/router";
+
+const notify = vi.fn();
+vi.mock("@/composables/useNotification", () => ({ useNotification: () => ({ notify }) }));
+
+const schema = { type: "object", properties: { greeting: { type: "string" } } };
+// Plugin B is missing here, so its page has to fall back to the plugin name.
+const plugins = [{ name: "plugin-a", displayName: "外掛 A" }];
+const invalid = { errors: [{ path: "greeting", keyword: "type", message: "x", params: {} }] };
+
+function answer(url: string, method: string): unknown {
+  if (url === "/api/plugins") return plugins;
+  if (method !== "GET" || url.endsWith("/schema-meta")) return {};
+  if (url.endsWith("/settings-schema")) return schema;
+  return { greeting: url.includes("plugin-a") ? "from a" : "from b" };
+}
+
+/** Opens the settings of plugin A; `hold` keeps the matching responses back. */
+async function openPluginA(hold: (request: string) => boolean = () => false) {
+  const requests: string[] = [];
+  const held: Array<(body?: unknown) => void> = [];
+  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
+    const method = init?.method ?? "GET";
+    requests.push(`${method} ${url}`);
+    const response = (body: unknown) => new Response(JSON.stringify(body));
+    if (!hold(`${method} ${url}`)) return Promise.resolve(response(answer(url, method)));
+    return new Promise((resolve) => {
+      held.push((body = answer(url, method)) => resolve(response(body)));
+    });
+  });
+  const router = createRouter({
+    history: createMemoryHistory(),
+    routes: [{ path: "/settings", component: RouterView, children: settingsChildren }],
+  });
+  await router.push("/settings/plugins/plugin-a");
+  const wrapper = mount(RouterView, { global: { plugins: [router] } });
+  await flushPromises();
+  const openPluginB = async () => {
+    await router.push("/settings/plugins/plugin-b");
+    await flushPromises();
+  };
+  const release = async (body?: unknown) => {
+    for (const respond of held.splice(0)) respond(body);
+    await flushPromises();
+  };
+  const greeting = () => wrapper.find("input[type='text']");
+  return { wrapper, requests, held, openPluginB, release, greeting };
+}
+
+describe("switching between the settings of two plugins", () => {
+  beforeEach(() => notify.mockReset());
+  afterEach(() => vi.unstubAllGlobals());
+
+  it("shows the name and the settings of the second plugin", async () => {
+    const page = await openPluginA();
+    expect(page.wrapper.find("h2").text()).toContain("外掛 A");
+    await page.openPluginB();
+    expect(page.wrapper.find("h2").text()).toContain("plugin-b");
+    expect(page.wrapper.find("h2").text()).not.toContain("外掛 A");
+    expect((page.greeting().element as HTMLInputElement).value).toBe("from b");
+  });
+
+  it("ignores settings of the first plugin that arrive late", async () => {
+    const page = await openPluginA((request) => request.includes("plugin-a/"));
+    await page.openPluginB();
+    expect(page.held).not.toHaveLength(0);
+    await page.release();
+    expect((page.greeting().element as HTMLInputElement).value).toBe("from b");
+  });
+
+  it("drops a pending validation", async () => {
+    const page = await openPluginA();
+    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+    try {
+      await page.greeting().setValue("changed");
+      expect(vi.getTimerCount()).toBe(1);
+      await page.openPluginB();
+      vi.runAllTimers();
+      expect(page.requests.filter((request) => request.endsWith("/validate"))).toEqual([]);
+    } finally {
+      vi.useRealTimers();
+    }
+  });
+
+  it("ignores a validation answer for the first plugin", async () => {
+    const page = await openPluginA((request) => request.endsWith("/validate"));
+    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+    try {
+      await page.greeting().setValue("changed");
+      vi.runAllTimers();
+    } finally {
+      vi.useRealTimers();
+    }
+    await page.openPluginB();
+    expect(page.held).toHaveLength(1);
+    await page.release(invalid);
+    expect(page.wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
+  });
+
+  it("attributes a save that finishes late to the first plugin", async () => {
+    const changed = vi.fn();
+    const stop = onEvent("plugin-settings:changed", changed);
+    try {
+      const page = await openPluginA((request) => request.startsWith("PUT "));
+      await page.greeting().setValue("changed");
+      await page.wrapper.find("form").trigger("submit");
+      await page.greeting().setValue("typed after the save");
+      await page.openPluginB();
+      await page.release();
+      expect(changed).toHaveBeenCalledWith({ name: "plugin-a", settings: { greeting: "changed" } });
+      expect((page.greeting().element as HTMLInputElement).value).toBe("from b");
+    } finally {
+      stop();
+    }
+  });
+});
diff --git a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
index e70d4f9..4e48625 100644
--- a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
+++ b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
@@ -15,12 +15,8 @@ vi.mock("@/composables/useNotification", () => ({
   useNotification: () => ({ notify: notifyMock }),
 }));
 
-// Mutable reactive route params so tests can simulate route changes.
-import { reactive } from "vue";
-const routeStub = reactive({ params: { pluginName: "demo" } });
-
 vi.mock("vue-router", () => ({
-  useRoute: () => routeStub,
+  useRoute: () => ({ params: { pluginName: "demo" } }),
   useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
 }));
 
@@ -246,6 +242,38 @@ describe("PluginSettingsPage", () => {
     }
   });
 
+  it("ignores a validation answer that a newer validation has overtaken", async () => {
+    installFetch({
+      schema: { type: "object", properties: { greeting: { type: "string" } } },
+      settings: { greeting: "hi" },
+    });
+    const inner = globalThis.fetch;
+    const answers: Array<(response: Response) => void> = [];
+    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
+      url.endsWith("/settings/validate")
+        ? new Promise<Response>((resolve) => answers.push(resolve))
+        : inner(url, init),
+    );
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+    try {
+      for (const value of ["bad", "good"]) {
+        await wrapper.find("input[type='text']").setValue(value);
+        vi.runAllTimers();
+      }
+    } finally {
+      vi.useRealTimers();
+    }
+    expect(answers).toHaveLength(2);
+    const error = { path: "greeting", keyword: "type", message: "x", params: {} };
+    answers[1]!(makeResponse(200, { errors: [], warnings: [] }));
+    await flushPromises();
+    answers[0]!(makeResponse(200, { errors: [error], warnings: [] }));
+    await flushPromises();
+    expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
+  });
+
   it("renders displayName from /api/plugins in heading and toast (uses slug for API URLs)", async () => {
     const { putCalls } = installFetch({
       schema: {
@@ -287,42 +315,4 @@ describe("PluginSettingsPage", () => {
     await flushPromises();
     expect(wrapper.find(".page-title").text()).toContain("demo");
   });
-
-  it("does not leak the previous plugin's displayName on route change A→B", async () => {
-    // Plugin A resolves to "外掛 A"; plugin B is intentionally missing from
-    // the list so the heading must fall back to its slug. If `loadAll()`
-    // failed to reset `pluginDisplayName` before the fetch, B would inherit
-    // A's label and the assertion below would fail.
-    routeStub.params.pluginName = "plugin-a";
-    const fetchMock = vi.fn(async (url: string) => {
-      if (/\/api\/plugins\/?$/.test(url)) {
-        return makeResponse(200, [{ name: "plugin-a", displayName: "外掛 A", hasSettings: true }]);
-      }
-      if (url.includes("/settings-schema")) {
-        return makeResponse(200, { type: "object", properties: {} });
-      }
-      if (url.endsWith("/schema-meta")) {
-        return makeResponse(200, {});
-      }
-      if (url.endsWith("/settings")) {
-        return makeResponse(200, {});
-      }
-      return makeResponse(404, {});
-    });
-    vi.stubGlobal("fetch", fetchMock);
-
-    const wrapper = mount(PluginSettingsPage);
-    await flushPromises();
-    expect(wrapper.find(".page-title").text()).toContain("外掛 A");
-
-    // Navigate to plugin-b, which is NOT in the plugin list.
-    routeStub.params.pluginName = "plugin-b";
-    await flushPromises();
-    const heading = wrapper.find(".page-title").text();
-    expect(heading).not.toContain("外掛 A");
-    expect(heading).toContain("plugin-b");
-
-    // Reset for subsequent tests.
-    routeStub.params.pluginName = "demo";
-  });
 });
diff --git a/reader-src/src/components/__tests__/TemplateEditorPage.test.ts b/reader-src/src/components/__tests__/TemplateEditorPage.test.ts
index c35a914..8d1378f 100644
--- a/reader-src/src/components/__tests__/TemplateEditorPage.test.ts
+++ b/reader-src/src/components/__tests__/TemplateEditorPage.test.ts
@@ -5,6 +5,7 @@ import { defineComponent, h, nextTick } from "vue";
 // Stub heavy CodeMirror module — its imports break in happy-dom.
 vi.mock("@/components/VentoCodeEditor.vue", () => ({
   default: defineComponent({
+    name: "VentoCodeEditorStub",
     props: [
       "source",
       "templatePath",
@@ -208,4 +209,53 @@ describe("TemplateEditorPage", () => {
     const toast = notifyMock.mock.calls.find((c) => String(c[0].title).includes("唯讀"));
     expect(toast).toBeTruthy();
   });
+
+  it("drops a pending preview when the page unmounts", async () => {
+    setupFetch({
+      "GET /api/templates": () =>
+        jsonResponse({
+          entries: [{ templatePath: "system.md", kind: "system", editable: true }],
+        }),
+      "GET /api/templates/variables": () => jsonResponse({ variables: [] }),
+      "GET /api/templates/source": () => jsonResponse({ source: "hello" }),
+      "POST /api/templates/lint": () => jsonResponse({ diagnostics: [] }),
+      "POST /api/templates/preview": () => jsonResponse({ kind: "messages", messages: [] }),
+    });
+    const w = mount(TemplateEditorPage);
+    await flushPromises();
+    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+    try {
+      w.findComponent({ name: "VentoCodeEditorStub" }).vm.$emit("update:source", "changed");
+      expect(vi.getTimerCount()).toBe(1);
+      w.unmount();
+      expect(vi.getTimerCount()).toBe(0);
+    } finally {
+      vi.useRealTimers();
+    }
+  });
+
+  it("sends no preview when the page unmounts while it waits for the lint answer", async () => {
+    let answerLint: (response: unknown) => void = () => {};
+    const fetchMock = setupFetch({
+      "GET /api/templates": () =>
+        jsonResponse({
+          entries: [{ templatePath: "system.md", kind: "system", editable: true }],
+        }),
+      "GET /api/templates/variables": () => jsonResponse({ variables: [] }),
+      "GET /api/templates/source": () => jsonResponse({ source: "hello" }),
+      "POST /api/templates/lint": () =>
+        new Promise((resolve) => {
+          answerLint = resolve;
+        }),
+      "POST /api/templates/preview": () => jsonResponse({ kind: "messages", messages: [] }),
+    });
+    const sent = (path: string) => fetchMock.mock.calls.filter(([url]) => url === path);
+    const w = mount(TemplateEditorPage);
+    await flushPromises();
+    expect(sent("/api/templates/lint")).toHaveLength(1);
+    w.unmount();
+    answerLint(jsonResponse({ diagnostics: [] }));
+    await flushPromises();
+    expect(sent("/api/templates/preview")).toHaveLength(0);
+  });
 });
diff --git a/reader-src/src/router/index.ts b/reader-src/src/router/index.ts
index 75577e2..cac185b 100644
--- a/reader-src/src/router/index.ts
+++ b/reader-src/src/router/index.ts
@@ -49,7 +49,9 @@ export const settingsChildren: RouteRecordRaw[] = [
     path: "plugins/:pluginName",
     name: "settings-plugin",
     component: PluginSettingsPage,
-    props: true,
+    // The key gives each plugin its own page instance, so a timer or a late
+    // response of one plugin cannot change the page of another.
+    props: (route) => ({ key: route.params.pluginName }),
   },
   {
     path: "hook-inspector",
```

`Promise.withResolvers` is not available in the tests: the frontend compiles against ES2022.

### Browser check

Save as `$T/leave.js`. It counts the requests of the app, delays the answers for one plugin, and clicks through the pages within the delays.

```js
(async () => {
  const sent = [];
  const original = window.fetch;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let slow = "no plugin";
  window.fetch = async (url, init) => {
    sent.push(`${init?.method ?? "GET"} ${url}`);
    if (String(url).includes(slow)) await wait(1000);
    return original(url, init);
  };
  const edit = () => {
    const input = document.querySelector("input[type='number']");
    input.value = String(Number(input.value) + 1);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const open = (name) => document.querySelector(`a[href$="${name}"]`).click();
  const seen = () => sent.splice(0).filter((s) => /validate|preview/.test(s));
  const page = () => document.querySelector("form")?.innerText;
  const result = {};
  edit(); await wait(800); result.stay = seen();
  edit(); open("/plugins/polish"); await wait(800); result.otherPlugin = seen();
  const polish = page();
  slow = "context-compaction/";
  open("/plugins/context-compaction"); await wait(100); open("/plugins/polish"); await wait(1500);
  slow = "no plugin"; result.lateSettings = page() === polish;
  open("/plugins/context-compaction"); await wait(800); sent.length = 0;
  edit(); open("/settings/llm"); await wait(800); result.leave = seen();
  open("/settings/template-editor"); await wait(1500); sent.length = 0;
  const type = () => {
    document.querySelector(".cm-content").focus();
    document.execCommand("insertText", false, "x");
  };
  type(); await wait(1200); result.editorStay = seen();
  type(); await wait(50); open("/settings/llm"); await wait(1200); result.editorLeave = seen();
  window.fetch = original;
  return JSON.stringify(result);
})()
```

Expected: `stay` holds one validation of `context-compaction`, `editorStay` holds one preview, `lateSettings` is `true`, and `otherPlugin`, `leave` and `editorLeave` are empty. On the base commit, `otherPlugin` holds a validation of `polish`, `lateSettings` is `false`, and `editorLeave` holds a preview.

## Risks / Trade-offs

- [Unsaved edits are gone when the user opens another plugin] → this is so today, because the page loads the settings anew.
- [Two plugins are opened quickly one after another] → each page loads its own data, and answers for the first go to a component that no longer renders.
