# Design

## Context

- `writer/lib/errors.ts` builds `{ type, message, source, line, suggestion }` for an error of the engine and for the errors of the `{{ message }}` tag. `writer/lib/template.ts` builds `{ type: "vento-error", message, expressions }` when the allow-list rejects a tag.
- `translateChatError` in `writer/lib/chat-error-translate.ts` puts this object into `chat:error.ventoError`. The HTTP routes answer 422 with the object as the body.
- The other bodies with status 422 are Problem Details, whose `type` is `about:blank`.
- `VentoErrorCard` renders text only (`{{ }}`), no HTML. Its CSS is in `reader-src/src/styles/base.css`.

## Goals / Non-Goals

**Goals:** the user sees in the chat what is wrong with the template.

**Non-Goals:**

- Plugin actions. `runPluginPrompt()` returns its error to the plugin, which shows it. It only clears the card.
- Translating the texts of the server. They are English in the template editor too.
- Resending deletes the last chapter before the server renders the template. This order does not change.
- `source` is `system.md` also when `PROMPT_FILE` names another file.

## Decisions

**Keep the generic message.** `errorMessage` stays as it is, and the card adds the reason. A test and other parts of the reader use the generic message.

**Accept only known types.** `toTemplateError()` takes `vento-error` and `multi-message:*`. A Problem Details body has other fields and would give an empty card.

**One ref instead of a longer message.** The card needs the fields separately, and the type `VentoErrorCardProps` exists.

**Additions to the patches.** The review and the check in the browser led to these edits, which the patches below do not contain:

- Tests for `line`, for a 422 body that is not JSON, and for a plugin action that removes the card.
- `overflow-wrap: anywhere` applies to the whole body of the card, because the messages of the engine can contain long names too.
- `.vento-error-source` uses `--text-label`. Its former fixed colour was unreadable in the light theme.

### Patch: tests

````diff
diff --git a/reader-src/src/components/__tests__/ChatInput.test.ts b/reader-src/src/components/__tests__/ChatInput.test.ts
index f8cef7b..4aebd23 100644
--- a/reader-src/src/components/__tests__/ChatInput.test.ts
+++ b/reader-src/src/components/__tests__/ChatInput.test.ts
@@ -1,10 +1,12 @@
-import { ref } from "vue";
+import { nextTick, ref } from "vue";
 import { mount } from "@vue/test-utils";
 import ChatInput from "@/components/ChatInput.vue";
 import { __resetChatInputForTests } from "@/composables/useChatInput";
+import type { VentoErrorCardProps } from "@/types";
 
 const isLoadingRef = ref(false);
 const errorMessageRef = ref("");
+const templateErrorRef = ref<VentoErrorCardProps | null>(null);
 const streamingContentRef = ref("");
 const abortCurrentRequestFn = vi.fn();
 
