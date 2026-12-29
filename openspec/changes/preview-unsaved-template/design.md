# Design

## Context

- `PromptPreview.vue` has the prop `template` and sends it as `template` in the body, but `PromptEditorPage.vue` does not set it, and passes the fixed text `(preview)` as the message.
- `usePromptEditor()` keeps its state in module variables. Its `serializeCurrent()` returns what a save would write: the text of the cards, or the raw text.
- `useChatInput().inputText` holds the text of the chat input, also on other pages.
- `POST /api/stories/:series/:name/preview-prompt` treats a string in `template` as an override, checks it with `validateTemplate()` and answers with 422 and `expressions` when it refuses a tag. For an empty string it renders the default template.

## Goals / Non-Goals

**Goals:** the preview shows the prompt that saving the editor and sending the chat input would create.

**Non-Goals:**

- Rendering on every key. Each preview reads the whole story and runs the plugin hooks, and the endpoint has a rate limit.
- Changing the server.
- The preview of the template editor (`/settings/template-editor`), which has its own endpoint.
- Changes that the hook `chat:send:before` makes to the message. It belongs to the sending.

## Decisions

**Pass both values as props.** `currentTemplate` is a computed value over `serializeCurrent()`, so the props are current whenever a request starts. The preview requests on opening, on a successful save and on the button. It does not watch the props.

**Check for the empty template in the preview.** A template without text cannot be sent as an override. Changing the meaning of an empty string on the server would affect other callers of the endpoint.

**Number the requests.** Only the answer with the latest number changes the panel. Aborting the older request would need the same check for answers that are already on their way.

**Send `(preview)` for a blank message.** The server refuses a message without text. The document `docs/author/prompt-template.md` names the placeholder.

## Risks / Trade-offs

- [The panel shows an old result after an edit] → The button is always visible, and the documentation explains it.
- In cards mode, text outside the message blocks is dropped on saving, and the preview drops it as well. The editor has a warning for this.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In the user interface: the button 「更新預覽」 and the message 「範本沒有內容，無法預覽」.
- In `docs/author/prompt-template.md`: the first paragraph of 「預覽與拼錯的變數」.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PromptEditorPage.test.ts b/reader-src/src/components/__tests__/PromptEditorPage.test.ts
index 2ee768c..0a4433b 100644
--- a/reader-src/src/components/__tests__/PromptEditorPage.test.ts
+++ b/reader-src/src/components/__tests__/PromptEditorPage.test.ts
@@ -1,6 +1,7 @@
-import { mount } from "@vue/test-utils";
+import { flushPromises, mount } from "@vue/test-utils";
 import { mockFetchJson } from "@/__tests__/setup";
 import PromptEditorPage from "@/components/PromptEditorPage.vue";
