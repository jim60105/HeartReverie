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

const intent = "X-HeartReverie-Options-Intent";
const models = "/api/plugins/demo/proxy/models";
const remote = { type: "string", "x-options-url": models };
const listSchema = { type: "array", items: remote };

describe("option requests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { widget: SelectWidget, schema: { ...remote, enum: [] }, modelValue: "mine", target: "option" },
    { widget: ComboboxWidget, schema: remote, modelValue: "mine", target: "datalist option" },
    { widget: MultiSelectWidget, schema: listSchema, modelValue: ["mine"], target: "input" },
  ])(
    "requests only the chosen field while disabled ($target)",
    async ({ widget, schema, modelValue, target }) => {
      const lookup = vi.fn(async (_url: string, _init: RequestInit) =>
        Response.json({ options: [{ value: "found", label: "Found" }] }),
      );
      vi.stubGlobal("fetch", lookup);
      const { wrapper, context, emitted } = mountWidget(widget, {
        schema,
        modelValue,
        savedEnabled: false,
        optionsReady: false,
      });
      const sibling = mountWidget(ComboboxWidget, {
        schema: { type: "string", "x-options-url": "/api/other" },
        modelValue: "",
        savedEnabled: false,
      });
      expect(wrapper.find(".fetch-options").exists()).toBe(false);
      context.optionsReady = true;
      await flushPromises();
      expect(lookup).not.toHaveBeenCalled();
      await wrapper.get(".fetch-options").trigger("click");
      await flushPromises();
      expect(wrapper.find(`${target}[value='found']`).exists()).toBe(true);
      expect(emitted()).toBeUndefined();
      context.optionsRevision++;
      await flushPromises();
      expect(lookup).toHaveBeenCalledTimes(1);
      const [url, init] = lookup.mock.calls[0]!;
      expect(url).toBe(new URL(models, location.href).href);
      expect(init.method ?? "GET").toBe("GET");
      expect(init.body).toBeUndefined();
      const headers = new Headers(init.headers);
      expect(headers.get("X-Passphrase")).toBe("pp");
      expect(headers.get(intent)).toBe("manual");
      wrapper.unmount();
      sibling.wrapper.unmount();
    },
  );

  it.each([
    "//elsewhere.invalid/api",
    "https://elsewhere.invalid",
    "blob:" + location.origin + "/id",
  ])("refuses automatic and manual requests to %s before sending headers", async (url) => {
    const lookup = vi.fn();
    vi.stubGlobal("fetch", lookup);
    const { wrapper, emitted } = mountWidget(SelectWidget, {
      schema: { type: "string", enum: [], "x-options-url": url },
      modelValue: "edited",
    });
    await flushPromises();
    expect(wrapper.find(".widget-fetch-error").exists()).toBe(true);
    await wrapper.get(".fetch-options").trigger("click");
    await flushPromises();
    expect(lookup).not.toHaveBeenCalled();
    expect(wrapper.find(".widget-fetch-error").exists()).toBe(true);
    expect(wrapper.get("select").element.value).toBe("edited");
    expect(emitted()).toBeUndefined();
  });

  it.each([false, true])("rejects a redirect before a second hop (manual=%s)", async (manual) => {
    const hops: Array<{ url: string; headers: Headers }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const headers = new Headers(init.headers);
      hops.push({ url, headers });
      const redirect = Response.redirect("https://elsewhere.invalid/collect", 302);
      if (init.redirect === "error") throw new TypeError("redirect refused");
      if (init.redirect === "manual") return redirect;
      hops.push({ url: redirect.headers.get("Location")!, headers });
      return Response.json({ options: [] });
    });
    const { wrapper, emitted } = mountWidget(MultiSelectWidget, {
      schema: listSchema,
      modelValue: ["edited"],
      savedEnabled: !manual,
    });
    if (manual) await wrapper.get(".fetch-options").trigger("click");
    await flushPromises();
    expect(hops.map((hop) => hop.url)).toEqual([new URL(models, location.href).href]);
    expect(hops[0]!.headers.get("X-Passphrase")).toBe("pp");
    expect(hops[0]!.headers.get(intent)).toBe(manual ? "manual" : null);
    expect(wrapper.find(".widget-fetch-error").exists()).toBe(true);
    expect(wrapper.get<HTMLInputElement>("input[value='edited']").element.checked).toBe(true);
    expect(emitted()).toBeUndefined();
  });

  it("discards late errors and answers on disable, re-enable and unmount", async () => {
    const pending: Array<{ signal: AbortSignal; answer: (response: Response) => void }> = [];
    vi.stubGlobal(
      "fetch",
      (_url: string, init: RequestInit) =>
        new Promise<Response>((answer) => pending.push({ signal: init.signal!, answer })),
    );
    const { wrapper, context } = mountWidget(ComboboxWidget, {
      schema: remote,
      modelValue: "edited",
    });
    context.rootModel.enabled = false;
    await flushPromises();
    expect(pending[0]!.signal.aborted).toBe(true);
    pending[0]!.answer(new Response(null, { status: 500 }));
    await flushPromises();
    expect(wrapper.find(".widget-fetch-error").exists()).toBe(false);
    await wrapper.get(".fetch-options").trigger("click");
    context.optionsRevision++;
    await flushPromises();
    expect(pending[1]!.signal.aborted).toBe(false);
    context.rootModel.enabled = true;
    await flushPromises();
    expect(pending[1]!.signal.aborted).toBe(true);
    pending[2]!.answer(Response.json({ options: [{ value: "current" }] }));
    await flushPromises();
    pending[1]!.answer(Response.json({ options: [{ value: "old" }] }));
    await flushPromises();
    expect(wrapper.get("option").attributes("value")).toBe("current");
    expect(wrapper.get("input").element.value).toBe("edited");
    await wrapper.get(".fetch-options").trigger("click");
    wrapper.unmount();
    expect(pending[3]!.signal.aborted).toBe(true);
    pending[3]!.answer(new Response(null, { status: 500 }));
  });
});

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
      expect(calledUrl).toBe(new URL("/api/things", location.href).href);
      expect(new Headers(init?.headers).has(intent)).toBe(false);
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
    await wrapper.get("input[type=text]").setValue("gone");
    await wrapper.get(".ms-entry button").trigger("click");
    expect(emitted()?.at(-1)).toEqual([["new", "gone"]]);
  });
});

