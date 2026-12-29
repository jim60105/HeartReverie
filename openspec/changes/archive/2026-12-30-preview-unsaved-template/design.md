# Design

## Context

- `PromptPreview.vue` has the prop `template` and sends it as `template` in the body, but `PromptEditorPage.vue` does not set it, and passes the fixed text `(preview)` as the message.
- `usePromptEditor()` keeps its state in module variables. Its `serializeCurrent()` returns what a save would write: the text of the cards, or the raw text.
- `useChatInput().inputText` holds the text of the chat input, also on other pages. It belongs to one story; `syncToStory()` changes it to the text of another one. The watch inside `useChatInput()` that should do this ends when the first component that uses it is unmounted.
- The header of the settings pages contains the story selector, so the story can change while the prompt editor is open.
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

**Keep the message with its story.** The page calls `syncToStory()` for every change of the story, like `ChatInput.vue`. Otherwise the preview of one story could contain text that was typed for another.

**Send the message without surrounding whitespace**, because the chat input sends it that way.

**Number the requests.** Only the answer with the latest number changes the panel. Aborting the older request would need the same check for answers that are already on their way.

**Send `(preview)` for a blank message.** The server refuses a message without text. The document `docs/author/prompt-template.md` names the placeholder.

## Risks / Trade-offs

