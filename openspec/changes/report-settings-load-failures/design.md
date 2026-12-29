# Design

## Context

- `loadSettings()` in `PluginSettingsPage.vue` returned silently on every failure. `generalError` is the message that replaces the form when the schema cannot be loaded.
- `WidgetRegistry` picks the widget with the highest score. `number` (40), `range-number` (55), `path-picker` and `color` (70) and `masked-secret` (80) beat `combobox` (28) and `select` (25 to 30). A number field therefore ignores `x-options-url`, and `enum` as well.
- For arrays, `x-options-url` counts inside `items` only. `tags` is the widget for the others.
- The value of `<select>` is blank when no option has it. Vue sets the value again after the options change.

## Goals / Non-Goals

**Goals:** the page shows what is saved, or says that it cannot.

**Non-Goals:**

- Menus for number and path fields. No plugin of the two repositories needs one. A menu for numbers would have to convert its values, and a path field has rules for its value that a menu does not show. The documentation names the limits instead.
- Accepting `x-options-url` on the array itself.
- Running the live validation again after a failed reset. Saving validates the values.
- A `config.json` that the server cannot parse. `#readDiskConfig()` in `writer/lib/plugin-settings.ts` logs a warning and answers with the defaults, so the page cannot tell. That needs a change of the backend.

## Decisions

**Use the message on the page when it opens, a notification on a reset.** On a reset the form with the edits is still useful. On opening there is nothing to edit, and an empty form is dangerous.

**Derive the additional entries from the value.** An entry disappears when the user unchecks it. The user can get it back with a reset, because it is no longer a valid choice.

**Additions to the patches.** The review of the plan added these points, which the patches below do not contain:

- `withSelected()` lists a value once that the saved list contains twice. Two entries with the same key confuse Vue.
- A reset that fails after the user has left the page sends no notification, because the edits are gone as well.
- The documentation says that `items.type` must be `string` for `x-options-url`, and that an action cannot use `GET` or `HEAD`: the reader always sends a body, which `fetch` rejects for these methods.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In the user interface: 「重設失敗」, 「無法讀取已儲存的設定（…），表單仍保留目前的編輯」 and 「無法讀取已儲存的設定（…）」.
- In `docs/plugin-dev/settings.md`: the sections 「動態選項」 and 「動作按鈕」 and the two rows of the table that link to them.
- In `docs/author/plugin-settings.md`: the sentence about writing `config.json`.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
index 04eab3b..c8bc814 100644
--- a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
+++ b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
@@ -396,6 +396,60 @@ describe("PluginSettingsPage", () => {
     expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
   });
 
+  const failures: Array<[string, () => Promise<Response>, string]> = [
+    ["answers with an error", async () => makeResponse(500, { detail: "x" }), "500"],
+    ["cannot be reached", () => Promise.reject(new TypeError("network")), ""],
+  ];
+
+  /** Lets `settings` answer the request for the saved settings. */
+  function replaceSettings(settings: () => Promise<Response>): void {
+    const inner = globalThis.fetch;
+    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
+      url.endsWith("/settings") && !init?.method ? settings() : inner(url, init),
+    );
+  }
+
+  it.each(failures)(
+    "reports a reset when the server %s, and keeps the edits",
+    async (_kind, settings, reason) => {
+      installFetch({
+        schema: { type: "object", properties: { greeting: { type: "string" } } },
+        settings: { greeting: "hi" },
+      });
+      vi.stubGlobal("confirm", () => true);
+      const wrapper = mount(PluginSettingsPage);
+      await flushPromises();
+      await wrapper.find("input[type='text']").setValue("edited");
+      replaceSettings(settings);
+      await wrapper
+        .findAll("button")
+        .find((button) => button.text().includes("重設"))!
+        .trigger("click");
+      await flushPromises();
+      expect(notifyMock).toHaveBeenCalledTimes(1);
+      const notification = notifyMock.mock.calls[0]![0];
+      expect(notification.level).toBe("error");
+      expect(notification.body).toContain("示範外掛");
+      expect(notification.body).toContain(reason);
+      const input = wrapper.find("input[type='text']");
+      expect((input.element as HTMLInputElement).value).toBe("edited");
+    },
+  );
+
+  it.each(failures)(
+    "shows no form when the server %s on opening the page",
+    async (_kind, settings, reason) => {
+      installFetch({
+        schema: { type: "object", properties: { greeting: { type: "string" } } },
+      });
+      replaceSettings(settings);
+      const wrapper = mount(PluginSettingsPage);
+      await flushPromises();
+      expect(wrapper.find("form").exists()).toBe(false);
+      expect(wrapper.get(".error-message").text()).toContain(reason);
+    },
+  );
+
   it.each([
     ["server", { status: 500, body: { detail: "disk full" } }, "disk full"],
     ["schema", { status: 400, body: { errors: [{ path: "greeting", keyword: "type" }] } }, ""],
diff --git a/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts b/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts
index 34336dc..08fff85 100644
--- a/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts
+++ b/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts
@@ -111,6 +111,42 @@ describe("SelectWidget", () => {
   });
 });
 
