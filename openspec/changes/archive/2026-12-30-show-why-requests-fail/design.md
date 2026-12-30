# Design

## Context

- `chat:error` carries `detail`, and a refused HTTP request carries it in its Problem Details body. The texts come from `ChatError` in `writer/lib/` and are English. When the provider refuses a request, they contain up to 2,000 characters of its answer. The message of an error in the middle of a stream is passed on in full.
- `useChatApi.ts` sets 「發送失敗」, 「重送失敗」 or 「續寫失敗」 in six places, three for the WebSocket and three for HTTP, and drops `detail`. A plugin action already shows it.
- The spec of `continueLastChapter` forbids the raw `detail`. Nothing depends on that: the user of the reader is the owner of the server, and the same text appears for plugin actions.
- `save()` in `usePromptEditor.ts` throws the `ApiError` and keeps the edits. `handleSave()` in `PromptEditor.vue` only logs it.
- `resetTemplate()` ignores the result of `DELETE /api/template` and loads the template again. The route answers `{ ok: true }` when there is no custom template, so a refusal is a real error.

## Goals / Non-Goals

**Goals:** the user learns why a request failed, at the place where the request was started.

**Non-Goals:**

- Translating the reasons. They stay as the server sends them, like in every other place of the reader.
- The messages 「連線中斷」 and 「請求逾時」, and errors without an answer of the server. There is no reason to show.
- `loadTemplate()` in the prompt editor, and the template editor, which shows its errors already.

## Decisions

**All three requests, not only resending.** They share the ref `errorMessage` and the line in `ChatInput.vue`. A reason for one of them only would be hard to explain.

**No reason next to a template card.** The card shows more than `detail`, which is only "Template rendering error" there.

**A banner instead of a notification in the prompt editor.** The page has a style for errors above the text, and the message must not disappear while the user corrects the template. The next save or reset removes it, and the user can close it.

**Reset throws.** `resetTemplate()` rejects when the server refuses, and then neither loads nor changes anything. `PromptEditor.vue` is its only caller.

**Additions to the patches.** The implementation differs from the patches below in these points:

- A click on Stop while the body of an error response is being read is still an abort and shows no message.
- The test of the refused reset answers `GET /api/template` with another template, so it notices a reload.
- Tests check that markup in a reason creates no elements, and that a body that is not JSON leaves only the message.

## Risks / Trade-offs

- [The answer of a provider contains something that the user does not want on the screen] → The server adds no key of its own, and the log contains the same text. The reader shows it as plain text only, and a long one scrolls.

## Human review

A person reviews these points in the running reader; no requirement covers them:

- The texts 「儲存失敗，修改內容仍保留在編輯器中」 and 「無法回復預設範本」, and that a reason in English after them is understandable.
- The line in the chat input with a short text and with one of 1,500 characters, on a wide and on a narrow screen: the buttons keep their size and place.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PromptEditor.test.ts b/reader-src/src/components/__tests__/PromptEditor.test.ts
index 21d7922..23b0993 100644
--- a/reader-src/src/components/__tests__/PromptEditor.test.ts
+++ b/reader-src/src/components/__tests__/PromptEditor.test.ts
@@ -16,6 +16,7 @@
 import { computed, ref } from "vue";
 import { flushPromises, mount } from "@vue/test-utils";
 import PromptEditor from "@/components/PromptEditor.vue";
+import { ApiError } from "@/lib/api";
 import type { MessageCard } from "@/types";
 
 const cards = ref<MessageCard[]>([]);
@@ -245,15 +246,37 @@ describe("PromptEditor — save & reset", () => {
     expect(w.emitted("saved")).toHaveLength(1);
   });
 