- [The panel shows an old result after an edit] → The button is always visible, and the documentation explains it.
- In cards mode, text outside the message blocks is dropped on saving, and the preview drops it as well. This is also true before the first edit, when the stored template still contains the text and a chat request would send it. The editor has a warning for this.
- [The preview renders a card without text, although the editor cannot save it] → The server leaves such a message out, and the save button explains why it is disabled.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In the user interface: the button 「更新預覽」 and the message 「範本沒有內容，無法預覽」.
- In `docs/author/prompt-template.md`: the first paragraph of 「預覽與拼錯的變數」.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/PromptEditorPage.preview.test.ts b/reader-src/src/components/__tests__/PromptEditorPage.preview.test.ts
new file mode 100644
index 0000000..ca3852c
--- /dev/null
+++ b/reader-src/src/components/__tests__/PromptEditorPage.preview.test.ts
@@ -0,0 +1,134 @@
+// SPDX-License-Identifier: AGPL-3.0-or-later
+/**
+ * What the prompt editor page sends to the preview endpoint, with the real
+ * state of the editor and of the chat input.
+ */
+import { defineComponent, reactive } from "vue";
+import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
+import PromptEditorPage from "@/components/PromptEditorPage.vue";
+import { useChatInput } from "@/composables/useChatInput";
+import { usePromptEditor } from "@/composables/usePromptEditor";
+
+const context = reactive({ series: "s", story: "a", isBackendMode: true });
+
+vi.mock("@/composables/useChapterNav", () => ({
+  useChapterNav: () => ({ getBackendContext: () => ({ ...context }) }),
+}));
+
+vi.mock("@/composables/useStorySelector", async () => {
+  const { ref } = await import("vue");
+  return { useStorySelector: () => ({ selectedSeries: ref(""), selectedStory: ref("") }) };
+});
+
+vi.mock("@/composables/useAuth", () => ({
+  useAuth: () => ({ getAuthHeaders: () => ({}) }),
+}));
+
+vi.mock("@/lib/template-api", async (importOriginal) => ({
+  ...(await importOriginal<typeof import("@/lib/template-api")>()),
+  getVariables: () => Promise.resolve({ variables: [] }),
+}));
+
+const STORED = '{{ message "user" }}\nstored\n{{ /message }}\n';
+
+let requests: Array<{ url: string; method: string; body: unknown }> = [];
+let wrapper: VueWrapper;
+
+function previews() {
+  return requests.filter(({ url }) => url.endsWith("/preview-prompt"));
+}
+
+async function openPreview() {
+  await wrapper
+    .findAll("button")
+    .find((b) => b.text() === "預覽 Prompt")!
+    .trigger("click");
+  await flushPromises();
+}
+
+async function updatePreview() {
+  await wrapper.get(".preview-refresh").trigger("click");
+  await flushPromises();
+}
+
+describe("PromptEditorPage — content of the preview request", () => {
+  beforeAll(() => {
+    // The watch of useChatInput() ends with the first component that uses it.
+    const FirstUser = defineComponent({
+      setup() {
+        useChatInput();
+        return () => null;
+      },
+    });
+    mount(FirstUser).unmount();
+  });
+
+  beforeEach(async () => {
+    requests = [];
+    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
+      requests.push({
+        url,
+        method: init?.method ?? "GET",
+        body: init?.body ? JSON.parse(String(init.body)) : undefined,
+      });
+      let body: unknown = { messages: [{ role: "user", content: "rendered" }] };
+      if (url.endsWith("/api/template")) body = { content: STORED, source: "custom" };
+      if (url.includes("/api/plugins/parameters")) body = [];
+      return { ok: true, status: 200, json: async () => body };
+    });
+    sessionStorage.clear();
+    context.story = "a";
+    const { inputText, syncToStory } = useChatInput();
+    syncToStory("s", "a");
+    inputText.value = " typed for a\n";
+    wrapper = mount(PromptEditorPage);
+    await flushPromises();
+  });
+
+  afterEach(() => {
+    wrapper.unmount();
+    vi.unstubAllGlobals();
+  });
+
+  it("previews unsaved cards and unsaved raw text without saving them", async () => {
+    const editor = usePromptEditor();
+    editor.cards.value[0]!.body = "edited card";
+    await openPreview();
+    expect(previews().map(({ body }) => body)).toEqual([
+      {
+        message: "typed for a",
+        template: '{{ message "user" }}\nedited card\n{{ /message }}\n',
+      },
+    ]);
+
+    editor.toggleRawFallback();
+    editor.rawSource.value = "edited raw text";
+    await flushPromises();
+    expect(previews()).toHaveLength(1);
+    await updatePreview();
+    expect(previews()[1]!.body).toEqual({ message: "typed for a", template: "edited raw text" });
+    expect(requests.filter(({ method }) => method === "PUT")).toEqual([]);
+  });
+
+  it("uses the text of the story that is active now", async () => {
+    sessionStorage.setItem("heartreverie:chat-input:s:b", "draft for b");
+    await openPreview();
+    context.story = "b";
+    await flushPromises();
+    await updatePreview();
+    expect(previews()[1]).toMatchObject({
+      url: "/api/stories/s/b/preview-prompt",
+      body: { message: "draft for b" },
+    });
+  });
+
+  it("uses the text of a story that was loaded before the page opened", async () => {
+    wrapper.unmount();
+    sessionStorage.setItem("heartreverie:chat-input:s:b", "draft for b");
+    context.story = "b";
+    wrapper = mount(PromptEditorPage);
+    await flushPromises();
+    await openPreview();
+    expect(previews()[0]!.body).toMatchObject({ message: "draft for b" });
+  });
+});
diff --git a/reader-src/src/components/__tests__/PromptPreview.test.ts b/reader-src/src/components/__tests__/PromptPreview.test.ts
index 38eaf55..280604f 100644
--- a/reader-src/src/components/__tests__/PromptPreview.test.ts
+++ b/reader-src/src/components/__tests__/PromptPreview.test.ts
@@ -138,4 +138,71 @@ describe("PromptPreview", () => {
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
+    await wrapper.setProps({ message: " hello\n", template: "edited again" });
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
+    expect(wrapper.get(".preview-error").text()).toContain("沒有內容");
+  });
+
+  it("ignores the answers to older requests", async () => {
+    const answers: Array<(ok: boolean, body: unknown) => void> = [];
+    vi.stubGlobal(
+      "fetch",
+      () =>
+        new Promise((resolve) =>
+          answers.push((ok, body) =>
+            resolve({ ok, status: ok ? 200 : 422, json: async () => body }),
+          ),
+        ),
+    );
+    const wrapper = mount(PromptPreview, {
+      props: { series: "s", story: "t", message: "hello", template: "x" },
+    });
+    void wrapper.vm.fetchPreview();
+    void wrapper.vm.fetchPreview();
+
+    answers[0]!(true, { messages: [{ role: "user", content: "old" }] });
+    await flushPromises();
+    expect(wrapper.find(".message-card").exists()).toBe(false);
+    expect(wrapper.get(".preview-refresh").attributes("disabled")).toBeDefined();
+
+    answers[2]!(true, { messages: [{ role: "user", content: "new" }] });
+    await flushPromises();
+    answers[1]!(false, { message: "old error" });
+    await flushPromises();
+    expect(wrapper.get(".message-card__body").text()).toBe("new");
+    expect(wrapper.find(".preview-error").exists()).toBe(false);
+  });
 });
