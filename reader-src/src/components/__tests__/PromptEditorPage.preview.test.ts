// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the prompt editor page sends to the preview endpoint, with the real
 * state of the editor and of the chat input.
 */
import { defineComponent, reactive } from "vue";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import PromptEditorPage from "@/components/PromptEditorPage.vue";
import { useChatInput } from "@/composables/useChatInput";
import { usePromptEditor } from "@/composables/usePromptEditor";

const context = reactive({ series: "s", story: "a", isBackendMode: true });

vi.mock("@/composables/useChapterNav", () => ({
  useChapterNav: () => ({ getBackendContext: () => ({ ...context }) }),
}));

vi.mock("@/composables/useStorySelector", async () => {
  const { ref } = await import("vue");
  return { useStorySelector: () => ({ selectedSeries: ref(""), selectedStory: ref("") }) };
});

vi.mock("@/composables/useAuth", () => ({
  useAuth: () => ({ getAuthHeaders: () => ({}) }),
}));

vi.mock("@/lib/template-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/template-api")>()),
  getVariables: () => Promise.resolve({ variables: [] }),
}));

const STORED = '{{ message "user" }}\nstored\n{{ /message }}\n';

let requests: Array<{ url: string; method: string; body: unknown }> = [];
let wrapper: VueWrapper;

function previews() {
  return requests.filter(({ url }) => url.endsWith("/preview-prompt"));
}

async function openPreview() {
  await wrapper
    .findAll("button")
    .find((b) => b.text() === "預覽 Prompt")!
    .trigger("click");
  await flushPromises();
}

async function updatePreview() {
  await wrapper.get(".preview-refresh").trigger("click");
  await flushPromises();
}

describe("PromptEditorPage — content of the preview request", () => {
  beforeAll(() => {
    // The watch of useChatInput() ends with the first component that uses it.
    const FirstUser = defineComponent({
      setup() {
        useChatInput();
        return () => null;
      },
    });
    mount(FirstUser).unmount();
  });

  beforeEach(async () => {
    requests = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      requests.push({
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      let body: unknown = { messages: [{ role: "user", content: "rendered" }] };
      if (url.endsWith("/api/template")) body = { content: STORED, source: "custom" };
      if (url.includes("/api/plugins/parameters")) body = [];
      return { ok: true, status: 200, json: async () => body };
    });
    sessionStorage.clear();
    context.story = "a";
    const { inputText, syncToStory } = useChatInput();
    syncToStory("s", "a");
    inputText.value = " typed for a\n";
    wrapper = mount(PromptEditorPage);
    await flushPromises();
  });

  afterEach(() => {
    wrapper.unmount();
    vi.unstubAllGlobals();
  });

  it("previews unsaved cards and unsaved raw text without saving them", async () => {
    const editor = usePromptEditor();
    editor.cards.value[0]!.body = "edited card";
    await openPreview();
    expect(previews().map(({ body }) => body)).toEqual([
      {
        message: "typed for a",
        template: '{{ message "user" }}\nedited card\n{{ /message }}\n',
      },
    ]);

    editor.toggleRawFallback();
    editor.rawSource.value = "edited raw text";
    await flushPromises();
    expect(previews()).toHaveLength(1);
    await updatePreview();
    expect(previews()[1]!.body).toEqual({ message: "typed for a", template: "edited raw text" });
    expect(requests.filter(({ method }) => method === "PUT")).toEqual([]);
  });

  it("uses the text of the story that is active now", async () => {
    sessionStorage.setItem("heartreverie:chat-input:s:b", "draft for b");
    await openPreview();
    context.story = "b";
    await flushPromises();
    await updatePreview();
    expect(previews()[1]).toMatchObject({
      url: "/api/stories/s/b/preview-prompt",
      body: { message: "draft for b" },
    });
  });

  it("uses the text of a story that was loaded before the page opened", async () => {
    wrapper.unmount();
    sessionStorage.setItem("heartreverie:chat-input:s:b", "draft for b");
    context.story = "b";
    wrapper = mount(PromptEditorPage);
    await flushPromises();
    await openPreview();
    expect(previews()[0]!.body).toMatchObject({ message: "draft for b" });
  });
});
