// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { flushPromises, mount } from "@vue/test-utils";
import PluginSettingsPage from "@/components/PluginSettingsPage.vue";
import { onEvent } from "@/lib/event-bus";

const notifyMock = vi.fn();

vi.mock("@/composables/useAuth", () => ({
  useAuth: () => ({
    getAuthHeaders: () => ({ "X-Passphrase": "pp" }),
  }),
}));

vi.mock("@/composables/useNotification", () => ({
  useNotification: () => ({ notify: notifyMock }),
}));

vi.mock("vue-router", () => ({
  useRoute: () => ({ params: { pluginName: "demo" } }),
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

interface FetchPlan {
  schema?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  schemaMeta?: Record<string, unknown>;
  validate?: { errors?: unknown[]; warnings?: unknown[] };
  put?: {
    status: number;
    body: { errors?: unknown[]; warnings?: unknown[]; detail?: string };
  };
  pluginsList?: Array<Record<string, unknown>>;
}

function installFetch(plan: FetchPlan): {
  putCalls: Array<{ url: string; body: unknown }>;
  putFn: ReturnType<typeof vi.fn>;
} {
  const putCalls: Array<{ url: string; body: unknown }> = [];
  const putFn = vi.fn();
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method || "GET").toUpperCase();
    if (method === "GET" && /\/api\/plugins\/?$/.test(url)) {
      return makeResponse(
        200,
        plan.pluginsList ?? [{ name: "demo", displayName: "示範外掛", hasSettings: true }],
      );
    }
    if (method === "GET" && url.endsWith("/settings-schema")) {
      return makeResponse(200, plan.schema ?? {});
    }
    if (method === "GET" && url.endsWith("/schema-meta")) {
      return makeResponse(
        200,
        plan.schemaMeta ?? {
          schemaVersion: 1,
          pathRoots: ["playground/lore/"],
          formats: ["path"],
        },
      );
    }
    if (method === "GET" && url.endsWith("/settings")) {
      return makeResponse(200, plan.settings ?? {});
    }
    if (method === "POST" && url.endsWith("/settings/validate")) {
      return makeResponse(200, plan.validate ?? { errors: [], warnings: [] });
    }
    if (method === "PUT" && url.endsWith("/settings")) {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      putCalls.push({ url, body });
      putFn(body);
      const p = plan.put ?? { status: 200, body: { errors: [], warnings: [] } };
      return makeResponse(p.status, p.body);
    }
    return makeResponse(404, { error: "not found" });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { putCalls, putFn };
}

function makeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe("PluginSettingsPage", () => {
  beforeEach(() => {
    notifyMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders schema-driven fields and saves successfully", async () => {
    installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string", title: "Greeting" } },
      },
      settings: { greeting: "hi" },
    });

    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    expect(wrapper.text()).toContain("Greeting");
    const input = wrapper.find("input[type='text']");
    expect((input.element as HTMLInputElement).value).toBe("hi");

    await input.setValue("hello");
    await wrapper.find("form").trigger("submit");
    await flushPromises();
    expect(notifyMock).toHaveBeenCalled();
  });

  it("renders top-level errors banner when PUT returns 400", async () => {
    installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string", minLength: 5 } },
      },
      settings: { greeting: "ok" },
      put: {
        status: 400,
        body: {
          errors: [
            {
              path: "greeting",
              keyword: "minLength",
              messageKey: "minLength",
              params: { minLength: 5 },
            },
          ],
          warnings: [],
        },
      },
    });

    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.find("input[type='text']").setValue("nope");
    await wrapper.find("form").trigger("submit");
    await flushPromises();
    expect(wrapper.find(".errors-banner").exists()).toBe(true);
    expect(wrapper.text()).toContain("不可少於 5");
  });

  it("renders warnings banner for warnings-only PUT", async () => {
    installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string" } },
      },
      settings: { greeting: "hi" },
      put: {
        status: 200,
        body: {
          errors: [],
          warnings: [
            {
              path: "other",
              keyword: "minimum",
              messageKey: "minimum",
              params: { minimum: 50 },
            },
          ],
        },
      },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.find("input[type='text']").setValue("changed");
    await wrapper.find("form").trigger("submit");
    await flushPromises();
    expect(wrapper.find(".warnings-banner").exists()).toBe(true);
    expect(wrapper.text()).toContain("不可小於 50");
    expect(notifyMock).toHaveBeenCalled();
  });

  it("renders the x-legacy-warnings banner from GET", async () => {
    installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string" } },
      },
      settings: {
        greeting: "hi",
        "x-legacy-warnings": [
          {
            path: "greeting",
            keyword: "pattern",
            messageKey: "pattern",
            params: { pattern: "^[A-Z]" },
          },
        ],
      },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    expect(wrapper.find(".legacy-warnings-banner").exists()).toBe(true);
    expect(wrapper.text()).toContain("不符合目前的 schema");
  });

  it("includes _changedPaths in the PUT body", async () => {
    const { putCalls } = installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string" } },
      },
      settings: { greeting: "hi" },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.find("input[type='text']").setValue("changed");
    await wrapper.find("form").trigger("submit");
    await flushPromises();
    expect(putCalls.length).toBe(1);
    const body = putCalls[0]!.body as { _changedPaths?: string[] };
    expect(body._changedPaths).toContain("greeting");
  });

  it("drops a pending live validation when the page unmounts", async () => {
    installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string" } },
      },
      settings: { greeting: "hi" },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await wrapper.find("input[type='text']").setValue("changed");
      expect(vi.getTimerCount()).toBe(1);
      wrapper.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores a validation answer that a newer validation has overtaken", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    const inner = globalThis.fetch;
    const answers: Array<(response: Response) => void> = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.endsWith("/settings/validate")
        ? new Promise<Response>((resolve) => answers.push(resolve))
        : inner(url, init),
    );
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      for (const value of ["bad", "good"]) {
        await wrapper.find("input[type='text']").setValue(value);
        vi.runAllTimers();
      }
    } finally {
      vi.useRealTimers();
    }
    expect(answers).toHaveLength(2);
    const error = { path: "greeting", keyword: "type", message: "x", params: {} };
    answers[1]!(makeResponse(200, { errors: [], warnings: [] }));
    await flushPromises();
    answers[0]!(makeResponse(200, { errors: [error], warnings: [] }));
    await flushPromises();
    expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
  });

  function dynamicForm(settings: Record<string, unknown>) {
    const plan: FetchPlan = {
      schema: {
        type: "object",
        "x-actions": [
          { id: "test", label: "Test", url: "/api/test", reloadOptionsOnSuccess: true },
        ],
        properties: {
          enabled: { type: "boolean", default: true },
          visible: { type: "boolean" },
          note: { type: "string" },
          models: {
            type: "array",
            "x-show-when": { field: "visible", equals: true },
            items: { type: "string", "x-options-url": "/api/plugins/demo/proxy/models" },
          },
          engine: { type: "string", "x-options-url": "/api/plugins/demo/proxy/engines" },
        },
      },
      settings: { visible: true, models: ["missing", "saved"], ...settings },
    };
    const { putFn } = installFetch(plan);
    const inner = globalThis.fetch;
    const lookups: Array<[string, string | null]> = [];
    const action = vi.fn(() => makeResponse(200, { ok: true }));
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === "/api/test") return action();
      if (url.includes("/proxy/")) {
        lookups.push([
          url.split("/").at(-1)!,
          new Headers(init?.headers).get("X-HeartReverie-Options-Intent"),
        ]);
        return makeResponse(200, { options: [{ value: `suggestion-${lookups.length}` }] });
      }
      const response = await inner(url, init);
      if (init?.method === "PUT" && response.ok) {
        const { _changedPaths, ...saved } = JSON.parse(String(init.body));
        plan.settings = saved;
      }
      return response;
    });
    return { lookups, action, putFn, plan };
  }

  function expectAutomaticRefresh(requests: Array<[string, string | null]>) {
    expect(requests).toHaveLength(2);
    expect(requests).toContainEqual(["engines", null]);
    expect(requests).toContainEqual(["models", null]);
  }

  it("persists unknown and re-entered values in selection order across refresh and reload", async () => {
    const { lookups, putFn } = dynamicForm({ enabled: true });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    const draft = wrapper.get(".ms-entry input");
    await draft.setValue("  Custom  ");
    await draft.trigger("keydown", { key: "Enter" });
    await wrapper.get("#f-note").setValue("edited");
    expectAutomaticRefresh(lookups);
    await wrapper.get(".action-item button").trigger("click");
    await flushPromises();
    expectAutomaticRefresh(lookups.slice(2));
    expect(wrapper.get<HTMLInputElement>("input[value=Custom]").element.checked).toBe(true);
    await wrapper.get("input[value=saved]").setValue(false);
    expect(wrapper.find("input[value=saved]").exists()).toBe(false);
    await draft.setValue("saved");
    await wrapper.get(".ms-entry button").trigger("click");
    expect(putFn).not.toHaveBeenCalled();
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    const models = ["missing", "Custom", "saved"];
    expect(putFn).toHaveBeenCalledWith(expect.objectContaining({ note: "edited", models }));
    wrapper.unmount();

    const reloaded = mount(PluginSettingsPage);
    await flushPromises();
    const checked = reloaded
      .findAll<HTMLInputElement>(".ms-options input")
      .filter((box) => box.element.checked);
    expect(checked.map((box) => box.element.value)).toEqual(models);
    await reloaded.get("input[value=Custom]").setValue(false);
    await reloaded.get("form").trigger("submit");
    await flushPromises();
    expect(putFn).toHaveBeenLastCalledWith(
      expect.objectContaining({ models: ["missing", "saved"] }),
    );
    reloaded.unmount();
  });

  it("gates remounts and actions on both enabled flags without saving or losing edits", async () => {
    const { lookups, action, putFn, plan } = dynamicForm({ enabled: false });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.get("#f-visible").setValue(false);
    expect(wrapper.find(".ms-entry").exists()).toBe(false);
    await wrapper.get("#f-visible").setValue(true);
    await wrapper.get(".ms-entry input").setValue("pending");
    await wrapper.get(".ms-entry button").trigger("click");
    await wrapper.get(".multi-select-widget .fetch-options").trigger("click");
    await flushPromises();
    expect(lookups).toEqual([["models", "manual"]]);
    expect(wrapper.get<HTMLInputElement>("#f-enabled").element.checked).toBe(false);
    expect(putFn).not.toHaveBeenCalled();
    await wrapper.get("#f-enabled").setValue(true);
    await wrapper.get(".action-item button").trigger("click");
    await flushPromises();
    expect(action).toHaveBeenCalledTimes(1);
    plan.put = { status: 500, body: {} };
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(lookups).toEqual([["models", "manual"]]);
    plan.put = undefined;
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expectAutomaticRefresh(lookups.slice(1));
    lookups.length = 0;
    await wrapper.get("#f-enabled").setValue(false);
    await wrapper.get(".action-item button").trigger("click");
    await flushPromises();
    expect(action).toHaveBeenCalledTimes(2);
    expect(lookups).toEqual([]);
    expect(wrapper.get<HTMLInputElement>("input[value=pending]").element.checked).toBe(true);
    await wrapper.get("#f-enabled").setValue(true);
    expectAutomaticRefresh(lookups);
    wrapper.unmount();
  });

  it("keeps lookups manual when write-only masking hides the saved switch", async () => {
    const { lookups, plan, putFn } = dynamicForm({ enabled: null });
    const fields = plan.schema!.properties as Record<string, unknown>;
    fields.enabled = { type: "boolean", writeOnly: true };
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.get("#f-enabled").setValue(true);
    await wrapper.get(".action-item button").trigger("click");
    await flushPromises();
    expect(lookups).toEqual([]);
    await wrapper.get(".multi-select-widget .fetch-options").trigger("click");
    await flushPromises();
    expect(lookups).toEqual([["models", "manual"]]);
    expect(putFn).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("waits for settings and stays idle after a failed load", async () => {
    const { lookups } = dynamicForm({});
    let finish!: (response: Response) => void;
    replaceSettings(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    expect(lookups).toEqual([]);
    finish(makeResponse(500, {}));
    await flushPromises();
    expect(wrapper.find(".error-message").exists()).toBe(true);
    expect(lookups).toEqual([]);
    wrapper.unmount();
  });

  it("serializes resets and pauses action refresh until a reset succeeds", async () => {
    const { lookups, action } = dynamicForm({ enabled: true });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    lookups.length = 0;
    let finish!: (response: Response) => void;
    const load = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    replaceSettings(load);
    const reset = wrapper.get<HTMLButtonElement>(".form-actions button[type=button]");
    await reset.trigger("click");
    await reset.trigger("click");
    expect(load).toHaveBeenCalledTimes(1);
    await wrapper.get(".action-item button").trigger("click");
    await flushPromises();
    finish(makeResponse(500, {}));
    await flushPromises();
    await wrapper.get(".action-item button").trigger("click");
    await flushPromises();
    expect(action).toHaveBeenCalledTimes(2);
    expect(lookups).toEqual([]);
    await reset.trigger("click");
    finish(makeResponse(200, { enabled: true, visible: true }));
    await flushPromises();
    expectAutomaticRefresh(lookups);
    wrapper.unmount();
  });

  it.each([
    [true, true, 2],
    [true, false, 1],
    [false, true, 1],
  ])(
    "after an action with ok=%s and reload=%s has fetched the options %i time(s)",
    async (ok, reloadOptionsOnSuccess, times) => {
      installFetch({
        schema: {
          type: "object",
          "x-actions": [{ id: "test", label: "Test", url: "/api/test", reloadOptionsOnSuccess }],
          properties: {
            nested: {
              type: "object",
              properties: { model: { type: "string", "x-options-url": "/api/options" } },
            },
            hosts: { type: "array", items: { type: "string" } },
          },
        },
        settings: { nested: { model: "saved" }, hosts: [] },
      });
      const inner = globalThis.fetch;
      let optionRequests = 0;
      vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
        if (url === "/api/test") return Promise.resolve(makeResponse(200, { ok }));
        if (url !== new URL("/api/options", location.href).href) return inner(url, init);
        optionRequests++;
        const value = `option-${optionRequests}`;
        return Promise.resolve(makeResponse(200, { options: [{ value, label: value }] }));
      });
      const wrapper = mount(PluginSettingsPage);
      await flushPromises();
      expect(optionRequests).toBe(1);
      await wrapper.find(".combobox-widget input").setValue("edited");
      await wrapper.find(".tag-input").setValue("half-typed");
      await wrapper.find(".action-item button").trigger("click");
      await flushPromises();
      expect(optionRequests).toBe(times);
      expect(wrapper.find("datalist option").attributes("value")).toBe(`option-${times}`);
      const value = (selector: string) =>
        (wrapper.find(selector).element as HTMLInputElement).value;
      expect(value(".combobox-widget input")).toBe("edited");
      expect(value(".tag-input")).toBe("half-typed");
    },
  );

  it("drops a validation that is still open when the user resets the form", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    const inner = globalThis.fetch;
    const answers: Array<(response: Response) => void> = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.endsWith("/settings/validate")
        ? new Promise<Response>((resolve) => answers.push(resolve))
        : inner(url, init),
    );
    vi.stubGlobal("confirm", () => true);
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    const input = () => wrapper.find("input[type='text']");
    const reset = () =>
      wrapper
        .findAll("button")
        .find((button) => button.text().includes("重設"))!
        .trigger("click");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await input().setValue("sent");
      vi.runAllTimers();
      await input().setValue("waiting");
      await reset();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expect(answers).toHaveLength(1);
    const error = { path: "greeting", keyword: "type", message: "x", params: {} };
    answers[0]!(makeResponse(200, { errors: [error], warnings: [] }));
    await flushPromises();
    expect((input().element as HTMLInputElement).value).toBe("hi");
    expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
  });

  it("drops an edit made while the reset loads, and its validation", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    const inner = globalThis.fetch;
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    let finishLoading = (): void => {};
    const answers: Array<(response: Response) => void> = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.endsWith("/settings/validate")
        ? new Promise<Response>((resolve) => answers.push(resolve))
        : new Promise<Response>((resolve) => (finishLoading = () => resolve(inner(url, init)))),
    );
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("重設"))!
      .trigger("click");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await wrapper.find("input[type='text']").setValue("typed too early");
      vi.runAllTimers();
    } finally {
      vi.useRealTimers();
    }
    expect(answers).toHaveLength(1);
    finishLoading();
    await flushPromises();
    const error = { path: "greeting", keyword: "type", message: "x", params: {} };
    answers[0]!(makeResponse(200, { errors: [error], warnings: [] }));
    await flushPromises();
    const input = wrapper.find("input[type='text']");
    expect((input.element as HTMLInputElement).value).toBe("hi");
    expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
    expect(notifyMock).not.toHaveBeenCalled();
  });

  const unreadable = () => makeResponse(409, { type: "plugin-settings:unreadable", detail: "x" });

  const failures: Array<[string, () => Promise<Response>, string]> = [
    ["answers with an error", async () => makeResponse(500, { detail: "x" }), "500"],
    ["cannot read the settings file", async () => unreadable(), "設定檔"],
    ["cannot be reached", () => Promise.reject(new TypeError("network")), ""],
  ];

  /** Lets `settings` answer the request for the saved settings. */
  function replaceSettings(settings: () => Promise<Response>): void {
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.endsWith("/settings") && !init?.method ? settings() : inner(url, init),
    );
  }

  it.each(failures)(
    "reports a reset when the server %s, and keeps the edits",
    async (_kind, settings, reason) => {
      installFetch({
        schema: { type: "object", properties: { greeting: { type: "string" } } },
        settings: { greeting: "hi" },
      });
      vi.stubGlobal("confirm", () => true);
      const wrapper = mount(PluginSettingsPage);
      await flushPromises();
      await wrapper.find("input[type='text']").setValue("edited");
      replaceSettings(settings);
      await wrapper
        .findAll("button")
        .find((button) => button.text().includes("重設"))!
        .trigger("click");
      await flushPromises();
      expect(notifyMock).toHaveBeenCalledTimes(1);
      const notification = notifyMock.mock.calls[0]![0];
      expect(notification.level).toBe("error");
      expect(notification.body).toContain("示範外掛");
      expect(notification.body).toContain(reason);
      const input = wrapper.find("input[type='text']");
      expect((input.element as HTMLInputElement).value).toBe("edited");
    },
  );

  it("reports no failed reset to a user who has left the page with the edits", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    let answer = (_response: Response): void => {};
    replaceSettings(() => new Promise((resolve) => (answer = resolve)));
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("重設"))!
      .trigger("click");
    wrapper.unmount();
    answer(makeResponse(500, {}));
    await flushPromises();
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it.each(failures)(
    "shows no form when the server %s on opening the page",
    async (_kind, settings, reason) => {
      installFetch({
        schema: { type: "object", properties: { greeting: { type: "string" } } },
      });
      replaceSettings(settings);
      const wrapper = mount(PluginSettingsPage);
      await flushPromises();
      expect(wrapper.find("form").exists()).toBe(false);
      expect(wrapper.get(".error-message").text()).toContain(reason);
    },
  );

  it("does not pass a new value of a write-only field to the plugins", async () => {
    const { putFn } = installFetch({
      schema: {
        type: "object",
        properties: {
          greeting: { type: "string" },
          password: { type: "string", writeOnly: true },
        },
      },
      settings: { greeting: "hello", password: null },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.get("input[type='password']").setValue("top-secret");

    const changed = vi.fn();
    const stop = onEvent("plugin-settings:changed", changed);
    // The form keeps the value, so saving again must not lose it.
    for (let i = 0; i < 2; i++) {
      await wrapper.get("form").trigger("submit");
      await flushPromises();
    }
    stop();
    expect(putFn.mock.calls.map(([body]) => body.password)).toEqual(["top-secret", "top-secret"]);
    const event = { name: "demo", settings: { greeting: "hello", password: null } };
    expect(changed.mock.calls).toEqual([[event], [event]]);
  });

  it("offers to set an unreadable settings file aside, and then shows the defaults", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "default" },
    });
    const inner = globalThis.fetch;
    let aside = false;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/settings") && !aside) return unreadable();
      if (url.endsWith("/settings/set-aside") && init?.method === "POST") {
        aside = true;
        return makeResponse(200, { backup: "config.json.bak-1" });
      }
      return inner(url, init);
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    expect(wrapper.find("form").exists()).toBe(false);

    const changed = vi.fn();
    const stop = onEvent("plugin-settings:changed", changed);
    await wrapper.get(".error-message button").trigger("click");
    await flushPromises();
    stop();
    expect(changed.mock.calls).toEqual([[{ name: "demo", settings: { greeting: "default" } }]]);
    expect(notifyMock.mock.calls[0]![0].body).toContain("config.json.bak-1");
    expect((wrapper.get("input[type='text']").element as HTMLInputElement).value).toBe("default");
  });

  it("keeps the page when the settings file cannot be set aside", async () => {
    installFetch({ schema: { type: "object", properties: {} } });
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/settings")) return unreadable();
      if (url.endsWith("/settings/set-aside")) return makeResponse(500, {});
      return inner(url, init);
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.get(".error-message button").trigger("click");
    await flushPromises();
    expect(notifyMock.mock.calls[0]![0].level).toBe("error");
    expect(wrapper.find(".error-message button").exists()).toBe(true);
  });

  it("names a new failure instead of the unreadable file it has set aside", async () => {
    installFetch({ schema: { type: "object", properties: {} } });
    const inner = globalThis.fetch;
    let aside = false;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/settings/set-aside")) {
        aside = true;
        return makeResponse(200, { backup: "config.json.bak-1" });
      }
      if (!url.endsWith("/settings")) return inner(url, init);
      if (aside) throw new TypeError("network");
      return unreadable();
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.get(".error-message button").trigger("click");
    await flushPromises();
    expect(wrapper.find("form").exists()).toBe(false);
    expect(wrapper.find(".error-message button").exists()).toBe(false);
    expect(wrapper.get(".error-message").text()).toContain("網路錯誤");
  });

  it("keeps the edits when the server refuses to overwrite an unreadable file", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.find("input[type='text']").setValue("edited");
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      init?.method === "PUT" ? unreadable() : inner(url, init),
    );
    await wrapper.find("form").trigger("submit");
    await flushPromises();
    expect(notifyMock.mock.calls[0]![0].level).toBe("error");
    expect(notifyMock.mock.calls[0]![0].body).toContain("設定檔");
    expect((wrapper.get("input[type='text']").element as HTMLInputElement).value).toBe("edited");
  });

  it("names the schema as the cause when neither it nor the settings load", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      makeResponse(url.endsWith("/settings-schema") ? 503 : 500, {}),
    );
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    expect(wrapper.get(".error-message").text()).toContain("503");
  });

  it.each([
    ["server", { status: 500, body: { detail: "disk full" } }, "disk full"],
    ["schema", { status: 400, body: { errors: [{ path: "greeting", keyword: "type" }] } }, ""],
  ])("reports a failed save (%s) and keeps the edits", async (_kind, put, reason) => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
      put,
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.find("input[type='text']").setValue("changed");
    await wrapper.find("form").trigger("submit");
    await flushPromises();
    expect(notifyMock).toHaveBeenCalledTimes(1);
    const notification = notifyMock.mock.calls[0]![0];
    expect(notification.level).toBe("error");
    expect(notification.body).toContain("示範外掛");
    expect(notification.body).toContain(reason);
    const input = wrapper.find("input[type='text']");
    expect((input.element as HTMLInputElement).value).toBe("changed");
  });

  it("reports a save that fails after the user has left the page", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    const inner = globalThis.fetch;
    let fail = (_reason: Error): void => {};
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? new Promise<Response>((_resolve, reject) => (fail = reject))
        : inner(url, init),
    );
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    await wrapper.find("form").trigger("submit");
    wrapper.unmount();
    expect(notifyMock).not.toHaveBeenCalled();
    fail(new TypeError("offline"));
    await flushPromises();
    expect(notifyMock).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
  });

  it("renders displayName from /api/plugins in heading and toast (uses slug for API URLs)", async () => {
    const { putCalls } = installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string" } },
      },
      settings: { greeting: "hi" },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    // Heading shows displayName, not slug
    expect(wrapper.find(".page-title").text()).toContain("示範外掛");
    expect(wrapper.find(".page-title").text()).not.toContain("demo 設定");

    await wrapper.find("input[type='text']").setValue("hello");
    await wrapper.find("form").trigger("submit");
    await flushPromises();

    // Toast body uses displayName
    expect(notifyMock).toHaveBeenCalled();
    const lastCall = notifyMock.mock.calls.at(-1)!;
    const payload = lastCall[0] as { body?: string };
    expect(payload.body).toContain("示範外掛");

    // API URLs continue to use the slug
    expect(putCalls[0]!.url).toContain("/api/plugins/demo/settings");
  });

  it("falls back to slug when /api/plugins omits the plugin entry", async () => {
    installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string" } },
      },
      settings: { greeting: "hi" },
      pluginsList: [],
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    expect(wrapper.find(".page-title").text()).toContain("demo");
  });
});
