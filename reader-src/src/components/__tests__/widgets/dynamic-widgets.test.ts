// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { flushPromises } from "@vue/test-utils";
import { mockFetchJson } from "@/__tests__/setup";
import { mountWidget } from "./_mount-widget";
import SelectWidget from "@/components/widgets/SelectWidget.vue";
import MultiSelectWidget from "@/components/widgets/MultiSelectWidget.vue";
import ComboboxWidget from "@/components/widgets/ComboboxWidget.vue";

vi.mock("@/composables/useAuth", () => ({
  useAuth: () => ({
    getAuthHeaders: () => ({ "X-Passphrase": "pp" }),
  }),
}));

describe("SelectWidget", () => {
  it("renders enum options and emits on change", async () => {
    const { wrapper, emitted } = mountWidget(SelectWidget, {
      schema: { type: "string", enum: ["a", "b", "c"] },
      modelValue: "a",
    });
    const opts = wrapper.findAll("option");
    expect(opts.length).toBeGreaterThanOrEqual(4); // placeholder + 3
    await wrapper.find("select").setValue("b");
    expect(emitted()?.[0]).toEqual(["b"]);
  });

  it("fetches dynamic options from x-options-url", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        ({
          ok: true,
          status: 200,
          json: async () => ({
            options: [
              { value: "x", label: "Apple" },
              { value: "y", label: "Banana" },
            ],
          }),
        }) as unknown as Response,
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { wrapper } = mountWidget(SelectWidget, {
        schema: { type: "string", enum: [], "x-options-url": "/api/things" },
        modelValue: "",
      });
      await flushPromises();
      expect(fetchMock).toHaveBeenCalled();
      const [calledUrl, init] = fetchMock.mock.calls[0]!;
      expect(calledUrl).toBe("/api/things");
      expect(new Headers(init?.headers).get("X-Passphrase")).toBe("pp");
      const opts = wrapper.findAll("option").map((o) => o.text());
      expect(opts.join(",")).toContain("Apple");
      expect(opts.join(",")).toContain("Banana");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to enum on failed fetch and displays error", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { wrapper } = mountWidget(SelectWidget, {
        schema: { type: "string", enum: ["a", "b"], "x-options-url": "/api/x" },
        modelValue: "",
      });
      await flushPromises();
      expect(wrapper.find(".widget-fetch-error").exists()).toBe(true);
      const labels = wrapper.findAll("option").map((o) => o.text());
      expect(labels.join(",")).toContain("a");
      expect(labels.join(",")).toContain("b");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("fetches again on a new options revision and ignores the overtaken answer", async () => {
    const answers: Array<(response: Response) => void> = [];
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => answers.push(resolve)));
    const answer = async (index: number, status: number, value: string) => {
      answers[index]!(new Response(JSON.stringify({ options: [{ value }] }), { status }));
      await flushPromises();
    };
    try {
      const { wrapper, context } = mountWidget(SelectWidget, {
        schema: { type: "string", enum: ["fallback"], "x-options-url": "/api/x" },
        modelValue: "",
      });
      const values = () => wrapper.findAll("option").map((option) => option.attributes("value"));
      context.optionsRevision++;
      await flushPromises();
      expect(answers).toHaveLength(2);
      await answer(1, 200, "new");
      await answer(0, 200, "old");
      expect(values()).toContain("new");
      expect(values()).not.toContain("old");

      context.optionsRevision++;
      await flushPromises();
      await answer(2, 500, "");
      expect(wrapper.find(".widget-fetch-error").exists()).toBe(true);
      expect(values()).toContain("fallback");
      expect(values()).not.toContain("new");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a saved value that is not among the fetched options", () => {
  beforeEach(() => {
    mockFetchJson({ options: [{ value: "new", label: "New" }] });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stays selected in a select until another one is chosen", async () => {
    const { wrapper, emitted } = mountWidget(SelectWidget, {
      schema: { type: "string", enum: [], "x-options-url": "/api/x" },
      modelValue: "gone",
    });
    await flushPromises();
    const select = wrapper.find("select");
    expect(select.element.value).toBe("gone");
    await select.setValue("new");
    expect(emitted()?.at(-1)).toEqual(["new"]);

    await wrapper.setProps({ modelValue: "new" });
    expect(select.element.value).toBe("new");
    expect(wrapper.find("option[value='gone']").exists()).toBe(false);
  });

  it("is a checked box in a multi-select, and stays away once removed", async () => {
    const { wrapper, emitted, context } = mountWidget(MultiSelectWidget, {
      schema: { type: "array", items: { type: "string", "x-options-url": "/api/x" } },
      modelValue: ["gone", "gone", "new"],
    });
    await flushPromises();
    const boxes = () => wrapper.findAll<HTMLInputElement>("input[type='checkbox']");
    const shown = () => boxes().map((box) => [box.element.value, box.element.checked]);
    expect(shown()).toEqual([
      ["new", true],
      ["gone", true],
    ]);
    await boxes()[1]!.setValue(false);
    expect(emitted()?.at(-1)).toEqual([["new"]]);

    await wrapper.setProps({ modelValue: ["new"] });
    expect(shown()).toEqual([["new", true]]);
    context.optionsRevision++;
    await flushPromises();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shown()).toEqual([["new", true]]);
  });
});

describe("MultiSelectWidget", () => {
  it("toggles selection from item.enum", async () => {
    const { wrapper, emitted } = mountWidget(MultiSelectWidget, {
      schema: { type: "array", items: { type: "string", enum: ["a", "b", "c"] } },
      modelValue: ["a"],
    });
    const boxes = wrapper.findAll("input[type='checkbox']");
    expect(boxes.length).toBe(3);
    // toggle "b"
    await boxes[1]!.setValue(true);
    const last = emitted()?.at(-1) as [string[]] | undefined;
    expect(last?.[0]).toEqual(["a", "b"]);
  });

  it("loads options from items.x-options-url", async () => {
    const fetchMock = vi.fn(
      async () =>
        ({
          ok: true,
          json: async () => ({
            options: [
              { value: "x", label: "X" },
              { value: "y", label: "Y" },
            ],
          }),
        }) as unknown as Response,
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { wrapper } = mountWidget(MultiSelectWidget, {
        schema: {
          type: "array",
          items: { type: "string", "x-options-url": "/api/o" },
        },
        modelValue: [],
      });
      await flushPromises();
      expect(fetchMock).toHaveBeenCalled();
      expect(wrapper.findAll("input[type='checkbox']").length).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("ComboboxWidget", () => {
  beforeEach(() => {
    mockFetchJson({ options: [] });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders datalist and emits typed value", async () => {
    const { wrapper, emitted } = mountWidget(ComboboxWidget, {
      schema: { type: "string", "x-options-url": "/api/opt" },
      modelValue: "",
    });
    await wrapper.find("input").setValue("typed");
    expect(emitted()?.[0]).toEqual(["typed"]);
    expect(wrapper.find("datalist").exists()).toBe(true);
  });
});
