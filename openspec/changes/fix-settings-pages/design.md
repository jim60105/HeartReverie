# Design

## Context

- `StorySelector.vue` calls `loadFromBackend(series, story, undefined, { syncRoute: false })` on settings and tools pages. `useChapterNav.ts` also has `watch(currentIndex, () => syncRoute())`. When chapter 5 was open and the new story starts at chapter 1, the index changes and the watcher calls `router.replace()`.
- `reloadToLast()`, which runs when the server announces new chapters, calls `syncRoute()` without a condition.
- `isReadingRoute(path)` in `reader-src/src/router/isReadingRoute.ts` is the existing rule for `/settings` and `/tools`.
- `save()` in `PluginSettingsPage.vue` emits the values that it has sent. `usePlugins.ts` stores them for `getSettings()`. `null` is what `GET /api/plugins` returns for a write-only field, and what the form contains until the user types a new value.
- The server masks only top-level fields (`plugin-settings-audit.ts`).
- Vento defines `empty` in `ventojs/plugins/empty.js`: `true` for falsy values, blank strings and empty arrays, `false` for objects.

## Goals / Non-Goals

**Goals:** a settings or tools page stays open until the user leaves it, and a saved secret stays in the form and on the server.

**Non-Goals:**

- The target of 「返回閱讀」. It returns to the last page that was read, even when another story has been loaded since.
- Clearing the field in the form after a save, or masking nested write-only fields. The server does not mask nested ones either.
- The word "plugin" in the documentation, and 「模板」 next to 「範本」 in the reader.

## Decisions

**Check the route inside `syncRoute()`.** It is the only function that writes the address of a chapter, so one condition covers the watcher, `reloadToLast()` and `refreshAfterEdit()`. A flag that `loadFromBackend()` passes to the watcher would cover only the first. The routes `story` and `chapter` always count as reading pages, because `isReadingRoute()` rejects the paths of a series named `settings` or `tools`. The patch `code` checks only the path.

**Mask where the event is sent.** The page has the schema. The stores and listeners behind the event need no change. `null` is used even when the user has cleared the field, so a plugin cannot tell the two apart.

The test doubles of the router in ten existing test files get a `currentRoute`, because `syncRoute()` now reads it.

The tests go beyond the patch `tests` in three points: a second save sends the typed value again, going back to the last page after another story was loaded restores that page, and the chapters of a series named `settings` or `tools` still change the address. They use `/tools/new-series`, an existing page, in place of `/tools/new-character`.

## Risks / Trade-offs

- [A plugin of a third party reads the secret from `getSettings()` after a save] → It could not do so after a reload since the change in this release that masks `GET /api/plugins`. The changelog says so.

## Human review

A person reviews these texts in the running reader; no requirement covers their wording:

- The description of `empty` in the completion list of a template editor.
- 「這個外掛沒有設定項目，或伺服器為唯讀模式」 on the settings page, when the server answers 404.
- 「外掛」 in the sidebar of the settings, in the messages about the schema version, and on the settings page of a plugin.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/MainLayout.chat-input-visibility.test.ts b/reader-src/src/components/__tests__/MainLayout.chat-input-visibility.test.ts
index 232a7ab..4ccf4dc 100644
--- a/reader-src/src/components/__tests__/MainLayout.chat-input-visibility.test.ts
+++ b/reader-src/src/components/__tests__/MainLayout.chat-input-visibility.test.ts
@@ -27,7 +27,7 @@ vi.mock("vue-router", async (importOriginal) => {
 });
 
 vi.mock("@/router", () => ({
-  default: { push: vi.fn(), replace: vi.fn() },
+  default: { currentRoute: { value: { path: "/" } }, push: vi.fn(), replace: vi.fn() },
 }));
 
 const mockWsIsConnected = ref(false);
diff --git a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
index d9308e2..3b18641 100644
--- a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
+++ b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
@@ -474,6 +474,32 @@ describe("PluginSettingsPage", () => {
     },
   );
 