+import { useChatInput } from "@/composables/useChatInput";
 
 vi.mock("@/composables/useChapterNav", () => ({
   useChapterNav: () => ({
@@ -12,6 +13,8 @@ vi.mock("@/composables/useChapterNav", () => ({
   }),
 }));
 
+const serializeCurrent = vi.fn(() => "");
+
 vi.mock("@/composables/usePromptEditor", () => ({
   usePromptEditor: () => ({
     cards: { value: [] },
@@ -34,7 +37,7 @@ vi.mock("@/composables/usePromptEditor", () => ({
     deleteCard: vi.fn(),
     moveCardUp: vi.fn(),
     moveCardDown: vi.fn(),
-    serializeCurrent: vi.fn(() => ""),
+    serializeCurrent: () => serializeCurrent(),
     dismissParseError: vi.fn(),
   }),
 }));
@@ -95,4 +98,23 @@ describe("PromptEditorPage", () => {
     await previewBtn!.trigger("click");
     expect(wrapper.find(".editor-page-preview").exists()).toBe(false);
   });
+
+  it("previews what the editor contains, with the text of the chat input", async () => {
+    serializeCurrent.mockReturnValue("unsaved text");
+    useChatInput().inputText.value = "typed message";
+    const wrapper = mount(PromptEditorPage);
+    await wrapper
+      .findAll("button")
+      .find((b) => b.text().includes("預覽"))!
+      .trigger("click");
+    await flushPromises();
+    const call = vi
+      .mocked(fetch)
+      .mock.calls.find(([url]) => String(url).endsWith("/preview-prompt"));
+    expect(JSON.parse(String(call![1]!.body))).toEqual({
+      message: "typed message",
+      template: "unsaved text",
+    });
+    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
+  });
 });
diff --git a/reader-src/src/components/__tests__/PromptPreview.test.ts b/reader-src/src/components/__tests__/PromptPreview.test.ts
index 38eaf55..9b27498 100644
--- a/reader-src/src/components/__tests__/PromptPreview.test.ts
+++ b/reader-src/src/components/__tests__/PromptPreview.test.ts
@@ -138,4 +138,67 @@ describe("PromptPreview", () => {
     await flushPromises();
     expect(wrapper.find(".preview-error").text()).toContain("bad request");
   });
+
+  it("sends the template and the message, and names the refused expressions", async () => {
+    const fetchMock = vi.fn().mockResolvedValue({
+      ok: false,
+      status: 422,
+      json: async () => ({ message: "not allowed", expressions: ["{{ a.b }}", "{{ c() }}"] }),
+    });
+    vi.stubGlobal("fetch", fetchMock);
+    const wrapper = mount(PromptPreview, {
+      props: { series: "s", story: "t", message: " \n", template: "edited" },
+    });
+    await flushPromises();
+    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
+      message: "(preview)",
+      template: "edited",
+    });
+    expect(wrapper.find(".preview-error").text()).toContain("{{ c() }}");
+
+    await wrapper.setProps({ message: "hello", template: "edited again" });
+    expect(fetchMock).toHaveBeenCalledTimes(1);
+    await wrapper.get(".preview-refresh").trigger("click");
+    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
+      message: "hello",
+      template: "edited again",
+    });
+  });
+
+  it("sends no request for an empty template", async () => {
+    const fetchMock = vi.fn();
+    vi.stubGlobal("fetch", fetchMock);
+    const wrapper = mount(PromptPreview, {
+      props: { series: "s", story: "t", message: "hello", template: " \n" },
+    });
+    await flushPromises();
+    expect(fetchMock).not.toHaveBeenCalled();
+    expect(wrapper.find(".preview-error").exists()).toBe(true);
+  });
+
+  it("ignores the answer to an older request", async () => {
+    const answers: Array<(content: string) => void> = [];
+    vi.stubGlobal(
+      "fetch",
+      () =>
+        new Promise((resolve) =>
+          answers.push((content) =>
+            resolve({
+              ok: true,
+              status: 200,
+              json: async () => ({ messages: [{ role: "user", content }] }),
+            }),
+          ),
+        ),
+    );
+    const wrapper = mount(PromptPreview, {
+      props: { series: "s", story: "t", message: "hello", template: "x" },
+    });
+    void (wrapper.vm as unknown as { fetchPreview: () => Promise<void> }).fetchPreview();
+    answers[1]!("new");
+    await flushPromises();
+    answers[0]!("old");
+    await flushPromises();
+    expect(wrapper.get(".message-card__body").text()).toBe("new");
+  });
 });
````

### Patch: code

````diff
diff --git a/reader-src/src/components/PromptEditorPage.vue b/reader-src/src/components/PromptEditorPage.vue
index 606eb23..adb13fb 100644
--- a/reader-src/src/components/PromptEditorPage.vue
+++ b/reader-src/src/components/PromptEditorPage.vue
@@ -1,10 +1,14 @@
 <script setup lang="ts">
 import { ref, computed } from "vue";
 import { useChapterNav } from "@/composables/useChapterNav";
+import { useChatInput } from "@/composables/useChatInput";
+import { usePromptEditor } from "@/composables/usePromptEditor";
 import PromptEditor from "./PromptEditor.vue";
 import PromptPreview from "./PromptPreview.vue";
 
 const { getBackendContext } = useChapterNav();
+const { inputText } = useChatInput();
+const { serializeCurrent } = usePromptEditor();
 
 const showPreview = ref(false);
 const previewRef = ref<InstanceType<typeof PromptPreview> | null>(null);
@@ -17,6 +21,9 @@ const previewContext = computed(() => {
   };
 });
 
+// What the editor shows now, saved or not.
+const currentTemplate = computed(() => serializeCurrent());
+
 function togglePreview() {
   showPreview.value = !showPreview.value;
 }