@@ -12,6 +14,7 @@ vi.mock("@/composables/useChatApi", () => ({
   useChatApi: () => ({
     isLoading: isLoadingRef,
     errorMessage: errorMessageRef,
+    templateError: templateErrorRef,
     streamingContent: streamingContentRef,
     sendMessage: vi.fn(),
     resendMessage: vi.fn(),
@@ -36,6 +39,7 @@ describe("ChatInput", () => {
   beforeEach(() => {
     isLoadingRef.value = false;
     errorMessageRef.value = "";
+    templateErrorRef.value = null;
     streamingContentRef.value = "";
     abortCurrentRequestFn.mockClear();
     sessionStorage.clear();
@@ -407,4 +411,17 @@ describe("ChatInput", () => {
       wrapper.unmount();
     });
   });
+
+  it("shows why the template did not render below the generic message", async () => {
+    errorMessageRef.value = "generic";
+    const wrapper = mount(ChatInput);
+    expect(wrapper.find(".vento-error-card").exists()).toBe(false);
+
+    templateErrorRef.value = { message: "the reason", suggestion: "the way out" };
+    await nextTick();
+    const card = wrapper.get(".vento-error-card").text();
+    expect(card).toContain("the reason");
+    expect(card).toContain("the way out");
+    expect(wrapper.get(".chat-error").text()).toBe("generic");
+  });
 });
diff --git a/reader-src/src/components/__tests__/VentoErrorCard.test.ts b/reader-src/src/components/__tests__/VentoErrorCard.test.ts
index 9a609ac..5dfba28 100644
--- a/reader-src/src/components/__tests__/VentoErrorCard.test.ts
+++ b/reader-src/src/components/__tests__/VentoErrorCard.test.ts
@@ -61,4 +61,12 @@ describe("VentoErrorCard", () => {
     expect(wrapper.text()).toContain("7");
     expect(wrapper.text()).toContain("Check variable name");
   });
+
+  it("lists the rejected expressions as text", () => {
+    const wrapper = mount(VentoErrorCard, {
+      props: { message: "err", expressions: ["{{ include x }}", "<b>{{ set y }}</b>"] },
+    });
+    const items = wrapper.findAll(".vento-error-expressions li").map((li) => li.text());
+    expect(items).toEqual(["{{ include x }}", "<b>{{ set y }}</b>"]);
+  });
 });
diff --git a/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts b/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
index acaf84e..ddaeb05 100644
--- a/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
+++ b/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
@@ -205,4 +205,90 @@ describe("useChatApi additional coverage", () => {
     expect(await api.resendMessage("s", "t", "m")).toBe(false);
     expect(api.errorMessage.value).toBe("重送失敗");
   });
+
+  describe("template errors", () => {
+    const requests = {
+      sendMessage: ["s", "t", "m"],
+      resendMessage: ["s", "t", "m"],
+      continueLastChapter: ["s", "t"],
+    } as const;
+    const names = Object.keys(requests) as (keyof typeof requests)[];
+    type Api = Awaited<ReturnType<typeof getApi>>;
+    const request = (api: Api, name: keyof typeof requests) =>
+      (api[name] as (...args: string[]) => Promise<boolean>)(...requests[name]);
+
+    const rejected = {
+      type: "vento-error",
+      title: "Template Validation Error",
+      message: "unsafe",
+      detail: "unsafe",
+      expressions: ['{{ include "./x" }}'],
+    };
+    const noUser = {
+      type: "multi-message:no-user-message",
+      stage: "prompt-assembly",
+      message: "no user message",
+      source: "system.md",
+      line: null,
+      suggestion: "add one",
+    };
+
+    function respond(status: number, body: unknown) {
+      const response = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s });
+      vi.stubGlobal(
+        "fetch",
+        vi.fn((_url: string, init?: RequestInit) =>
+          Promise.resolve(init?.method === "DELETE" ? response(200, {}) : response(status, body)),
+        ),
+      );
+    }
+
+    it.each(names)("%s keeps the reason that the WebSocket reports", async (name) => {
+      wsConnected.value = true;
+      wsAuthenticated.value = true;
+      const api = await getApi();
+
+      const pending = request(api, name);
+      const { id } = wsSend.mock.calls[0]![0] as { id: string };
+      wsHandlers["chat:error"]?.({ id, detail: "Template rendering error", ventoError: rejected });
+
+      expect(await pending).toBe(false);
+      expect(api.templateError.value).toEqual({
+        message: "unsafe",
+        expressions: ['{{ include "./x" }}'],
+      });
+      expect(api.errorMessage.value).not.toContain("Template rendering error");
+
+      // The next request starts without the old reason.
+      const next = request(api, name);
+      expect(api.templateError.value).toBeNull();
+      const { id: nextId } = wsSend.mock.calls[1]![0] as { id: string };
+      wsHandlers["chat:error"]?.({ id: nextId, detail: "AI service request failed" });
+      expect(await next).toBe(false);
+      expect(api.templateError.value).toBeNull();
+    });
+
+    it.each(names)("%s keeps the reason that the HTTP response reports", async (name) => {
+      respond(422, noUser);
+      const api = await getApi();
+      expect(await request(api, name)).toBe(false);
+      expect(api.templateError.value).toEqual({
+        message: "no user message",
+        source: "system.md",
+        suggestion: "add one",
+      });
+    });
+
+    it.each([
+      ["another 422 response", 422, { type: "about:blank", title: "x", detail: "secret" }],
+      ["a server error", 500, { type: "vento-error", message: "secret" }],
+      ["a body that is no object", 422, null],
+    ])("ignores %s", async (_label, status, body) => {
+      respond(status, body);
+      const api = await getApi();
+      expect(await api.sendMessage("s", "t", "m")).toBe(false);
+      expect(api.templateError.value).toBeNull();
+      expect(api.errorMessage.value).not.toBe("");
+    });
+  });
 });
````

### Patch: code

````diff
diff --git a/reader-src/src/components/ChatInput.vue b/reader-src/src/components/ChatInput.vue
index 49bb995..20d3fe0 100644
--- a/reader-src/src/components/ChatInput.vue
+++ b/reader-src/src/components/ChatInput.vue
@@ -5,6 +5,7 @@ import { useChatApi } from "@/composables/useChatApi";
 import { useChapterNav } from "@/composables/useChapterNav";
 import { useChatInput } from "@/composables/useChatInput";
 import { useAutoresize } from "@/composables/useAutoresize";
