# Design

## Context

- `save()` in `reader-src/src/components/PluginSettingsPage.vue` stored a failure in `generalError`. The template shows either `generalError` or the form, so the form disappeared until the next reload. After the page is left, nothing shows `generalError`.
- `reset()` loads the settings again but left `validateTimer` running and accepted the answer to a request that was already sent.
- `reloadOptionsOnSuccess` was read by the page until the form was rebuilt with widgets (commit `b952a81`). The type still contains it and no code reads it. The `sd-webui-image-gen` plugin sets it. Each widget fetched its `x-options-url` only when it was mounted, in `widgets/useFieldOptions.ts`.
- The tags widget keeps a text that is not yet confirmed with Enter to itself. The page does not know it.
- `notify()` from `useNotification()` shows a toast from `App.vue`, independent of the page.
- `theme.css` declares none of `--bg-warning`, `--border-warning`, `--text-warning`, the same names for `info` and `error`, and `--font-monospace`. Every use had a fallback, which was therefore always the visible value.
- `theme-system` listed rules for single components, among them a dropdown that no longer exists, and asked for a table by hand.

## Goals / Non-Goals

**Goals:** no edit and no failure gets lost on this page; the rule for custom properties is checked by a test.

**Non-Goals:**

- New theme properties for error, warning and information colours. No theme in the repository declares them and nothing documents them. A theme of a user that declares one of the ten names loses its effect.
- Appearance, layout or texts of the page beyond the error notification.
- The error page when loading the settings fails. There is no form to keep in that case.
- The appearance of the widgets, and `useNotification()`.

## Decisions

**A notification instead of a message in the page.** It is the existing way to report a success of the same request, and it reaches a user who has left. Errors of single fields still appear at the fields.

**A counter in the form context makes the widgets fetch again.** `useFieldOptions()`, which all widgets with options share, watches `optionsRevision` of the context and repeats its request. This also reaches nested fields. A new `:key` that mounts the fields again was planned first and rejected: it would drop a tag that is typed but not yet confirmed, and take the focus away from a field in which the user types while the action runs. An answer that a newer request has overtaken is ignored, and a failed request shows the options of the `enum` again, as at the start.

**A reset discards twice.** The form stays editable while the saved settings load. `reset()` therefore discards the validation at once, and `loadSettings()` does it again when the loaded values replace the edits.

**Literals for the colours.** They are the values that were visible before.

**The test reads files.** `import.meta.glob` with `?raw` returns empty text for CSS in Vitest, so the test uses `node:fs` with paths relative to `reader-src/`.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
index 4e48625..04eab3b 100644
--- a/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
+++ b/reader-src/src/components/__tests__/PluginSettingsPage.test.ts
@@ -274,6 +274,173 @@ describe("PluginSettingsPage", () => {
     expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
   });
 