@@ -38,7 +45,8 @@ function handleSaved() {
         ref="previewRef"
         :series="previewContext.series"
         :story="previewContext.story"
-        message="(preview)"
+        :message="inputText"
+        :template="currentTemplate"
       />
     </div>
   </div>
diff --git a/reader-src/src/components/PromptPreview.vue b/reader-src/src/components/PromptPreview.vue
index 8192ef7..4d20c6b 100644
--- a/reader-src/src/components/PromptPreview.vue
+++ b/reader-src/src/components/PromptPreview.vue
@@ -18,17 +18,33 @@ const ROLE_LABELS: Record<ChatMessage["role"], string> = {
 };
 
 onMounted(() => {
-  if (props.series && props.story) {
-    fetchPreview();
-  } else {
-    messages.value = [];
-    errorText.value = "尚未選擇故事，無法預覽";
-  }
+  void fetchPreview();
 });
 
 defineExpose({ fetchPreview });
 
+/** Why there is nothing to render, or `null`. */
+function missingInput(): string | null {
+  if (!props.series || !props.story) return "尚未選擇故事，無法預覽";
+  // An empty override would make the server render the default template.
+  if (props.template !== undefined && props.template.trim() === "") return "範本沒有內容，無法預覽";
+  return null;
+}
+
+// Only the answer to the latest request counts.
+let latestRequest = 0;
+
 async function fetchPreview() {
+  const request = ++latestRequest;
+  const missing = missingInput();
+  if (missing !== null) {
+    loading.value = false;
+    messages.value = [];
+    misspelledVariables.value = [];
+    metaInfo.value = "";
+    errorText.value = missing;
+    return;
+  }
   loading.value = true;
   errorText.value = "";
   messages.value = [];
@@ -37,7 +53,7 @@ async function fetchPreview() {
 
   try {
     const body: Record<string, string> = {
-      message: props.message || "(preview)",
+      message: props.message.trim() ? props.message : "(preview)",
     };
     if (typeof props.template === "string") {
       body.template = props.template;
@@ -58,9 +74,11 @@ async function fetchPreview() {
       try {
         const err = await res.json();
         detail = err.message || err.detail || detail;
+        if (Array.isArray(err.expressions)) detail = [detail, ...err.expressions].join("\n");
       } catch {
         /* non-JSON error response */
       }
+      if (request !== latestRequest) return;
       messages.value = [];
       metaInfo.value = "";
       errorText.value = `Error: ${detail}`;
@@ -68,6 +86,7 @@ async function fetchPreview() {
     }
 
     const data: PromptPreviewResult = await res.json();
+    if (request !== latestRequest) return;
     messages.value = Array.isArray(data.messages) ? data.messages : [];
 
     const metaParts: string[] = [`Messages: ${messages.value.length}`];
@@ -76,11 +95,12 @@ async function fetchPreview() {
     metaInfo.value = metaParts.join(" | ");
     misspelledVariables.value = data.misspelledVariables ?? [];
   } catch (err) {
+    if (request !== latestRequest) return;
     messages.value = [];
     metaInfo.value = "";
     errorText.value = `Error: ${err instanceof Error ? err.message : "Unknown error"}`;
   } finally {
-    loading.value = false;
+    if (request === latestRequest) loading.value = false;
   }
 }
 </script>
@@ -89,6 +109,9 @@ async function fetchPreview() {
   <div class="preview-root">
     <div class="preview-header">
       <h3>📝 Prompt Preview</h3>
+      <button type="button" class="themed-btn preview-refresh" :disabled="loading" @click="fetchPreview">
+        更新預覽
+      </button>
     </div>
     <div v-if="metaInfo" class="preview-meta">{{ metaInfo }}</div>
     <div v-if="errorText" class="preview-error">{{ errorText }}</div>
@@ -142,6 +165,7 @@ async function fetchPreview() {
 }
 
 .preview-error {
+  white-space: pre-line;
   padding: 8px 16px;
   color: #ff6b6b;
   font-size: 0.85em;
````

### Patch: docs

````diff
diff --git a/docs/author/prompt-template.md b/docs/author/prompt-template.md
index 7d491a5..a55609c 100644
--- a/docs/author/prompt-template.md
+++ b/docs/author/prompt-template.md
@@ -243,6 +243,8 @@ Vento 的 `set` / `/set` / `include` 區塊指令在本專案中**已被 SSTI 
 
 ### 預覽與拼錯的變數
 
+「預覽 Prompt」顯示編輯器中目前的內容，尚未儲存的修改也包含在內，而且不會儲存模板。預覽以聊天輸入框的文字作為 `user_input`，輸入框空白時使用 `(preview)`。繼續編輯後按下「更新預覽」，即可重新產生預覽。
+
 Vento 會把不存在的變數渲染成空白，而且不會報錯。「預覽 Prompt」會找出模板用到、但不存在的變數，若名稱與某個現有變數非常接近，就在預覽上方提示可能的正確名稱。生成時若有同樣的情況，伺服器會寫入一筆警告日誌。提示不會改變提示詞，也不會阻止送出。
 
 下列變數不會觸發提示：
````