-  it("does not emit saved when save() rejects", async () => {
+  it("shows why a save failed until the next save", async () => {
     isDirty.value = true;
-    saveMock.mockRejectedValueOnce(new Error("boom"));
-    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
+    saveMock.mockRejectedValueOnce(
+      new ApiError("unsafe template", 422, undefined, undefined, { expressions: ["{{ set x }}"] }),
+    );
     const w = mount(PromptEditor);
     await w.find(".toolbar-btn--save").trigger("click");
     await flushPromises();
     expect(w.emitted("saved")).toBeUndefined();
-    errSpy.mockRestore();
+    const alert = w.find('[role="alert"]');
+    expect(alert.text()).toContain("unsafe template");
+    expect(alert.text()).toContain("{{ set x }}");
+
+    await w.find(".toolbar-btn--save").trigger("click");
+    await flushPromises();
+    expect(w.emitted("saved")).toHaveLength(1);
+    expect(w.find('[role="alert"]').exists()).toBe(false);
+  });
+
+  it("shows why a reset failed, and the message can be closed", async () => {
+    isCustom.value = true;
+    resetTemplateMock.mockRejectedValueOnce(new Error("no permission"));
+    const w = mount(PromptEditor);
+    await w
+      .findAll("button")
+      .find((b) => b.text().includes("回復預設"))!
+      .trigger("click");
+    await flushPromises();
+    expect(w.find('[role="alert"]').text()).toContain("no permission");
+    await w.find(".banner-dismiss").trigger("click");
+    expect(w.find('[role="alert"]').exists()).toBe(false);
   });
 
   it("reset button is enabled when isCustom; clicking calls resetTemplate", async () => {
diff --git a/reader-src/src/composables/__tests__/useChatApi-continue.test.ts b/reader-src/src/composables/__tests__/useChatApi-continue.test.ts
index f8b34be..30cd71a 100644
--- a/reader-src/src/composables/__tests__/useChatApi-continue.test.ts
+++ b/reader-src/src/composables/__tests__/useChatApi-continue.test.ts
@@ -71,7 +71,7 @@ describe("useChatApi.continueLastChapter", () => {
     const api = await getChatApi();
     const result = await api.continueLastChapter("s", "t");
     expect(result).toBe(false);
-    expect(api.errorMessage.value).toBe("續寫失敗");
+    expect(api.errorMessage.value).toContain("nothing to continue");
   });
 
   it("HTTP path: toggles isLoading", async () => {
@@ -172,6 +172,6 @@ describe("useChatApi.continueLastChapter", () => {
     });
     const result = await promise;
     expect(result).toBe(false);
-    expect(api.errorMessage.value).toBe("續寫失敗");
+    expect(api.errorMessage.value).toContain("boom");
   });
 });
diff --git a/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts b/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
index 452d72a..fdb1795 100644
--- a/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
+++ b/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
@@ -191,6 +191,38 @@ describe("useChatApi additional coverage", () => {
     expect(api.errorMessage.value).toBe("重送失敗");
   });
 
+  describe("reason of a failure", () => {
+    const requests = {
+      sendMessage: ["s", "t", "m"],
+      resendMessage: ["s", "t", "m"],
+      continueLastChapter: ["s", "t"],
+    } as const;
+    const names = Object.keys(requests) as (keyof typeof requests)[];
+    const request = (api: Awaited<ReturnType<typeof getApi>>, name: keyof typeof requests) =>
+      (api[name] as (...args: string[]) => Promise<boolean>)(...requests[name]);
+
+    it.each(names)("%s shows the detail of the WebSocket message", async (name) => {
+      wsConnected.value = true;
+      wsAuthenticated.value = true;
+      const api = await getApi();
+      const pending = request(api, name);
+      const { id } = wsSend.mock.calls[0]![0] as { id: string };
+      wsHandlers["chat:error"]?.({ id, detail: "the reason" });
+      expect(await pending).toBe(false);
+      expect(api.errorMessage.value).toMatch(/.+：the reason$/);
+    });
+
+    it.each(names)("%s shows the detail of the HTTP response", async (name) => {
+      vi.stubGlobal(
+        "fetch",
+        vi.fn(() => Promise.resolve(Response.json({ detail: "the reason" }, { status: 422 }))),
+      );
+      const api = await getApi();
+      expect(await request(api, name)).toBe(false);
+      expect(api.errorMessage.value).toMatch(/.+：the reason$/);
+    });
+  });
+
   describe("template errors", () => {
     const requests = {
       sendMessage: ["s", "t", "m"],
diff --git a/reader-src/src/composables/__tests__/usePromptEditor.test.ts b/reader-src/src/composables/__tests__/usePromptEditor.test.ts
index c940c10..51ecb8f 100644
--- a/reader-src/src/composables/__tests__/usePromptEditor.test.ts
+++ b/reader-src/src/composables/__tests__/usePromptEditor.test.ts
@@ -552,6 +552,22 @@ describe("usePromptEditor — misc", () => {
     ).toBe(true);
   });
 
+  it("keeps the edits when the server refuses the save or the reset", async () => {
+    makeFetch({ content: PARSEABLE });
+    const e = await freshEditor();
+    await e.loadTemplate();
+    e.cards.value[1]!.body = "my edit";
+    vi.stubGlobal(
+      "fetch",
+      vi.fn(() => Promise.resolve(Response.json({ detail: "refused" }, { status: 403 }))),
+    );
+    await expect(e.save()).rejects.toThrow("refused");
+    await expect(e.resetTemplate()).rejects.toThrow("refused");
+    expect(e.cards.value[1]!.body).toBe("my edit");
+    expect(e.isDirty.value).toBe(true);
+    expect(e.isSaving.value).toBe(false);
+  });
+
   it("loadParameters re-fetches when story context changes", async () => {
     const fetchMock = makeFetch({ content: PARSEABLE });
     await freshEditor();
````

### Patch: code

````diff
diff --git a/reader-src/src/components/ChatInput.vue b/reader-src/src/components/ChatInput.vue
index 20d3fe0..d6a724c 100644
--- a/reader-src/src/components/ChatInput.vue
+++ b/reader-src/src/components/ChatInput.vue
@@ -151,10 +151,10 @@ defineExpose({ appendText });
         @paste="onPaste"
         @input="onInput"
       ></textarea>
+      <p v-if="errorMessage" class="chat-error" role="alert">{{ errorMessage }}</p>
       <div class="chat-actions">
         <slot name="tools" />
         <span class="chat-spacer"></span>
-        <span v-if="errorMessage" class="chat-error">{{ errorMessage }}</span>
         <button
           class="themed-btn chat-btn chat-btn-continue"
           :disabled="continueDisabled"
@@ -242,7 +242,12 @@ defineExpose({ appendText });
 .chat-error {
   color: #ff6b6b;
   font-size: 0.875rem;
-  align-self: center;
+  margin: 8px 0 0;
+  /* The answer of an AI service can be long. */
+  max-height: 8em;
+  overflow-y: auto;
+  overflow-wrap: anywhere;
+  white-space: pre-wrap;
 }
 
 .chat-btn {
diff --git a/reader-src/src/components/PromptEditor.vue b/reader-src/src/components/PromptEditor.vue
index f15f162..6c9326f 100644
--- a/reader-src/src/components/PromptEditor.vue
+++ b/reader-src/src/components/PromptEditor.vue
@@ -22,6 +22,7 @@ import PromptEditorMessageCard from "./PromptEditorMessageCard.vue";
 import type { MessageCard } from "@/types";
 import type { VariableEntry } from "@/lib/template-api";
 import { getVariables } from "@/lib/template-api";
+import { ApiError } from "@/lib/api";
 
 const emit = defineEmits<{ preview: []; saved: [] }>();
 
@@ -82,17 +83,33 @@ watch([selectedSeries, selectedStory], () => {
   void loadCatalog();
 });
 
+/** Why the last save or reset failed. */
+const actionError = ref<string | null>(null);
+
+function describeFailure(label: string, err: unknown): string {
+  const expressions =
+    err instanceof ApiError ? (err.body as { expressions?: unknown } | null)?.expressions : null;
+  const reason = err instanceof Error ? err.message : String(err);
+  return [`${label}：${reason}`, ...(Array.isArray(expressions) ? expressions : [])].join("\n");
+}
+
 async function handleSave() {
+  actionError.value = null;
   try {
     await save();
     emit("saved");
   } catch (err) {
-    console.error("[PromptEditor] save failed", err);
+    actionError.value = describeFailure("儲存失敗，修改內容仍保留在編輯器中", err);
   }
 }
 
 async function handleReset() {
-  await resetTemplate();
+  actionError.value = null;
+  try {
+    await resetTemplate();
+  } catch (err) {
+    actionError.value = describeFailure("無法回復預設範本", err);
+  }
 }
 
 function handlePreview() {
@@ -174,6 +191,18 @@ function insertVariableInRaw(varName: string) {
       </div>
     </div>
 
+    <div v-if="actionError" class="editor-banner editor-banner--error" role="alert">
+      <span class="banner-text">{{ actionError }}</span>
+      <button
+        type="button"
+        class="banner-dismiss"
+        aria-label="關閉"
+        @click="actionError = null"
+      >
+        ✕
+      </button>
+    </div>
+
     <div
       v-if="parseError"
       class="editor-banner editor-banner--error"
@@ -372,6 +401,10 @@ function insertVariableInRaw(varName: string) {
 .banner-text {
   flex: 1;
   min-width: 0;
+  max-height: 10em;
+  overflow-y: auto;
+  overflow-wrap: anywhere;
+  white-space: pre-line;
 }
 
 .banner-dismiss {
diff --git a/reader-src/src/composables/useChatApi.ts b/reader-src/src/composables/useChatApi.ts
index e1dfd8c..563e0e2 100644
--- a/reader-src/src/composables/useChatApi.ts
+++ b/reader-src/src/composables/useChatApi.ts
@@ -54,10 +54,23 @@ function toTemplateError(problem: unknown): VentoErrorCardProps | null {
   };
 }
 
-/** Reads the reason from the response to a chat request that failed. */
-async function readTemplateError(res: Response): Promise<VentoErrorCardProps | null> {
-  if (res.status !== 422) return null;
-  return toTemplateError(await res.json().catch(() => null));
+/**
+ * Sets the refs that tell why a chat request failed. The server's `detail`
+ * follows the label, unless the card of the template error tells the reason.
+ */
+function showFailure(label: string, detail: unknown, template: VentoErrorCardProps | null): void {
+  templateError.value = template;
+  errorMessage.value =
+    template === null && typeof detail === "string" && detail !== ""
+      ? `${label}：${detail}`
+      : label;
+}
+
+/** Like `showFailure()`, with the reason from the response to the request. */
+async function showFailedResponse(label: string, res: Response): Promise<void> {
+  const body: unknown = await res.json().catch(() => null);
+  const detail = (body as { detail?: unknown } | null)?.detail;
+  showFailure(label, detail, res.status === 422 ? toTemplateError(body) : null);
 }
 
 /**
@@ -312,8 +325,7 @@ async function sendMessage(series: string, story: string, message: string): Prom
         return true;
       },
       onError: (msg) => {
-        errorMessage.value = "發送失敗";
-        templateError.value = toTemplateError(msg.ventoError);
+        showFailure("發送失敗", msg.detail, toTemplateError(msg.ventoError));
         dispatchNotification("chat:error", { id });
         return false;
       },
@@ -348,8 +360,7 @@ async function sendMessage(series: string, story: string, message: string): Prom
     );
 
     if (!res.ok) {
-      errorMessage.value = "發送失敗";
-      templateError.value = await readTemplateError(res);
+      await showFailedResponse("發送失敗", res);
       dispatchNotification("chat:error", {});
       return false;
     }
@@ -422,8 +433,7 @@ async function resendMessage(series: string, story: string, message: string): Pr
         return true;
       },
       onError: (msg) => {
-        errorMessage.value = "重送失敗";
-        templateError.value = toTemplateError(msg.ventoError);
+        showFailure("重送失敗", msg.detail, toTemplateError(msg.ventoError));
         dispatchNotification("chat:error", { id });
         return false;
       },
@@ -458,8 +468,7 @@ async function resendMessage(series: string, story: string, message: string): Pr
     );
 
     if (!res.ok) {
-      errorMessage.value = "重送失敗";
-      templateError.value = await readTemplateError(res);
+      await showFailedResponse("重送失敗", res);
       dispatchNotification("chat:error", {});
       return false;
     }
@@ -525,8 +534,7 @@ async function continueLastChapter(series: string, story: string): Promise<boole
         return true;
       },
       onError: (msg) => {
-        errorMessage.value = "續寫失敗";
-        templateError.value = toTemplateError(msg.ventoError);
+        showFailure("續寫失敗", msg.detail, toTemplateError(msg.ventoError));
         dispatchNotification("chat:error", { id });
         return false;
       },
@@ -558,8 +566,7 @@ async function continueLastChapter(series: string, story: string): Promise<boole
     );
 
     if (!res.ok) {
-      errorMessage.value = "續寫失敗";
-      templateError.value = await readTemplateError(res);
+      await showFailedResponse("續寫失敗", res);
       dispatchNotification("chat:error", {});
       return false;
     }
diff --git a/reader-src/src/composables/usePromptEditor.ts b/reader-src/src/composables/usePromptEditor.ts
index cbb8890..64b77a2 100644
--- a/reader-src/src/composables/usePromptEditor.ts
+++ b/reader-src/src/composables/usePromptEditor.ts
@@ -190,14 +190,7 @@ async function save(): Promise<void> {
 }
 
 async function resetTemplate(): Promise<void> {
-  try {
-    await apiFetch("/api/template", {
-      method: "DELETE",
-      throwOnError: false,
-    });
-  } catch {
-    // Ignore delete errors
-  }
+  await apiFetch("/api/template", { method: "DELETE" });
   await loadTemplate();
 }
 
````