````

### Patch: code

````diff
diff --git a/reader-src/src/components/PromptEditorPage.vue b/reader-src/src/components/PromptEditorPage.vue
index 606eb23..932fc17 100644
--- a/reader-src/src/components/PromptEditorPage.vue
+++ b/reader-src/src/components/PromptEditorPage.vue
@@ -1,10 +1,14 @@
 <script setup lang="ts">
-import { ref, computed } from "vue";
+import { ref, computed, watch } from "vue";
 import { useChapterNav } from "@/composables/useChapterNav";
+import { useChatInput } from "@/composables/useChatInput";
+import { usePromptEditor } from "@/composables/usePromptEditor";
 import PromptEditor from "./PromptEditor.vue";
 import PromptPreview from "./PromptPreview.vue";
 
 const { getBackendContext } = useChapterNav();
+const { inputText, syncToStory } = useChatInput();
+const { serializeCurrent } = usePromptEditor();
 
 const showPreview = ref(false);
 const previewRef = ref<InstanceType<typeof PromptPreview> | null>(null);
@@ -17,6 +21,13 @@ const previewContext = computed(() => {
   };
 });
 
+// The story selector in the header can load another story while this page is
+// open, and no ChatInput is mounted here that would switch the text with it.
+watch(previewContext, ({ series, story }) => syncToStory(series, story), { immediate: true });
+
+// What the editor shows now, saved or not.
+const currentTemplate = computed(() => serializeCurrent());
+
 function togglePreview() {
   showPreview.value = !showPreview.value;
 }
@@ -38,7 +49,8 @@ function handleSaved() {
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
index 8192ef7..0c2b3de 100644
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
+  // For an empty override the server would render the default template.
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
+      message: props.message.trim() || "(preview)", // trimmed, as the chat input sends it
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
@@ -142,6 +165,9 @@ async function fetchPreview() {
 }
 
 .preview-error {
+  overflow: auto;
+  overflow-wrap: anywhere;
+  white-space: pre-line;
   padding: 8px 16px;
   color: #ff6b6b;
   font-size: 0.85em;
````

### Patch: docs

````diff
diff --git a/docs/author/prompt-template.md b/docs/author/prompt-template.md
index 7d491a5..daead11 100644
--- a/docs/author/prompt-template.md
+++ b/docs/author/prompt-template.md
@@ -243,6 +243,8 @@ Vento 的 `set` / `/set` / `include` 區塊指令在本專案中**已被 SSTI 
 
 ### 預覽與拼錯的變數
 
+「預覽 Prompt」會以編輯器目前的內容產生提示詞，其中包含尚未儲存的修改，預覽時不會儲存模板。聊天輸入框的文字會成為預覽中的 `user_input`；輸入框空白時，預覽改用 `(preview)`。編輯器的內容、輸入框的文字或載入的故事改變後，按下「更新預覽」即可重新產生預覽。
+
 Vento 會把不存在的變數渲染成空白，而且不會報錯。「預覽 Prompt」會找出模板用到、但不存在的變數，若名稱與某個現有變數非常接近，就在預覽上方提示可能的正確名稱。生成時若有同樣的情況，伺服器會寫入一筆警告日誌。提示不會改變提示詞，也不會阻止送出。
 
 下列變數不會觸發提示：
````