+describe("a saved value that is not among the fetched options", () => {
+  beforeEach(() => {
+    mockFetchJson({ options: [{ value: "new", label: "New" }] });
+  });
+  afterEach(() => {
+    vi.unstubAllGlobals();
+  });
+
+  it("stays selected in a select until another one is chosen", async () => {
+    const { wrapper, emitted } = mountWidget(SelectWidget, {
+      schema: { type: "string", enum: [], "x-options-url": "/api/x" },
+      modelValue: "gone",
+    });
+    await flushPromises();
+    const select = wrapper.find("select");
+    expect(select.element.value).toBe("gone");
+    await select.setValue("new");
+    expect(emitted()?.at(-1)).toEqual(["new"]);
+  });
+
+  it("is a checked box in a multi-select, and can be removed", async () => {
+    const { wrapper, emitted } = mountWidget(MultiSelectWidget, {
+      schema: { type: "array", items: { type: "string", "x-options-url": "/api/x" } },
+      modelValue: ["gone", "new"],
+    });
+    await flushPromises();
+    const boxes = wrapper.findAll<HTMLInputElement>("input[type='checkbox']");
+    expect(boxes.map((box) => [box.element.value, box.element.checked])).toEqual([
+      ["new", true],
+      ["gone", true],
+    ]);
+    await boxes[1]!.setValue(false);
+    expect(emitted()?.at(-1)).toEqual([["new"]]);
+  });
+});
+
 describe("MultiSelectWidget", () => {
   it("toggles selection from item.enum", async () => {
     const { wrapper, emitted } = mountWidget(MultiSelectWidget, {
diff --git a/reader-src/src/lib/__tests__/widget-registry.test.ts b/reader-src/src/lib/__tests__/widget-registry.test.ts
index 426ccb0..426f656 100644
--- a/reader-src/src/lib/__tests__/widget-registry.test.ts
+++ b/reader-src/src/lib/__tests__/widget-registry.test.ts
@@ -149,6 +149,16 @@ describe("createDefaultWidgetRegistry", () => {
     expect(reg.resolve({ type: "string", "x-options-url": "/api/x" }).kind).toBe("combobox");
   });
 
+  it.each([
+    ["number", { type: "number" }],
+    ["path-picker", { type: "string", format: "path" }],
+    ["masked-secret", { type: "string", writeOnly: true }],
+    ["tags", { type: "array", items: { type: "string" } }],
+  ])("keeps the %s widget although the field has x-options-url", (kind, schema) => {
+    const reg = createDefaultWidgetRegistry();
+    expect(reg.resolve({ ...schema, "x-options-url": "/api/x" }).kind).toBe(kind);
+  });
+
   it("resolves object-fieldset for plain object", () => {
     const reg = createDefaultWidgetRegistry();
     expect(reg.resolve({ type: "object", properties: {} }).kind).toBe("object-fieldset");
````

### Patch: code

````diff
diff --git a/.agents/skills/heartreverie-create-plugin/SKILL.md b/.agents/skills/heartreverie-create-plugin/SKILL.md
index 439af9b..38bed9f 100644
--- a/.agents/skills/heartreverie-create-plugin/SKILL.md
+++ b/.agents/skills/heartreverie-create-plugin/SKILL.md
@@ -454,7 +454,7 @@ The schema MUST be `type: "object"` with a `properties` record (other shapes are
     "endpoint":   { "type": "string",  "title": "API Endpoint", "format": "url", "default": "https://api.example.com" },
     "apiKey":     { "type": "string",  "title": "API Key", "writeOnly": true },
     "model":      { "type": "string",  "title": "Model", "enum": ["small", "medium", "large"] },
-    "samplers":   { "type": "array",   "title": "Allowed Samplers", "items": { "type": "string" }, "x-options-url": "/api/plugins/<name>/proxy/samplers" },
+    "samplers":   { "type": "array",   "title": "Allowed Samplers", "items": { "type": "string", "x-options-url": "/api/plugins/<name>/proxy/samplers" } },
     "blocklist":  { "type": "array",   "title": "Blocked Keywords", "items": { "type": "string" } },
     "enabled":    { "type": "boolean", "default": true }
   }
diff --git a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
index 6f27fc8..554de1d 100644
--- a/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
+++ b/.agents/skills/heartreverie-create-plugin/references/manifest-schema.md
@@ -240,13 +240,23 @@ The `format` whitelist is exactly `path`, `color`, `url`, `email`, `uuid`. Any o
 |---------|---------|
 | `x-schema-version: 1` | **Mandatory.** Schema dialect version. Phase 1 accepts only `1`. Absent = auto-migrate with a one-time warn log. Other values cause settings to degrade to schema defaults; `PUT` returns 409. |
 | `x-show-when` | Conditional visibility. Shape: `{ field: string, equals \| notEquals \| in: JSONValue \| JSONValue[] }`. `field` MUST be a sibling property in the same object. The property MUST NOT also appear in the parent's `required` array (dead config). Validator ignores this keyword; it is UI-only. |
-| `x-options-url` | `select` / `multi-select` / `combobox` widgets fetch options from this URL with passphrase headers. Response shape: `{ options: [{ value, label }] }`. Failure falls back to declared `enum`. |
+| `x-options-url` | `select` / `multi-select` / `combobox` widgets fetch options from this URL with passphrase headers. Response shape: `{ options: [{ value, label }] }`. Failure falls back to declared `enum`. Works on `type: string` without `format: path`, `format: color` or `writeOnly`, and inside `items` of a `type: array`; every other field ignores it, also an array that carries it next to `items`. |
+| `x-actions` | Top-level array of buttons above the form, for example a connection test. See [Action Buttons on the Settings Page](#action-buttons-on-the-settings-page). |
 | `x-path-roots` | Narrows `format: "path"` allowlist for one field. **Subset-only** of the hard-coded set (`playground/lore/`, `playground/chapters/`, `playground/_plugins/<pluginName>/`). Empty intersection is rejected at load time. |
 | `x-previous-names: string[]` | Field rename migration. `GET` maps old key → new key in-memory; first successful `PUT` persists the new layout. Cannot collide across two properties. Cannot list the property's own current name. |
 | `x-legacy: true` | Top-level flag. Lets `config.json` keep keys not described by the current schema; they are relocated under a top-level `x-legacy` namespace on next successful PUT. The `x-legacy` namespace is never returned in any HTTP response. |
 
 `writeOnly: true` semantics: `GET` responds with `null` for masked fields; `PUT` short-circuits a `null` value to "keep existing" BEFORE any type check (so the round-trip does not require resending the secret). `""` clears the value; other values are validated and persisted.
 
+### Action Buttons on the Settings Page
+
+Each entry of the top-level `x-actions` array is `{ id, label, url, method?, bodyFields?, reloadOptionsOnSuccess? }`:
+
+- `id`, `label` and `url` are required; `method` defaults to `POST`.
+- `bodyFields` lists top-level settings. The reader sends their current, unsaved form values as a JSON object, `{}` without the list. A `writeOnly` field that the user has not typed again arrives as `""`; fall back to the saved value then.
+- `reloadOptionsOnSuccess: true` fetches every `x-options-url` again after a success. The server answers from the saved settings, so unsaved values do not change the options yet.
+- The route answers `{ "ok": true }` or `{ "ok": false, "error": "reason" }`. The reader looks at `ok` only, not at the HTTP status, and shows `✓ 連線成功` or `✗ reason`.
+
 ### Authoring Rules
 
 - **Always declare `x-schema-version: 1`.** Don't rely on auto-migration.
@@ -255,7 +265,7 @@ The `format` whitelist is exactly `path`, `color`, `url`, `email`, `uuid`. Any o
 - **Never combine `required` and `x-show-when`** on the same property — load-time rejection.
 - **`x-show-when.field` must be a sibling.** No dotted paths, no `$ref`.
 - **`x-path-roots` only narrows**, never widens. Empty intersection breaks the plugin at load.
-- **Use `enum` for single-choice** (`type: string`); **`type: array, items: { enum: [...] }` for multi-choice**; **`type: array, items: { type: string }` for free-form tags**.
+- **Use `enum` for single-choice** (`type: string`); **`type: array, items: { enum: [...] }` for multi-choice**; **`type: array, items: { type: string }` for free-form tags**. A `number` or `integer` field shows a number input even with `enum`; use `type: string` for a menu.
 - **Default the plugin's own sandbox** in `x-path-roots`: `["playground/_plugins/<pluginName>/"]` rather than relying on the implicit hard-coded list.
 
 ### Widget Resolution
@@ -321,8 +331,10 @@ Both 200 and 400 responses share the shape `{ errors: ValidationError[], warning
       "samplers": {
         "type": "array",
         "title": "Allowed Samplers",
-        "items": { "type": "string" },
-        "x-options-url": "/api/plugins/sd-webui-image-gen/proxy/samplers"
+        "items": {
+          "type": "string",
+          "x-options-url": "/api/plugins/sd-webui-image-gen/proxy/samplers"
+        }
       },
       "negativeKeywords": {
         "type": "array",
diff --git a/docs/author/plugin-settings.md b/docs/author/plugin-settings.md
index e9676ce..2fbe44d 100644
--- a/docs/author/plugin-settings.md
+++ b/docs/author/plugin-settings.md
@@ -23,7 +23,7 @@ notes: 左側為設定選單列出所有 plugin 設定入口；主區塊呈現
 -->
 ![LLM 設定頁左側列出 plugin 設定入口，主區塊呈現以作用中故事填入的 LLM 覆寫欄位](../assets/screenshots/plugin-settings-list.png)
 
-點開單一外掛的設定頁，可依其 `settingsSchema` 渲染對應表單，欄位變動會即時寫入 `config.json`。
+點開單一外掛的設定頁，可依其 `settingsSchema` 渲染對應表單，按下「儲存」後寫入 `config.json`。
 
 <!-- screenshot-recipe
 schema: v1
diff --git a/docs/plugin-dev/settings.md b/docs/plugin-dev/settings.md
index 5ffe65b..80a8b44 100644
--- a/docs/plugin-dev/settings.md
+++ b/docs/plugin-dev/settings.md
@@ -39,8 +39,10 @@
       "samplers": {
         "type": "array",
         "title": "Allowed Samplers",
-        "items": { "type": "string" },
-        "x-options-url": "/api/plugins/sd-webui-image-gen/proxy/samplers"
+        "items": {
+          "type": "string",
+          "x-options-url": "/api/plugins/sd-webui-image-gen/proxy/samplers"
+        }
       },
       "savePath": {
         "type": "string",
@@ -81,11 +83,57 @@
 |------|------|
 | `x-schema-version: 1` | **必填**。Schema 方言版本；未來主版本升級時的硬性圍籬 |
 | `x-show-when` | 條件可見性。形式 `{ field, equals \| notEquals \| in }`；`field` 必須是同層 sibling property，且該 property 不能同時出現在 `required` 中 |
-| `x-options-url` | `select` / `multi-select` / `combobox` widget 從這個 URL 抓取選項。回應 shape：`{ options: [{ value, label }] }` |
+| `x-options-url` | `select` / `multi-select` / `combobox` widget 從這個 URL 抓取選項。回應 shape：`{ options: [{ value, label }] }`。適用欄位見[動態選項][dynamic-options] |
+| `x-actions` | 頂層陣列。在表單上方顯示動作按鈕，見[動作按鈕][actions] |
 | `x-path-roots` | 限縮 `format: "path"` 欄位的允許根目錄。**只能縮小**硬編碼集合（`playground/lore/`、`playground/chapters/`、`playground/_plugins/<pluginName>/`），不能擴張。空交集會在載入時被拒絕 |
 | `x-previous-names` | 欄位重新命名遷移；`GET` 時以記憶體內方式把舊鍵值搬到新名稱，後續成功 `PUT` 才落盤 |
 | `x-legacy: true` | 頂層旗標。允許 `config.json` 內保留 schema 未描述的舊鍵，落盤時會被搬到頂層 `x-legacy: {...}` 命名空間。`x-legacy` 命名空間永不外洩給前端 |
 
+#### 動態選項
+
+`x-options-url` 在兩種欄位上有作用：
+
+- `type: "string"` 的欄位，且未宣告 `format: "path"`、`format: "color"` 或 `writeOnly: true`。
+- `type: "array"` 的欄位，此時要寫在 `items` 裡面。寫在陣列本身會被忽略，欄位顯示為自由輸入的標籤。
+
+其他欄位沿用自己的輸入元件，不會抓取選項。`number` 與 `integer` 欄位連 `enum` 也不會顯示成選單，需要選單時請改用 `type: "string"`，再由外掛轉換成數字。
+
+已儲存的值不在抓到的選項裡時，選單與多選清單仍會列出它，使用者可以改選或取消勾選。
+
+#### 動作按鈕
+
+`x-actions` 讓設定頁顯示按鈕，按下後由閱讀器呼叫外掛的路由，適合用來測試連線。它與 `properties` 同層：
+
+```json
+"settingsSchema": {
+  "type": "object",
+  "x-schema-version": 1,
+  "x-actions": [
+    {
+      "id": "test-connection",
+      "label": "測試連線",
+      "url": "/api/plugins/sd-webui-image-gen/test-connection",
+      "bodyFields": ["endpoint", "apiKey"],
+      "reloadOptionsOnSuccess": true
+    }
+  ],
+  "properties": {}
+}
+```
+
+| 欄位 | 說明 |
+|------|------|
+| `id` | **必填**。同一份 schema 內不可重複 |
+| `label` | **必填**。按鈕文字 |
+| `url` | **必填**。請求的路徑 |
+| `method` | HTTP 方法，預設為 `POST` |
+| `bodyFields` | 要送出的頂層設定欄位。閱讀器從表單讀取尚未儲存的值，組成 JSON 物件送出；省略時送出 `{}` |
+| `reloadOptionsOnSuccess` | 設為 `true` 時，動作成功後重新抓取所有 `x-options-url` 的選項 |
+
+`writeOnly` 欄位在使用者重新輸入之前沒有值，`bodyFields` 會送出空字串，路由應改用已儲存的設定。重新抓取選項時，伺服器端讀到的也是已儲存的設定，剛測試過的新網址要等儲存後才會影響選項。
+
+路由回應 `{ "ok": true }` 或 `{ "ok": false, "error": "原因" }`，閱讀器依 `ok` 顯示「✓ 連線成功」或「✗ 原因」，不看 HTTP 狀態碼。回應不是 JSON，或請求沒有送達時，顯示「✗ 網路錯誤，無法執行操作」。
+
 `writeOnly: true` 的欄位：`GET` 回應遮蔽為 `null`；`PUT` 收到 `null` 表示「保留現值」（短路在型別檢查之前），`""` 表示「清空」，其他值正常驗證後寫入。
 
 ## Settings 端點
@@ -150,5 +198,7 @@ Phase 1 內建 widget 集合（priority 高 → 低）：
 
 `enabled` 是內建的通用慣例：engine 會在 `getPromptVariables()` 與 `getDynamicVariables()` 中中央化跳過 disabled plugin 的提示詞與動態變數，並在 action-button API 過濾按鈕。Plugin 自身仍須在前端 hook 與後端 hook 中讀取設定並自行 no-op。`promptStripTags` 與 `displayStripTags` 不受 `enabled` 影響，這是刻意設計，使 plugin 停用後歷史章節中的標籤仍能被清除。
 
+[dynamic-options]: #動態選項
+[actions]: #動作按鈕
 [author-settings]: ../author/plugin-settings.md
 [skill]: overview.md#agent-skill
diff --git a/reader-src/src/components/PluginSettingsPage.vue b/reader-src/src/components/PluginSettingsPage.vue
index 0ea1485..7e0226c 100644
--- a/reader-src/src/components/PluginSettingsPage.vue
+++ b/reader-src/src/components/PluginSettingsPage.vue
@@ -133,12 +133,13 @@ async function loadSchema(): Promise<void> {
   }
 }
 
-async function loadSettings(): Promise<void> {
+/** Replaces the form with the saved settings. Returns why that failed, or `null`. */
+async function loadSettings(): Promise<string | null> {
   try {
     const res = await apiFetch(`/api/plugins/${pluginName}/settings`, {
       throwOnError: false,
     });
-    if (!res.ok) return;
+    if (!res.ok) return `HTTP ${res.status}`;
     const body = (await res.json()) as Record<string, unknown>;
     const lw = body["x-legacy-warnings"];
     legacyWarnings.value = Array.isArray(lw) ? (lw as ValidationError[]) : [];
@@ -148,8 +149,9 @@ async function loadSettings(): Promise<void> {
     discardValidation();
     settings.value = clone;
     originalSettings.value = JSON.parse(JSON.stringify(clone));
+    return null;
   } catch {
-    // keep defaults
+    return "網路錯誤";
   }
 }
 
@@ -187,7 +189,16 @@ async function loadAll(): Promise<void> {
   loading.value = true;
   errors.value = [];
   warnings.value = [];
-  await Promise.all([loadSchema(), loadSettings(), loadSchemaMeta(), loadDisplayName()]);
+  const [, failure] = await Promise.all([
+    loadSchema(),
+    loadSettings(),
+    loadSchemaMeta(),
+    loadDisplayName(),
+  ]);
+  // Without the saved values, saving the form would overwrite them with an empty one.
+  if (failure !== null && !generalError.value) {
+    generalError.value = `無法讀取已儲存的設定（${failure}）`;
+  }
   loading.value = false;
 }
 
@@ -211,9 +222,9 @@ function computeChangedPaths(): string[] {
 }
 
 /** A notification also reaches a user who has already left this page. */
-function notifySaveFailure(reason: string): void {
+function notifyFailure(title: string, reason: string): void {
   notify({
-    title: "儲存失敗",
+    title,
     body: `${pluginDisplayName.value || pluginName}：${reason}`,
     level: "error",
   });
@@ -254,14 +265,15 @@ async function save(): Promise<void> {
         settings: { ...sent },
       });
     } else {
-      notifySaveFailure(
+      notifyFailure(
+        "儲存失敗",
         errors.value.length > 0
           ? "部分欄位不符合規則"
           : payload.detail || payload.title || `HTTP ${res.status}`,
       );
     }
   } catch {
-    notifySaveFailure("網路錯誤，無法儲存設定");
+    notifyFailure("儲存失敗", "網路錯誤，無法儲存設定");
   } finally {
     saving.value = false;
   }
@@ -273,7 +285,10 @@ async function reset(): Promise<void> {
     if (!ok) return;
   }
   discardValidation();
-  await loadSettings();
+  const failure = await loadSettings();
+  if (failure !== null) {
+    notifyFailure("重設失敗", `無法讀取已儲存的設定（${failure}），表單仍保留目前的編輯`);
+  }
 }
 
 function cancel(): void {
diff --git a/reader-src/src/components/widgets/MultiSelectWidget.vue b/reader-src/src/components/widgets/MultiSelectWidget.vue
index 4a38d84..e609316 100644
--- a/reader-src/src/components/widgets/MultiSelectWidget.vue
+++ b/reader-src/src/components/widgets/MultiSelectWidget.vue
@@ -2,7 +2,7 @@
 import { computed } from "vue";
 import type { WidgetProps } from "./types";
 import WidgetErrors from "./WidgetErrors.vue";
-import { useFieldOptions } from "./useFieldOptions";
+import { useFieldOptions, withSelected } from "./useFieldOptions";
 
 const props = defineProps<WidgetProps>();
 const emit = defineEmits<(e: "update:modelValue", value: string[]) => void>();
@@ -19,6 +19,7 @@ const value = computed<string[]>(() => {
   if (Array.isArray(v)) return v.map((x) => String(x));
   return [];
 });
+const shownOptions = computed(() => withSelected(options.value, value.value));
 
 function toggle(opt: string): void {
   const set = new Set(value.value);
@@ -38,7 +39,7 @@ const inputId = computed(() => `f-${props.path || "root"}`);
   <div :id="inputId" class="widget multi-select-widget" role="group">
     <p v-if="fetchError" class="widget-fetch-error">{{ fetchError }}（已使用預設選項）</p>
     <div class="ms-options">
-      <label v-for="opt in options" :key="opt.value" class="ms-option">
+      <label v-for="opt in shownOptions" :key="opt.value" class="ms-option">
         <input
           type="checkbox"
           :checked="isSelected(opt.value)"
diff --git a/reader-src/src/components/widgets/SelectWidget.vue b/reader-src/src/components/widgets/SelectWidget.vue
index e0d5f8f..1de6235 100644
--- a/reader-src/src/components/widgets/SelectWidget.vue
+++ b/reader-src/src/components/widgets/SelectWidget.vue
@@ -2,7 +2,7 @@
 import { computed } from "vue";
 import type { WidgetProps } from "./types";
 import WidgetErrors from "./WidgetErrors.vue";
-import { useFieldOptions } from "./useFieldOptions";
+import { useFieldOptions, withSelected } from "./useFieldOptions";
 
 const props = defineProps<WidgetProps>();
 const emit = defineEmits<(e: "update:modelValue", value: string) => void>();
@@ -17,6 +17,9 @@ const value = computed(() => {
   }
   return typeof v === "string" ? v : String(v);
 });
+const shownOptions = computed(() =>
+  withSelected(options.value, value.value === "" ? [] : [value.value]),
+);
 
 function onChange(ev: Event): void {
   emit("update:modelValue", (ev.target as HTMLSelectElement).value);
@@ -30,7 +33,7 @@ const inputId = computed(() => `f-${props.path || "root"}`);
     <p v-if="fetchError" class="widget-fetch-error">{{ fetchError }}（已使用預設選項）</p>
     <select :id="inputId" class="field-input" :value="value" @change="onChange">
       <option value="" disabled>— 請選擇 —</option>
-      <option v-for="opt in options" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
+      <option v-for="opt in shownOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
     </select>
     <WidgetErrors :errors="errors" :path="path" />
   </div>
diff --git a/reader-src/src/components/widgets/useFieldOptions.ts b/reader-src/src/components/widgets/useFieldOptions.ts
index 261b770..0208c78 100644
--- a/reader-src/src/components/widgets/useFieldOptions.ts
+++ b/reader-src/src/components/widgets/useFieldOptions.ts
@@ -27,6 +27,15 @@ function enumOptions(schema: JsonSchema): ResolvedOption[] {
   return raw.map((v) => ({ value: String(v), label: String(v) }));
 }
 
+/**
+ * Adds the selected values that no option offers, so that the user sees and
+ * can remove them.
+ */
+export function withSelected(options: ResolvedOption[], selected: string[]): ResolvedOption[] {
+  const missing = selected.filter((value) => !options.some((option) => option.value === value));
+  return [...options, ...missing.map((value) => ({ value, label: value }))];
+}
+
 export function useFieldOptions(schema: JsonSchema): OptionResolverState {
   const options = ref<ResolvedOption[]>(enumOptions(schema));
   const loading = ref(false);
````