+  it.each([
+    [true, true, 2],
+    [true, false, 1],
+    [false, true, 1],
+  ])(
+    "after an action with ok=%s and reload=%s has fetched the options %i time(s)",
+    async (ok, reloadOptionsOnSuccess, times) => {
+      installFetch({
+        schema: {
+          type: "object",
+          "x-actions": [{ id: "test", label: "Test", url: "/api/test", reloadOptionsOnSuccess }],
+          properties: {
+            nested: {
+              type: "object",
+              properties: { model: { type: "string", "x-options-url": "/api/options" } },
+            },
+            hosts: { type: "array", items: { type: "string" } },
+          },
+        },
+        settings: { nested: { model: "saved" }, hosts: [] },
+      });
+      const inner = globalThis.fetch;
+      let optionRequests = 0;
+      vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
+        if (url === "/api/test") return Promise.resolve(makeResponse(200, { ok }));
+        if (url !== "/api/options") return inner(url, init);
+        optionRequests++;
+        const value = `option-${optionRequests}`;
+        return Promise.resolve(makeResponse(200, { options: [{ value, label: value }] }));
+      });
+      const wrapper = mount(PluginSettingsPage);
+      await flushPromises();
+      expect(optionRequests).toBe(1);
+      await wrapper.find(".combobox-widget input").setValue("edited");
+      await wrapper.find(".tag-input").setValue("half-typed");
+      await wrapper.find(".action-item button").trigger("click");
+      await flushPromises();
+      expect(optionRequests).toBe(times);
+      expect(wrapper.find("datalist option").attributes("value")).toBe(`option-${times}`);
+      const value = (selector: string) =>
+        (wrapper.find(selector).element as HTMLInputElement).value;
+      expect(value(".combobox-widget input")).toBe("edited");
+      expect(value(".tag-input")).toBe("half-typed");
+    },
+  );
+
+  it("drops a validation that is still open when the user resets the form", async () => {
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
+    vi.stubGlobal("confirm", () => true);
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    const input = () => wrapper.find("input[type='text']");
+    const reset = () =>
+      wrapper
+        .findAll("button")
+        .find((button) => button.text().includes("重設"))!
+        .trigger("click");
+    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+    try {
+      await input().setValue("sent");
+      vi.runAllTimers();
+      await input().setValue("waiting");
+      await reset();
+      expect(vi.getTimerCount()).toBe(0);
+    } finally {
+      vi.useRealTimers();
+    }
+    expect(answers).toHaveLength(1);
+    const error = { path: "greeting", keyword: "type", message: "x", params: {} };
+    answers[0]!(makeResponse(200, { errors: [error], warnings: [] }));
+    await flushPromises();
+    expect((input().element as HTMLInputElement).value).toBe("hi");
+    expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
+  });
+
+  it("drops an edit made while the reset loads, and its validation", async () => {
+    installFetch({
+      schema: { type: "object", properties: { greeting: { type: "string" } } },
+      settings: { greeting: "hi" },
+    });
+    const inner = globalThis.fetch;
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    let finishLoading = (): void => {};
+    const answers: Array<(response: Response) => void> = [];
+    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
+      url.endsWith("/settings/validate")
+        ? new Promise<Response>((resolve) => answers.push(resolve))
+        : new Promise<Response>((resolve) => (finishLoading = () => resolve(inner(url, init)))),
+    );
+    await wrapper
+      .findAll("button")
+      .find((button) => button.text().includes("重設"))!
+      .trigger("click");
+    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+    try {
+      await wrapper.find("input[type='text']").setValue("typed too early");
+      vi.runAllTimers();
+    } finally {
+      vi.useRealTimers();
+    }
+    expect(answers).toHaveLength(1);
+    finishLoading();
+    await flushPromises();
+    const error = { path: "greeting", keyword: "type", message: "x", params: {} };
+    answers[0]!(makeResponse(200, { errors: [error], warnings: [] }));
+    await flushPromises();
+    const input = wrapper.find("input[type='text']");
+    expect((input.element as HTMLInputElement).value).toBe("hi");
+    expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
+  });
+
+  it.each([
+    ["server", { status: 500, body: { detail: "disk full" } }, "disk full"],
+    ["schema", { status: 400, body: { errors: [{ path: "greeting", keyword: "type" }] } }, ""],
+  ])("reports a failed save (%s) and keeps the edits", async (_kind, put, reason) => {
+    installFetch({
+      schema: { type: "object", properties: { greeting: { type: "string" } } },
+      settings: { greeting: "hi" },
+      put,
+    });
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    await wrapper.find("input[type='text']").setValue("changed");
+    await wrapper.find("form").trigger("submit");
+    await flushPromises();
+    expect(notifyMock).toHaveBeenCalledTimes(1);
+    const notification = notifyMock.mock.calls[0]![0];
+    expect(notification.level).toBe("error");
+    expect(notification.body).toContain("示範外掛");
+    expect(notification.body).toContain(reason);
+    const input = wrapper.find("input[type='text']");
+    expect((input.element as HTMLInputElement).value).toBe("changed");
+  });
+
+  it("reports a save that fails after the user has left the page", async () => {
+    installFetch({
+      schema: { type: "object", properties: { greeting: { type: "string" } } },
+      settings: { greeting: "hi" },
+    });
+    const inner = globalThis.fetch;
+    let fail = (_reason: Error): void => {};
+    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
+      init?.method === "PUT"
+        ? new Promise<Response>((_resolve, reject) => (fail = reject))
+        : inner(url, init),
+    );
+    const wrapper = mount(PluginSettingsPage);
+    await flushPromises();
+    await wrapper.find("form").trigger("submit");
+    wrapper.unmount();
+    expect(notifyMock).not.toHaveBeenCalled();
+    fail(new TypeError("offline"));
+    await flushPromises();
+    expect(notifyMock).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
+  });
+
   it("renders displayName from /api/plugins in heading and toast (uses slug for API URLs)", async () => {
     const { putCalls } = installFetch({
       schema: {
diff --git a/reader-src/src/components/__tests__/widgets/_mount-widget.ts b/reader-src/src/components/__tests__/widgets/_mount-widget.ts
index 2d44c8b..3e45d6e 100644
--- a/reader-src/src/components/__tests__/widgets/_mount-widget.ts
+++ b/reader-src/src/components/__tests__/widgets/_mount-widget.ts
@@ -31,6 +31,7 @@ export function mountWidget(
 ): {
   wrapper: VueWrapper;
   emitted: () => unknown[][] | undefined;
+  context: FormContextValue;
 } {
   const registry = createDefaultWidgetRegistry();
   const ctx: FormContextValue = reactive({
@@ -43,6 +44,7 @@ export function mountWidget(
     },
     basePath: "",
     rootModel: opts.rootModel ?? {},
+    optionsRevision: 0,
   }) as unknown as FormContextValue;
 
   const Host = defineComponent({
@@ -64,5 +66,5 @@ export function mountWidget(
     props: { modelValue: opts.modelValue },
     global: { provide: { [FormContextKey as symbol]: ctx } },
   });
-  return { wrapper, emitted: () => wrapper.emitted("update:modelValue") };
+  return { wrapper, emitted: () => wrapper.emitted("update:modelValue"), context: ctx };
 }
diff --git a/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts b/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts
index 734e317..34336dc 100644
--- a/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts
+++ b/reader-src/src/components/__tests__/widgets/dynamic-widgets.test.ts
@@ -77,6 +77,38 @@ describe("SelectWidget", () => {
       vi.unstubAllGlobals();
     }
   });
+
+  it("fetches again on a new options revision and ignores the overtaken answer", async () => {
+    const answers: Array<(response: Response) => void> = [];
+    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => answers.push(resolve)));
+    const answer = async (index: number, status: number, value: string) => {
+      answers[index]!(new Response(JSON.stringify({ options: [{ value }] }), { status }));
+      await flushPromises();
+    };
+    try {
+      const { wrapper, context } = mountWidget(SelectWidget, {
+        schema: { type: "string", enum: ["fallback"], "x-options-url": "/api/x" },
+        modelValue: "",
+      });
+      const values = () => wrapper.findAll("option").map((option) => option.attributes("value"));
+      context.optionsRevision++;
+      await flushPromises();
+      expect(answers).toHaveLength(2);
+      await answer(1, 200, "new");
+      await answer(0, 200, "old");
+      expect(values()).toContain("new");
+      expect(values()).not.toContain("old");
+
+      context.optionsRevision++;
+      await flushPromises();
+      await answer(2, 500, "");
+      expect(wrapper.find(".widget-fetch-error").exists()).toBe(true);
+      expect(values()).toContain("fallback");
+      expect(values()).not.toContain("new");
+    } finally {
+      vi.unstubAllGlobals();
+    }
+  });
 });
 
 describe("MultiSelectWidget", () => {
diff --git a/reader-src/src/styles/__tests__/theme-properties.test.ts b/reader-src/src/styles/__tests__/theme-properties.test.ts
new file mode 100644
index 0000000..b7c6200
--- /dev/null
+++ b/reader-src/src/styles/__tests__/theme-properties.test.ts
@@ -0,0 +1,27 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import { readdirSync, readFileSync } from "node:fs";
+
+/**
+ * Names of the custom properties that `source` sets, in CSS or in a style object. The class
+ * `tag--active` in the selector `.tag--active:hover` is none.
+ */
+function declared(source: string): string[] {
+  return [...source.matchAll(/(?<![\w-])(--[\w-]+)"?\s*:/g)].map((match) => match[1]!);
+}
+
+it("styles use only custom properties that the theme or the same file declares", () => {
+  const themeNames = declared(readFileSync("src/styles/theme.css", "utf8"));
+  const files = readdirSync("src", { recursive: true, encoding: "utf8" });
+  const unknown = files
+    .filter((file) => /\.(vue|css)$/.test(file))
+    .flatMap((file) => {
+      const source = readFileSync(`src/${file}`, "utf8");
+      const known = new Set([...themeNames, ...declared(source)]);
+      return [...source.matchAll(/var\(\s*(--[\w-]+)/g)]
+        .filter((match) => !known.has(match[1]!))
+        .map((match) => `${file}: ${match[1]}`);
+    });
+  expect(themeNames).not.toEqual([]);
+  expect(unknown).toEqual([]);
+});
````

### Patch: reader

````diff
diff --git a/reader-src/src/components/PluginSettingsPage.vue b/reader-src/src/components/PluginSettingsPage.vue
index 09d275d..0ea1485 100644
--- a/reader-src/src/components/PluginSettingsPage.vue
+++ b/reader-src/src/components/PluginSettingsPage.vue
@@ -71,6 +71,7 @@ const formContext = reactive({
   schemaMeta: schemaMeta.value,
   basePath: "",
   rootModel: settings.value as Record<string, unknown>,
+  optionsRevision: 0,
 }) as unknown as FormContextValue;
 provide(FormContextKey, formContext);
 
@@ -143,6 +144,8 @@ async function loadSettings(): Promise<void> {
     legacyWarnings.value = Array.isArray(lw) ? (lw as ValidationError[]) : [];
     const clone: Record<string, unknown> = { ...body };
     delete clone["x-legacy-warnings"];
+    // These values replace every edit, also one made while they were loading.
+    discardValidation();
     settings.value = clone;
     originalSettings.value = JSON.parse(JSON.stringify(clone));
   } catch {
@@ -207,9 +210,17 @@ function computeChangedPaths(): string[] {
   return filtered;
 }
 
+/** A notification also reaches a user who has already left this page. */
+function notifySaveFailure(reason: string): void {
+  notify({
+    title: "儲存失敗",
+    body: `${pluginDisplayName.value || pluginName}：${reason}`,
+    level: "error",
+  });
+}
+
 async function save(): Promise<void> {
   saving.value = true;
-  generalError.value = "";
   try {
     // The form stays editable while the request runs, so keep what was sent.
     const sent = JSON.parse(JSON.stringify(settings.value)) as Record<string, unknown>;
@@ -243,13 +254,14 @@ async function save(): Promise<void> {
         settings: { ...sent },
       });
     } else {
-      // Only fall back to a generic message when no structured errors arrived.
-      if (errors.value.length === 0) {
-        generalError.value = payload.detail || payload.title || `儲存失敗 (${res.status})`;
-      }
+      notifySaveFailure(
+        errors.value.length > 0
+          ? "部分欄位不符合規則"
+          : payload.detail || payload.title || `HTTP ${res.status}`,
+      );
     }
   } catch {
-    generalError.value = "網路錯誤，無法儲存設定";
+    notifySaveFailure("網路錯誤，無法儲存設定");
   } finally {
     saving.value = false;
   }
@@ -260,8 +272,7 @@ async function reset(): Promise<void> {
     const ok = globalThis.confirm("確定要捨棄目前的編輯，重新讀取已儲存的設定嗎？");
     if (!ok) return;
   }
-  errors.value = [];
-  warnings.value = [];
+  discardValidation();
   await loadSettings();
 }
 
@@ -275,6 +286,7 @@ function cancel(): void {
 
 // Debounced live validation
 let validateTimer: ReturnType<typeof setTimeout> | null = null;
+let validateRun = 0;
 function scheduleValidate(): void {
   if (validateTimer !== null) clearTimeout(validateTimer);
   validateTimer = setTimeout(() => {
@@ -282,11 +294,19 @@ function scheduleValidate(): void {
   }, 300);
 }
 
-onBeforeUnmount(() => {
+/**
+ * Drops the shown result of a validation, one that waits for its delay, and the answer to one
+ * already sent.
+ */
+function discardValidation(): void {
   if (validateTimer !== null) clearTimeout(validateTimer);
-});
+  validateRun++;
+  errors.value = [];
+  warnings.value = [];
+}
+
+onBeforeUnmount(discardValidation);
 
-let validateRun = 0;
 async function runValidate(): Promise<void> {
   if (!schema.value) return;
   const run = ++validateRun;
@@ -332,6 +352,7 @@ async function executeAction(action: SchemaAction): Promise<void> {
     });
     const data = (await res.json()) as { ok: boolean; error?: string };
     actionResult.value = { ...actionResult.value, [action.id]: data };
+    if (data.ok && action.reloadOptionsOnSuccess) formContext.optionsRevision++;
   } catch {
     actionResult.value = {
       ...actionResult.value,
@@ -491,21 +512,21 @@ onMounted(() => {
 }
 
 .legacy-warnings-banner {
-  background: var(--bg-warning, #fff7ed);
-  border: 1px solid var(--border-warning, #f59e0b);
-  color: var(--text-warning, #92400e);
+  background: #fff7ed;
+  border: 1px solid #f59e0b;
+  color: #92400e;
 }
 
 .warnings-banner {
-  background: var(--bg-info, #f0f9ff);
-  border: 1px solid var(--border-info, #38bdf8);
-  color: var(--text-info, #075985);
+  background: #f0f9ff;
+  border: 1px solid #38bdf8;
+  color: #075985;
 }
 
 .errors-banner {
-  background: var(--bg-error, #fef2f2);
-  border: 1px solid var(--border-error, #ef4444);
-  color: var(--text-error, #991b1b);
+  background: #fef2f2;
+  border: 1px solid #ef4444;
+  color: #991b1b;
 }
 
 .banner-title {
diff --git a/reader-src/src/components/TemplateEditorPage.vue b/reader-src/src/components/TemplateEditorPage.vue
index 6976ded..2557efd 100644
--- a/reader-src/src/components/TemplateEditorPage.vue
+++ b/reader-src/src/components/TemplateEditorPage.vue
@@ -588,7 +588,7 @@ watch([series, story], async () => {
   display: flex;
   gap: 8px;
   align-items: center;
-  font-family: var(--font-monospace, monospace);
+  font-family: monospace;
   font-size: 0.85rem;
   color: var(--text-label);
 }
@@ -743,7 +743,7 @@ watch([series, story], async () => {
 }
 
 .diag-loc {
-  font-family: var(--font-monospace, monospace);
+  font-family: monospace;
   color: var(--text-quote);
   min-width: 56px;
 }
@@ -805,7 +805,7 @@ watch([series, story], async () => {
   border: 1px solid var(--btn-border);
   border-radius: 3px;
   background: var(--btn-bg);
-  font-family: var(--font-monospace, monospace);
+  font-family: monospace;
   font-size: 0.8rem;
   padding: 6px;
   resize: vertical;
@@ -850,7 +850,7 @@ watch([series, story], async () => {
 .preview-msg-header {
   padding: 4px 10px;
   border-bottom: 1px solid var(--border-color);
-  font-family: var(--font-monospace, monospace);
+  font-family: monospace;
   font-size: 0.75rem;
   color: var(--text-label);
 }
@@ -861,7 +861,7 @@ watch([series, story], async () => {
   padding: 8px 10px;
   white-space: pre-wrap;
   word-break: break-word;
-  font-family: var(--font-monospace, monospace);
+  font-family: monospace;
   font-size: 0.8rem;
 }
 
@@ -914,7 +914,7 @@ watch([series, story], async () => {
   border: 1px solid var(--border-color);
   border-radius: 4px;
   padding: 8px;
-  font-family: var(--font-monospace, monospace);
+  font-family: monospace;
   font-size: 0.8rem;
   white-space: pre;
 }
diff --git a/reader-src/src/components/VentoCodeEditor.vue b/reader-src/src/components/VentoCodeEditor.vue
index ce98741..afb6b7c 100644
--- a/reader-src/src/components/VentoCodeEditor.vue
+++ b/reader-src/src/components/VentoCodeEditor.vue
@@ -375,7 +375,7 @@ defineExpose({
 .cm-vento-host :deep(.cm-editor) {
   flex: 1;
   min-height: 0;
-  font-family: var(--font-monospace, monospace);
+  font-family: monospace;
   font-size: 0.9rem;
 }
 
diff --git a/reader-src/src/components/widgets/useFieldOptions.ts b/reader-src/src/components/widgets/useFieldOptions.ts
index e5a6ad8..261b770 100644
--- a/reader-src/src/components/widgets/useFieldOptions.ts
+++ b/reader-src/src/components/widgets/useFieldOptions.ts
@@ -1,12 +1,13 @@
 // Shared composable for resolving widget options:
-// - prefers `x-options-url` (fetched once on mount via apiFetch with auth header)
+// - prefers `x-options-url` (fetched via apiFetch with auth header, on mount and again when the
+//   `optionsRevision` of the form context changes)
 // - falls back to `enum` on failure or when no URL
 //
 // Returns reactive { options, loading, fetchError }.
 
-import { onMounted, ref } from "vue";
+import { inject, onMounted, ref, watch } from "vue";
 import type { Ref } from "vue";
-import type { JsonSchema } from "@/lib/widget-registry";
+import { FormContextKey, type JsonSchema } from "@/lib/widget-registry";
 import { apiFetch } from "@/lib/api";
 
 export interface ResolvedOption {
@@ -33,12 +34,16 @@ export function useFieldOptions(schema: JsonSchema): OptionResolverState {
 
   const url = schema["x-options-url"];
   if (typeof url === "string" && url.length > 0) {
-    onMounted(async () => {
+    let latest = 0;
+    const load = async (): Promise<void> => {
+      const run = ++latest;
       loading.value = true;
+      let list = enumOptions(schema);
+      let error: string | null = null;
       try {
         const res = await apiFetch(url, { throwOnError: false });
         if (!res.ok) {
-          fetchError.value = `載入選項失敗（${res.status}）`;
+          error = `載入選項失敗（${res.status}）`;
           return;
         }
         const data: unknown = await res.json();
@@ -47,7 +52,7 @@ export function useFieldOptions(schema: JsonSchema): OptionResolverState {
           typeof data === "object" &&
           Array.isArray((data as { options?: unknown }).options)
         ) {
-          const list = (data as { options: unknown[] }).options
+          list = (data as { options: unknown[] }).options
             .map((item) => {
               if (item && typeof item === "object") {
                 const o = item as Record<string, unknown>;
@@ -61,22 +66,29 @@ export function useFieldOptions(schema: JsonSchema): OptionResolverState {
               return null;
             })
             .filter((x): x is ResolvedOption => x !== null);
-          options.value = list;
         } else if (Array.isArray(data)) {
           // Tolerate older `string[]` shape from existing endpoints.
-          options.value = (data as unknown[]).map((v) => ({
+          list = (data as unknown[]).map((v) => ({
             value: String(v),
             label: String(v),
           }));
         } else {
-          fetchError.value = "選項格式無效";
+          error = "選項格式無效";
         }
       } catch (err) {
-        fetchError.value = err instanceof Error ? err.message : "網路錯誤";
+        error = err instanceof Error ? err.message : "網路錯誤";
       } finally {
-        loading.value = false;
+        // Skip an answer that a newer request has overtaken.
+        if (run === latest) {
+          options.value = list;
+          fetchError.value = error;
+          loading.value = false;
+        }
       }
-    });
+    };
+    onMounted(load);
+    const context = inject(FormContextKey, null);
+    watch(() => context?.optionsRevision, load);
   }
 
   return { options, loading, fetchError };
diff --git a/reader-src/src/lib/widget-registry.ts b/reader-src/src/lib/widget-registry.ts
index a46de15..4200178 100644
--- a/reader-src/src/lib/widget-registry.ts
+++ b/reader-src/src/lib/widget-registry.ts
@@ -41,6 +41,8 @@ export interface FormContextValue {
   schemaMeta: SchemaMeta | null;
   basePath: string;
   rootModel: Record<string, unknown>;
+  /** A new value makes the widgets fetch the options of their `x-options-url` again. */
+  optionsRevision: number;
 }
 
 export const FormContextKey: InjectionKey<FormContextValue> = Symbol("HeartReverie:FormContext");
````


## Human review

A person reviews the wording of the notification; no test checks it: title "儲存失敗", body "<displayName>：<reason>", with the reasons "部分欄位不符合規則", "網路錯誤，無法儲存設定" or the detail that the server sends.

## Risks / Trade-offs

- [The options of a select can change while its list is open] → it happens only after the user has clicked the button of an action.