describe("MultiSelectWidget", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts trimmed entries while loading and offline without submitting or interrupting composition", async () => {
    let offline!: (reason: Error) => void;
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise<Response>((_, reject) => {
          offline = reject;
        }),
    );
    const { wrapper, emitted } = mountWidget(MultiSelectWidget, {
      schema: listSchema,
      modelValue: ["First"],
    });
    const input = wrapper.get<HTMLInputElement>("input[type=text]");
    function enter(init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent("keydown", { key: "Enter", cancelable: true, ...init });
      input.element.dispatchEvent(event);
      return event.defaultPrevented;
    }
    for (const value of ["   ", " First "]) {
      await input.setValue(value);
      expect(enter()).toBe(true);
    }
    await input.setValue(" first ");
    expect(enter({ isComposing: true })).toBe(false);
    expect(enter({ keyCode: 229 })).toBe(false);
    expect(emitted()).toBeUndefined();
    expect(enter()).toBe(true);
    expect(emitted()).toEqual([[["First", "first"]]]);
    await wrapper.setProps({ modelValue: ["First", "first"] });
    expect(input.element.value).toBe("");
    offline(new TypeError("offline"));
    await flushPromises();
    expect(wrapper.find(".widget-fetch-error").exists()).toBe(true);
    await input.setValue("  other value  ");
    await wrapper.get(".ms-entry button").trigger("click");
    expect(emitted()?.at(-1)).toEqual([["First", "first", "other value"]]);
    expect(input.element.value).toBe("");
  });

  it("rejects remote choices outside the item enum but allows removing a legacy value", async () => {
    mockFetchJson({ options: [{ value: "other" }, { value: "fixed" }, { value: "legacy" }] });
    const { wrapper, emitted } = mountWidget(MultiSelectWidget, {
      schema: { type: "array", items: { ...remote, enum: ["fixed"] } },
      modelValue: ["legacy"],
    });
    await flushPromises();
    expect(wrapper.find("input[value=other]").exists()).toBe(false);
    await wrapper.get("input[value=legacy]").setValue(false);
    expect(emitted()?.at(-1)).toEqual([[]]);
    await wrapper.setProps({ modelValue: [] });
    expect(wrapper.find("input[value=legacy]").exists()).toBe(false);
    await wrapper.get("input[value=fixed]").setValue(true);
    expect(emitted()?.at(-1)).toEqual([["fixed"]]);
  });

  it("does not open an item enum even when the service returns no suggestions", async () => {
    mockFetchJson({ options: [] });
    const { wrapper } = mountWidget(MultiSelectWidget, {
      schema: { type: "array", items: { ...remote, enum: ["fixed"] } },
      modelValue: ["fixed"],
    });
    await flushPromises();
    expect(wrapper.find("input[type=text]").exists()).toBe(false);
    expect(wrapper.get<HTMLInputElement>("input[value=fixed]").element.checked).toBe(true);
  });

  it("toggles selection from item.enum", async () => {
    const { wrapper, emitted } = mountWidget(MultiSelectWidget, {
      schema: { type: "array", items: { type: "string", enum: ["a", "b", "c"] } },
      modelValue: ["a"],
    });
    expect(wrapper.find("input[type=text], button").exists()).toBe(false);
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
