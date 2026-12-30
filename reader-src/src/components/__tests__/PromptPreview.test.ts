import { flushPromises, mount } from "@vue/test-utils";
import PromptPreview from "@/components/PromptPreview.vue";

const getAuthHeadersMock = vi.fn(() => ({ "X-Passphrase": "pw" }));

vi.mock("@/composables/useAuth", () => ({
  useAuth: () => ({ getAuthHeaders: getAuthHeadersMock }),
}));

describe("PromptPreview", () => {
  beforeEach(() => {
    getAuthHeadersMock.mockClear();
  });

  it("shows missing-story message when series/story is empty", async () => {
    const wrapper = mount(PromptPreview, {
      props: { series: "", story: "", message: "hi" },
    });
    await wrapper.vm.$nextTick();
    expect(wrapper.find(".preview-error").text()).toContain("尚未選擇故事");
  });

  it("fetches and renders preview with metadata", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "X-HeartReverie-Prompt-Source": "override" }),
      json: async () => ({
        messages: [
          { role: "system", content: "system body" },
          { role: "user", content: "user body" },
        ],
        fragments: ["plugin-a"],
        variables: { previous_context: 4 },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const wrapper = mount(PromptPreview, {
      props: { series: "s", story: "t", message: "hello", template: "{{ x }}" },
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(options.body)).toContain('"template":"{{ x }}"');
    const cards = wrapper.findAll(".message-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.classes()).toContain("message-card--system");
    expect(cards[0]!.text()).toContain("system");
    expect(cards[0]!.text()).toContain("system body");
    expect(cards[1]!.classes()).toContain("message-card--user");
    expect(cards[1]!.text()).toContain("user body");
    expect(wrapper.find(".preview-meta").text()).toContain("草稿");
    expect(wrapper.find(".preview-meta").text()).toContain("Messages: 2");
    expect(wrapper.find(".preview-meta").text()).toContain("Plugins: plugin-a");
    expect(wrapper.find(".preview-meta").text()).toContain("Chapters: 4");
  });

  it("names misspelt variables until the next preview without any", async () => {
    let misspelledVariables = [{ name: "user_inptu", suggestion: "user_input" }];
    vi.stubGlobal("fetch", async () => ({
      ok: true,
      json: async () => ({
        messages: [{ role: "user", content: "body" }],
        fragments: [],
        variables: { previous_context: "0 chapters", user_input: "hi", isFirstRound: true },
        misspelledVariables,
      }),
    }));

    const wrapper = mount(PromptPreview, { props: { series: "s", story: "t", message: "hi" } });
    await flushPromises();
    expect(wrapper.find(".preview-hints").text()).toContain("user_inptu");
    expect(wrapper.find(".preview-hints").text()).toContain("user_input");
    expect(wrapper.findAll(".message-card")).toHaveLength(1);

    misspelledVariables = [];
    await wrapper.vm.fetchPreview();
    expect(wrapper.find(".preview-hints").exists()).toBe(false);
  });

  it("renders a single auto-rolled system message", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        messages: [{ role: "system", content: "auto-rolled system" }],
        variables: { previous_context: 0 },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const wrapper = mount(PromptPreview, {
      props: { series: "s", story: "t", message: "hello" },
    });
    await flushPromises();

    const cards = wrapper.findAll(".message-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.classes()).toContain("message-card--system");
    expect(cards[0]!.text()).toContain("auto-rolled system");
    expect(wrapper.find(".preview-meta").text()).toContain("Messages: 1");
  });

  it("uses HTTP status when error body is not JSON", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => {
        throw new Error("bad json");
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    const wrapper = mount(PromptPreview, {
      props: { series: "s", story: "t", message: "hello" },
    });
    await flushPromises();

    expect(wrapper.find(".preview-error").text()).toContain("HTTP 500");
  });

  it("supports manual refetch and unknown-error fallback", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce("boom")
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ detail: "bad request" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const wrapper = mount(PromptPreview, {
      props: { series: "s", story: "t", message: "hello" },
    });
    await flushPromises();
    expect(wrapper.find(".preview-error").text()).toContain("Unknown error");

    await (wrapper.vm as unknown as { fetchPreview: () => Promise<void> }).fetchPreview();
    await flushPromises();
    expect(wrapper.find(".preview-error").text()).toContain("bad request");
  });

  it("sends the template and the message, and names the refused expressions", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({
        message: "not allowed",
        expressions: ["{{ a.b }}", "{{ c() }}"],
        line: 4,
        suggestion: "<b>trim</b>",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const wrapper = mount(PromptPreview, {
      props: { series: "s", story: "t", message: " \n", template: "edited" },
    });
    await flushPromises();
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      message: "(preview)",
      template: "edited",
    });
    expect(wrapper.find(".preview-error").text()).toContain("{{ c() }}");
    expect(wrapper.text()).toContain("第 4 行");
    expect(wrapper.text()).toContain("<b>trim</b>");
    expect(wrapper.find("b").exists()).toBe(false);
    fetchMock.mockResolvedValueOnce(
      Response.json({ messages: [{ role: "user", content: "corrected" }] }),
    );

    await wrapper.setProps({ message: " hello\n", template: "edited again" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await wrapper.get(".preview-refresh").trigger("click");
    await flushPromises();
    expect(wrapper.text()).not.toContain("not allowed");
    expect(wrapper.text()).toContain("corrected");
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      message: "hello",
      template: "edited again",
    });
  });

  it("sends no request for an empty template", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const wrapper = mount(PromptPreview, {
      props: { series: "s", story: "t", message: "hello", template: " \n" },
    });
    await flushPromises();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(wrapper.get(".preview-error").text()).toContain("沒有內容");
  });

  it("ignores the answers to older requests", async () => {
    const answers: Array<(ok: boolean, body: unknown) => void> = [];
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise((resolve) =>
          answers.push((ok, body) =>
            resolve({ ok, status: ok ? 200 : 422, json: async () => body }),
          ),
        ),
    );
    const wrapper = mount(PromptPreview, {
      props: { series: "s", story: "t", message: "hello", template: "x" },
    });
    void wrapper.vm.fetchPreview();
    void wrapper.vm.fetchPreview();

    answers[0]!(true, { messages: [{ role: "user", content: "old" }] });
    await flushPromises();
    expect(wrapper.find(".message-card").exists()).toBe(false);
    expect(wrapper.get(".preview-refresh").attributes("disabled")).toBeDefined();

    answers[2]!(true, { messages: [{ role: "user", content: "new" }] });
    await flushPromises();
    answers[1]!(false, { message: "old error" });
    await flushPromises();
    expect(wrapper.get(".message-card__body").text()).toBe("new");
    expect(wrapper.find(".preview-error").exists()).toBe(false);
  });
});