+  it("does not pass a new value of a write-only field to the plugins", async () => {
+    const saved = installFetch({
+      schema: {
+        type: "object",
+        properties: {
+          greeting: { type: "string" },
+          password: { type: "string", writeOnly: true },
+        },
+      },
+      settings: { greeting: "hello", password: null },
+    });
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    await wrapper.get("input[type='password']").setValue("top-secret");
+
+    const changed = vi.fn();
+    const stop = onEvent("plugin-settings:changed", changed);
+    await wrapper.get("form").trigger("submit");
+    await flushPromises();
+    stop();
+    expect(JSON.stringify(saved)).toContain("top-secret");
+    expect(changed.mock.calls).toEqual([
+      [{ name: "demo", settings: { greeting: "hello", password: null } }],
+    ]);
+  });
+
   it("offers to set an unreadable settings file aside, and then shows the defaults", async () => {
     installFetch({
       schema: { type: "object", properties: { greeting: { type: "string" } } },
diff --git a/reader-src/src/composables/__tests__/useChapterNav-boundary-jumps.test.ts b/reader-src/src/composables/__tests__/useChapterNav-boundary-jumps.test.ts
index e2893bc..bdb3aa6 100644
--- a/reader-src/src/composables/__tests__/useChapterNav-boundary-jumps.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav-boundary-jumps.test.ts
@@ -33,6 +33,7 @@ vi.mock("vue-router", async () => {
 
 vi.mock("@/router", () => ({
   default: {
+    currentRoute: { value: { path: "/" } },
     replace: vi.fn().mockResolvedValue(undefined),
     push: vi.fn().mockResolvedValue(undefined),
   },
diff --git a/reader-src/src/composables/__tests__/useChapterNav-chat-input-visibility.test.ts b/reader-src/src/composables/__tests__/useChapterNav-chat-input-visibility.test.ts
index d77c327..a5266f8 100644
--- a/reader-src/src/composables/__tests__/useChapterNav-chat-input-visibility.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav-chat-input-visibility.test.ts
@@ -24,7 +24,7 @@ vi.mock("vue-router", () => ({
 }));
 
 vi.mock("@/router", () => ({
-  default: { push: vi.fn(), replace: vi.fn() },
+  default: { currentRoute: { value: { path: "/" } }, push: vi.fn(), replace: vi.fn() },
 }));
 
 const mockWsIsConnected = ref(false);
diff --git a/reader-src/src/composables/__tests__/useChapterNav-continue.test.ts b/reader-src/src/composables/__tests__/useChapterNav-continue.test.ts
index 3916f80..aba5d7a 100644
--- a/reader-src/src/composables/__tests__/useChapterNav-continue.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav-continue.test.ts
@@ -7,7 +7,7 @@ vi.mock("vue-router", () => ({
 }));
 
 vi.mock("@/router", () => ({
-  default: { push: vi.fn(), replace: vi.fn() },
+  default: { currentRoute: { value: { path: "/" } }, push: vi.fn(), replace: vi.fn() },
 }));
 
 const mockWsIsConnected = ref(false);
diff --git a/reader-src/src/composables/__tests__/useChapterNav-coverage.test.ts b/reader-src/src/composables/__tests__/useChapterNav-coverage.test.ts
index bc49f4e..7ff57dc 100644
--- a/reader-src/src/composables/__tests__/useChapterNav-coverage.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav-coverage.test.ts
@@ -33,9 +33,7 @@ vi.mock("vue-router", () => ({
 }));
 
 vi.mock("@/router", () => ({
-  default: {
-    replace: vi.fn(() => Promise.resolve()),
-  },
+  default: { currentRoute: { value: { path: "/" } }, replace: vi.fn(() => Promise.resolve()) },
 }));
 
 vi.mock("@/composables/useAuth", () => ({
diff --git a/reader-src/src/composables/__tests__/useChapterNav-edit.test.ts b/reader-src/src/composables/__tests__/useChapterNav-edit.test.ts
index 142b84c..a972311 100644
--- a/reader-src/src/composables/__tests__/useChapterNav-edit.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav-edit.test.ts
@@ -31,7 +31,7 @@ vi.mock("vue-router", () => ({
 }));
 
 vi.mock("@/router", () => ({
-  default: { replace: vi.fn(() => Promise.resolve()) },
+  default: { currentRoute: { value: { path: "/" } }, replace: vi.fn(() => Promise.resolve()) },
 }));
 
 vi.mock("@/composables/useAuth", () => ({
diff --git a/reader-src/src/composables/__tests__/useChapterNav-hook.test.ts b/reader-src/src/composables/__tests__/useChapterNav-hook.test.ts
index 3bb9878..0fa2217 100644
--- a/reader-src/src/composables/__tests__/useChapterNav-hook.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav-hook.test.ts
@@ -11,6 +11,7 @@ vi.mock("vue-router", () => ({
 
 vi.mock("@/router", () => ({
   default: {
+    currentRoute: { value: { path: "/" } },
     push: vi.fn(),
     replace: vi.fn().mockResolvedValue(undefined),
   },
diff --git a/reader-src/src/composables/__tests__/useChapterNav-non-reading-routes.test.ts b/reader-src/src/composables/__tests__/useChapterNav-non-reading-routes.test.ts
new file mode 100644
index 0000000..0c4d36b
--- /dev/null
+++ b/reader-src/src/composables/__tests__/useChapterNav-non-reading-routes.test.ts
@@ -0,0 +1,62 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import { nextTick, reactive, ref } from "vue";
+import { useChapterNav } from "@/composables/useChapterNav";
+
+const mocks = vi.hoisted(() => ({ path: "/", replace: vi.fn() }));
+
+vi.mock("vue-router", () => ({ useRoute: () => reactive({ params: {} }) }));
+vi.mock("@/router", () => ({
+  default: {
+    currentRoute: {
+      get value() {
+        return { path: mocks.path };
+      },
+    },
+    replace: mocks.replace,
+  },
+}));
+vi.mock("@/composables/useWebSocket", () => ({
+  useWebSocket: () => ({
+    isConnected: ref(true),
+    isAuthenticated: ref(true),
+    send: vi.fn(),
+    onMessage: vi.fn(() => vi.fn()),
+  }),
+}));
+
+const chapters = (count: number) =>
+  Array.from({ length: count }, (_, i) => ({ number: i + 1, content: `chapter ${i + 1}` }));
+
+describe("useChapterNav on a page that is no reading page", () => {
+  it.each(["/settings/lore", "/tools/new-character"])("%s stays open", async (path) => {
+    const respond = (count: number) =>
+      vi.stubGlobal(
+        "fetch",
+        vi.fn(() => Promise.resolve(Response.json(chapters(count)))),
+      );
+    const nav = useChapterNav();
+    mocks.path = "/series/long/chapter/1";
+    respond(5);
+    await nav.loadFromBackend("series", "long");
+    nav.goToLast();
+    await nextTick();
+    expect(mocks.replace).toHaveBeenLastCalledWith(
+      expect.objectContaining({ params: { series: "series", story: "long", chapter: "5" } }),
+    );
+
+    mocks.path = path;
+    mocks.replace.mockClear();
+    respond(2);
+    await nav.loadFromBackend("series", "short", undefined, { syncRoute: false });
+    await nextTick();
+    expect(nav.folderName.value).toBe("series / short");
+    expect(nav.currentIndex.value).toBe(0);
+
+    // The server announces new chapters while the page is open.
+    await nav.reloadToLast();
+    await nextTick();
+    expect(nav.currentIndex.value).toBe(1);
+    expect(mocks.replace).not.toHaveBeenCalled();
+  });
+});
diff --git a/reader-src/src/composables/__tests__/useChapterNav-race.test.ts b/reader-src/src/composables/__tests__/useChapterNav-race.test.ts
index 0861102..ce30c29 100644
--- a/reader-src/src/composables/__tests__/useChapterNav-race.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav-race.test.ts
@@ -19,6 +19,7 @@ vi.mock("vue-router", () => ({
 
 vi.mock("@/router", () => ({
   default: {
+    currentRoute: { value: { path: "/" } },
     push: vi.fn(),
     replace: vi.fn().mockResolvedValue(undefined),
   },
diff --git a/reader-src/src/composables/__tests__/useChapterNav.test.ts b/reader-src/src/composables/__tests__/useChapterNav.test.ts
index 0f8e13b..6436714 100644
--- a/reader-src/src/composables/__tests__/useChapterNav.test.ts
+++ b/reader-src/src/composables/__tests__/useChapterNav.test.ts
@@ -11,10 +11,7 @@ vi.mock("vue-router", () => ({
 
 // Mock the router module
 vi.mock("@/router", () => ({
-  default: {
-    push: vi.fn(),
-    replace: vi.fn(),
-  },
+  default: { currentRoute: { value: { path: "/" } }, push: vi.fn(), replace: vi.fn() },
 }));
 
 // Mock useWebSocket
diff --git a/reader-src/src/router/__tests__/router.test.ts b/reader-src/src/router/__tests__/router.test.ts
index 0a75285..59326ac 100644
--- a/reader-src/src/router/__tests__/router.test.ts
+++ b/reader-src/src/router/__tests__/router.test.ts
@@ -16,7 +16,7 @@ vi.mock("@/router", () => ({
     replace: vi.fn(),
     currentRoute: {
       get value() {
-        return { params: mockRouteParams.value };
+        return { path: "/", params: mockRouteParams.value };
       },
     },
   },
````

### Patch: code

````diff
diff --git a/reader-src/src/components/PluginSettingsPage.vue b/reader-src/src/components/PluginSettingsPage.vue
index 2d15711..121e4a7 100644
--- a/reader-src/src/components/PluginSettingsPage.vue
+++ b/reader-src/src/components/PluginSettingsPage.vue
@@ -128,7 +128,7 @@ async function loadSchema(): Promise<void> {
       throwOnError: false,
     });
     if (!res.ok) {
-      generalError.value = res.status === 404 ? "此插件沒有設定項目" : `載入設定結構失敗 (${res.status})`;
+      generalError.value = res.status === 404 ? "這個外掛沒有設定項目，或伺服器為唯讀模式" : `載入設定結構失敗 (${res.status})`;
       return;
     }
     schema.value = await res.json();
@@ -274,6 +274,15 @@ function notifyFailure(title: string, reason: string): void {
   });
 }
 
+/** Replaces the values of the `writeOnly` fields with `null`, like the answers of the server. */
+function maskWriteOnly(values: Record<string, unknown>): Record<string, unknown> {
+  const masked = { ...values };
+  for (const [key, property] of schemaProperties.value) {
+    if (property.writeOnly === true && key in masked) masked[key] = null;
+  }
+  return masked;
+}
+
 async function save(): Promise<void> {
   saving.value = true;
   try {
@@ -307,7 +316,7 @@ async function save(): Promise<void> {
       originalSettings.value = sent;
       emitEvent("plugin-settings:changed", {
         name: pluginName,
-        settings: { ...sent },
+        settings: maskWriteOnly(sent),
       });
     } else {
       notifyFailure(
@@ -458,7 +467,7 @@ onMounted(() => {
     <template v-else-if="schema">
       <!-- Legacy warnings banner (read-only) -->
       <div v-if="legacyWarnings.length" class="legacy-warnings-banner" role="status">
-        <p class="banner-title">⚠ 此插件的磁碟設定有 {{ legacyWarnings.length }} 個欄位不符合目前的 schema：</p>
+        <p class="banner-title">⚠ 這個外掛的設定檔有 {{ legacyWarnings.length }} 個欄位不符合目前的 schema：</p>
         <ul class="banner-list">
           <li v-for="(w, i) in legacyWarnings" :key="i">
             <code>{{ w.path }}</code>：{{ formatValidationError(w) }}
diff --git a/reader-src/src/components/SettingsLayout.vue b/reader-src/src/components/SettingsLayout.vue
index ea820c6..1372fb1 100644
--- a/reader-src/src/components/SettingsLayout.vue
+++ b/reader-src/src/components/SettingsLayout.vue
@@ -129,7 +129,7 @@ void drawerRef;
             {{ tab.title }}
           </router-link>
           <template v-if="pluginTabs.length">
-            <span class="sidebar-divider">插件</span>
+            <span class="sidebar-divider">外掛</span>
             <router-link
               v-for="pt in pluginTabs"
               :key="pt.pluginName"
diff --git a/reader-src/src/composables/useChapterNav.ts b/reader-src/src/composables/useChapterNav.ts
index 4587b0d..b54432a 100644
--- a/reader-src/src/composables/useChapterNav.ts
+++ b/reader-src/src/composables/useChapterNav.ts
@@ -1,6 +1,7 @@
 import { computed, ref, shallowRef, triggerRef, watch } from "vue";
 import { useRoute } from "vue-router";
 import router from "@/router";
+import { isReadingRoute } from "@/router/isReadingRoute";
 import type {
   ChapterChangeContext,
   ChapterData,
@@ -268,8 +269,9 @@ async function pollBackend(): Promise<void> {
   }
 }
 
-/** Push the current chapter to the URL. */
+/** Push the current chapter to the URL, unless a settings or tools page is open. */
 function syncRoute(): void {
+  if (!isReadingRoute(router.currentRoute.value.path)) return;
   if (!currentSeries.value || !currentStory.value) return;
   if (chapters.value.length === 0) return;
   router.replace({
diff --git a/reader-src/src/lib/cm-vento-complete.ts b/reader-src/src/lib/cm-vento-complete.ts
index c887c7a..dd1b3b0 100644
--- a/reader-src/src/lib/cm-vento-complete.ts
+++ b/reader-src/src/lib/cm-vento-complete.ts
@@ -33,7 +33,8 @@ import { TEMPLATE_FILTERS, type TemplateFilter } from "@/lib/template";
 import type { VariableEntry } from "@/lib/template-api";
 
 const HELPER_DOCS: Record<TemplateFilter, string> = {
-  empty: "若值為 null/undefined/空字串/空陣列/空物件則回傳指定預設值，否則回傳原值。",
+  empty:
+    "檢查值是否為空，結果為 true 或 false。空字串、只含空白的字串、空陣列、0、false、null 與 undefined 都算是空的，物件則不算。",
   escape: "將值轉換為 HTML 實體（&、<、>、\"、' → &amp; 等）。",
   unescape: "將 HTML 實體還原為原始字元。",
   trim: "移除字串前後的空白與換行。",
diff --git a/reader-src/src/lib/validation-i18n.ts b/reader-src/src/lib/validation-i18n.ts
index 88b7c76..32d2898 100644
--- a/reader-src/src/lib/validation-i18n.ts
+++ b/reader-src/src/lib/validation-i18n.ts
@@ -61,8 +61,8 @@ const TABLE: Record<string, Formatter> = {
   schema_version_mismatch: (params) => {
     const v = p(params, "version") || p(params, "schemaVersion");
     return v
-      ? `此插件宣告的 schema 版本（${v}）不受支援，請更新引擎或插件`
-      : "插件 schema 版本不受支援";
+      ? `此外掛宣告的 schema 版本（${v}）不受支援，請更新引擎或外掛`
+      : "外掛的 schema 版本不受支援";
   },
 };
 
````

### Patch: docs

````diff
diff --git a/docs/plugin-dev/hooks.md b/docs/plugin-dev/hooks.md
index e0b54d3..d009c11 100644
--- a/docs/plugin-dev/hooks.md
+++ b/docs/plugin-dev/hooks.md
@@ -341,7 +341,7 @@ logger.error('Operation failed', { error: err.message });
 | `story:switch` | 使用者切換系列／故事時觸發 | `{ series, story, previousSeries, previousStory }` — 首次載入時 `previousSeries`／`previousStory` 為 `null`；資訊用途，不可取消 |
 | `chapter:change` | 目前顯示的章節變動時觸發（包含跳章、翻頁、重新載入至最後一章） | `{ chapter, index, previousIndex }` — `chapter` 為對應 `ChapterData.number`，`previousIndex` 為 `null` 代表首次載入；資訊用途，不可取消 |
 
-前端 plugin 的 `register(hooks, context)` 可透過 `hooks.getSettings(name?)` 或 `context.getSettings(name?)` 同步讀取最近一次解析的設定快照；省略 `name` 時讀取自身 plugin。回傳物件為 frozen snapshot，plugin 不應修改。儲存設定後，`PluginSettingsPage` 會發出 `plugin-settings:changed` 事件，reader 會更新設定快取並在 50 ms debounce 後重新渲染目前章節，讓 `frontend-render` 與 DOM 相關 hook 在不重新整理頁面的情況下看到新設定。
+前端 plugin 的 `register(hooks, context)` 可透過 `hooks.getSettings(name?)` 或 `context.getSettings(name?)` 同步讀取最近一次解析的設定快照；省略 `name` 時讀取自身 plugin。回傳物件為 frozen snapshot，plugin 不應修改。使用者儲存設定，或在設定檔無法讀取時選擇保留舊檔並改用預設值後，`PluginSettingsPage` 會發出 `plugin-settings:changed` 事件，reader 會更新設定快取並在 50 ms debounce 後重新渲染目前章節，讓 `frontend-render` 與 DOM 相關 hook 在不重新整理頁面的情況下看到新設定。
 | `action-button:click` | 使用者點選 `PluginActionBar` 中由 plugin 貢獻的按鈕時觸發；async dispatch 並依 `originPluginName` 過濾 | `{ buttonId, pluginName, series, name, storyDir, lastChapterIndex, runPluginPrompt, notify, reload }`，詳見「[動作按鈕（Action Buttons）](action-buttons.md)」 |
 
 前端的標籤清除已改為宣告式設定，透過 `displayStripTags` manifest 欄位處理，不再需要前端模組。
diff --git a/docs/plugin-dev/settings.md b/docs/plugin-dev/settings.md
index 21337c1..9a78160 100644
--- a/docs/plugin-dev/settings.md
+++ b/docs/plugin-dev/settings.md
@@ -134,7 +134,7 @@
 
 路由回應 `{ "ok": true }` 或 `{ "ok": false, "error": "原因" }`，閱讀器依 `ok` 顯示「✓ 連線成功」或「✗ 原因」，不看 HTTP 狀態碼。回應不是 JSON，或請求沒有送達時，顯示「✗ 網路錯誤，無法執行操作」。
 
-`writeOnly: true` 的欄位：`GET /api/plugins/:name/settings` 與 `GET /api/plugins` 的回應都遮蔽為 `null`；`PUT` 收到 `null` 表示「保留現值」（短路在型別檢查之前），`""` 表示「清空」，其他值正常驗證後寫入。外掛前端的 `getSettings()` 讀取 `GET /api/plugins` 的回應，所以不要用它取得這類欄位的值。
+`writeOnly: true` 的欄位：`GET /api/plugins/:name/settings` 與 `GET /api/plugins` 的回應都遮蔽為 `null`；`PUT` 收到 `null` 表示「保留現值」（短路在型別檢查之前），`""` 表示「清空」，其他值正常驗證後寫入。外掛前端的 `getSettings()` 讀取 `GET /api/plugins` 的回應，使用者儲存設定後更新的快照也遮蔽為 `null`，所以不要用它取得這類欄位的值。
 
 ## Settings 端點
 
````