+import VentoErrorCard from "@/components/VentoErrorCard.vue";
 
 const props = withDefaults(defineProps<ChatInputProps>(), {
   disabled: false,
@@ -18,7 +19,8 @@ const emit = defineEmits<{
   continue: [];
 }>();
 
-const { isLoading, errorMessage, streamingContent, abortCurrentRequest } = useChatApi();
+const { isLoading, errorMessage, templateError, streamingContent, abortCurrentRequest } =
+  useChatApi();
 const { getBackendContext } = useChapterNav();
 // The textarea text is owned by the shared, story-aware `useChatInput()`
 // singleton so other reader code (the plugin action bar) can read the live
@@ -185,6 +187,7 @@ defineExpose({ appendText });
         </button>
       </div>
     </div>
+    <VentoErrorCard v-if="templateError" v-bind="templateError" />
     <div
       v-if="isLoading && streamingContent"
       class="streaming-preview"
diff --git a/reader-src/src/components/VentoErrorCard.vue b/reader-src/src/components/VentoErrorCard.vue
index 7ad9922..98ce2f6 100644
--- a/reader-src/src/components/VentoErrorCard.vue
+++ b/reader-src/src/components/VentoErrorCard.vue
@@ -9,6 +9,9 @@ defineProps<VentoErrorCardProps>();
     <div class="vento-error-header">⚠️ 模板渲染錯誤</div>
     <div class="vento-error-body">
       <div class="vento-error-message">{{ message }}</div>
+      <ul v-if="expressions?.length" class="vento-error-expressions">
+        <li v-for="(expression, i) in expressions" :key="i">{{ expression }}</li>
+      </ul>
       <div v-if="source" class="vento-error-source">
         檔案: {{ source }}<template v-if="line"> (行 {{ line }})</template>
       </div>
diff --git a/reader-src/src/composables/useChatApi.ts b/reader-src/src/composables/useChatApi.ts
index a53bfec..0e23bee 100644
--- a/reader-src/src/composables/useChatApi.ts
+++ b/reader-src/src/composables/useChatApi.ts
@@ -5,6 +5,7 @@ import type {
   RunPluginPromptResult,
   TokenUsageRecord,
   UseChatApiReturn,
+  VentoErrorCardProps,
   WsChatDoneMessage,
   WsClientMessage,
   WsPluginActionDoneMessage,
@@ -19,6 +20,8 @@ import { frontendHooks } from "@/lib/plugin-hooks";
 const isLoading = ref(false);
 const errorMessage = ref("");
 const streamingContent = ref("");
+/** Why the prompt template of the last chat request did not render, if that was the reason. */
+const templateError = ref<VentoErrorCardProps | null>(null);
 
 let currentRequestId: string | null = null;
 let httpAbortController: AbortController | null = null;
@@ -29,6 +32,34 @@ function dispatchNotification(event: string, data: Record<string, unknown>): voi
   frontendHooks.dispatch("notification", { event, data, notify });
 }
 
+/**
+ * Reads the server's description of a template that did not render: the
+ * `ventoError` of a `chat:error` message or the body of a 422 response.
+ * Returns `null` for the description of any other problem.
+ */
+function toTemplateError(problem: unknown): VentoErrorCardProps | null {
+  if (typeof problem !== "object" || problem === null) return null;
+  const { type, message, source, line, suggestion, expressions } = problem as Record<
+    string,
+    unknown
+  >;
+  if (typeof type !== "string" || !/^(vento-error$|multi-message:)/.test(type)) return null;
+  if (typeof message !== "string") return null;
+  return {
+    message,
+    source: typeof source === "string" ? source : undefined,
+    line: typeof line === "number" ? line : undefined,
+    suggestion: typeof suggestion === "string" ? suggestion : undefined,
+    expressions: Array.isArray(expressions) ? expressions.map(String) : undefined,
+  };
+}
+
+/** Reads the reason from the response to a chat request that failed. */
+async function readTemplateError(res: Response): Promise<VentoErrorCardProps | null> {
+  if (res.status !== 422) return null;
+  return toTemplateError(await res.json().catch(() => null));
+}
+
 /**
  * Declarative spec for a single WebSocket request lifecycle.
  *
@@ -255,6 +286,7 @@ async function sendMessage(series: string, story: string, message: string): Prom
 
   isLoading.value = true;
   errorMessage.value = "";
+  templateError.value = null;
   streamingContent.value = "";
 
   if (isConnected.value && isAuthenticated.value) {
@@ -279,8 +311,9 @@ async function sendMessage(series: string, story: string, message: string): Prom
         dispatchNotification("chat:done", { id });
         return true;
       },
-      onError: () => {
+      onError: (msg) => {
         errorMessage.value = "發送失敗";
+        templateError.value = toTemplateError(msg.ventoError);
         dispatchNotification("chat:error", { id });
         return false;
       },
@@ -316,6 +349,7 @@ async function sendMessage(series: string, story: string, message: string): Prom
 
     if (!res.ok) {
       errorMessage.value = "發送失敗";
+      templateError.value = await readTemplateError(res);
       dispatchNotification("chat:error", {});
       return false;
     }
@@ -363,6 +397,7 @@ async function resendMessage(series: string, story: string, message: string): Pr
 
   isLoading.value = true;
   errorMessage.value = "";
+  templateError.value = null;
   streamingContent.value = "";
 
   if (isConnected.value && isAuthenticated.value) {
@@ -386,8 +421,9 @@ async function resendMessage(series: string, story: string, message: string): Pr
         dispatchNotification("chat:done", { id });
         return true;
       },
-      onError: () => {
+      onError: (msg) => {
         errorMessage.value = "重送失敗";
+        templateError.value = toTemplateError(msg.ventoError);
         dispatchNotification("chat:error", { id });
         return false;
       },
@@ -436,6 +472,7 @@ async function resendMessage(series: string, story: string, message: string): Pr
 
     if (!res.ok) {
       errorMessage.value = "重送失敗";
+      templateError.value = await readTemplateError(res);
       dispatchNotification("chat:error", {});
       return false;
     }
@@ -476,6 +513,7 @@ async function continueLastChapter(series: string, story: string): Promise<boole
 
   isLoading.value = true;
   errorMessage.value = "";
+  templateError.value = null;
   streamingContent.value = "";
 
   if (isConnected.value && isAuthenticated.value) {
@@ -499,8 +537,9 @@ async function continueLastChapter(series: string, story: string): Promise<boole
         dispatchNotification("chat:done", { id });
         return true;
       },
-      onError: () => {
+      onError: (msg) => {
         errorMessage.value = "續寫失敗";
+        templateError.value = toTemplateError(msg.ventoError);
         dispatchNotification("chat:error", { id });
         return false;
       },
@@ -533,6 +572,7 @@ async function continueLastChapter(series: string, story: string): Promise<boole
 
     if (!res.ok) {
       errorMessage.value = "續寫失敗";
+      templateError.value = await readTemplateError(res);
       dispatchNotification("chat:error", {});
       return false;
     }
@@ -567,6 +607,7 @@ export function useChatApi(): UseChatApiReturn {
   return {
     isLoading,
     errorMessage,
+    templateError,
     streamingContent,
     sendMessage,
     resendMessage,
@@ -589,6 +630,7 @@ async function runPluginPrompt(
 
   isLoading.value = true;
   errorMessage.value = "";
+  templateError.value = null;
   streamingContent.value = "";
 
   const series = opts.series ?? "";
diff --git a/reader-src/src/styles/base.css b/reader-src/src/styles/base.css
index 4b41bf6..14b9624 100644
--- a/reader-src/src/styles/base.css
+++ b/reader-src/src/styles/base.css
@@ -288,6 +288,14 @@ select option {
   white-space: pre-wrap;
 }
 
+.vento-error-expressions {
+  margin: 0 0 4px;
+  padding-left: 1.5em;
+  font-family: monospace;
+  list-style: disc;
+  overflow-wrap: anywhere;
+}
+
 .vento-error-source {
   color: rgba(255, 122, 150, 0.5);
   font-size: 0.9em;
diff --git a/reader-src/src/types/index.ts b/reader-src/src/types/index.ts
index d09b61e..f11a0d5 100644
--- a/reader-src/src/types/index.ts
+++ b/reader-src/src/types/index.ts
@@ -162,6 +162,8 @@ export interface VentoErrorCardProps {
   source?: string;
   line?: number;
   suggestion?: string;
+  /** Tags of the template that the allow-list rejects. */
+  expressions?: string[];
 }
 
 export interface ChapterContentProps {
@@ -318,6 +320,8 @@ export interface UseChatApiReturn {
   isLoading: Ref<boolean>;
   errorMessage: Ref<string>;
   streamingContent: Ref<string>;
+  /** Why the template of the last chat request did not render, if that was the reason. */
+  templateError: Ref<VentoErrorCardProps | null>;
   sendMessage: (series: string, story: string, message: string) => Promise<boolean>;
   resendMessage: (series: string, story: string, message: string) => Promise<boolean>;
   continueLastChapter: (series: string, story: string) => Promise<boolean>;
@@ -789,6 +793,8 @@ export interface WsChatErrorMessage {
   type: "chat:error";
   id: string;
   detail: string;
+  /** Description of the template error, as in the body of the HTTP response. */
+  ventoError?: Record<string, unknown>;
 }
 
 /** Server-to-client: chapter count changed. */
````
