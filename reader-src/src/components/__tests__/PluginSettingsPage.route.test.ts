// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import { onEvent } from "@/lib/event-bus";
import { settingsChildren } from "@/router";

const notify = vi.fn();
vi.mock("@/composables/useNotification", () => ({ useNotification: () => ({ notify }) }));

const schema = { type: "object", properties: { greeting: { type: "string" } } };
// Plugin B is missing here, so its page has to fall back to the plugin name.
const plugins = [{ name: "plugin-a", displayName: "外掛 A" }];
const invalid = { errors: [{ path: "greeting", keyword: "type", message: "x", params: {} }] };

function answer(url: string, method: string): unknown {
  if (url === "/api/plugins") return plugins;
  if (method !== "GET" || url.endsWith("/schema-meta")) return {};
  if (url.endsWith("/settings-schema")) return schema;
  return { greeting: url.includes("plugin-a") ? "from a" : "from b" };
}

/** Opens the settings of plugin A; `hold` keeps the matching responses back. */
async function openPluginA(hold: (request: string) => boolean = () => false) {
  const requests: string[] = [];
  const held: Array<(body?: unknown) => void> = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    requests.push(`${method} ${url}`);
    const response = (body: unknown) => new Response(JSON.stringify(body));
    if (!hold(`${method} ${url}`)) return Promise.resolve(response(answer(url, method)));
    return new Promise((resolve) => {
      held.push((body = answer(url, method)) => resolve(response(body)));
    });
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/settings", component: RouterView, children: settingsChildren }],
  });
  await router.push("/settings/plugins/plugin-a");
  const wrapper = mount(RouterView, { global: { plugins: [router] } });
  await flushPromises();
  const openPluginB = async () => {
    await router.push("/settings/plugins/plugin-b");
    await flushPromises();
  };
  const release = async (body?: unknown) => {
    for (const respond of held.splice(0)) respond(body);
    await flushPromises();
  };
  const greeting = () => wrapper.find("input[type='text']");
  return { wrapper, requests, held, openPluginB, release, greeting };
}

describe("switching between the settings of two plugins", () => {
  beforeEach(() => notify.mockReset());
  afterEach(() => vi.unstubAllGlobals());

  it("shows the name and the settings of the second plugin", async () => {
    const page = await openPluginA();
    expect(page.wrapper.find("h2").text()).toContain("外掛 A");
    await page.openPluginB();
    expect(page.wrapper.find("h2").text()).toContain("plugin-b");
    expect(page.wrapper.find("h2").text()).not.toContain("外掛 A");
    expect((page.greeting().element as HTMLInputElement).value).toBe("from b");
  });

  it("ignores settings of the first plugin that arrive late", async () => {
    const page = await openPluginA((request) => request.includes("plugin-a/"));
    await page.openPluginB();
    expect(page.held).not.toHaveLength(0);
    await page.release();
    expect((page.greeting().element as HTMLInputElement).value).toBe("from b");
  });

  it("drops a pending validation", async () => {
    const page = await openPluginA();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await page.greeting().setValue("changed");
      expect(vi.getTimerCount()).toBe(1);
      await page.openPluginB();
      vi.runAllTimers();
      expect(page.requests.filter((request) => request.endsWith("/validate"))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores a validation answer for the first plugin", async () => {
    const page = await openPluginA((request) => request.endsWith("/validate"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await page.greeting().setValue("changed");
      vi.runAllTimers();
    } finally {
      vi.useRealTimers();
    }
    await page.openPluginB();
    expect(page.held).toHaveLength(1);
    await page.release(invalid);
    expect(page.wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
  });

  it("attributes a save that finishes late to the first plugin", async () => {
    const changed = vi.fn();
    const stop = onEvent("plugin-settings:changed", changed);
    try {
      const page = await openPluginA((request) => request.startsWith("PUT "));
      await page.greeting().setValue("changed");
      await page.wrapper.find("form").trigger("submit");
      await page.greeting().setValue("typed after the save");
      await page.openPluginB();
      await page.release();
      expect(changed).toHaveBeenCalledWith({ name: "plugin-a", settings: { greeting: "changed" } });
      expect((page.greeting().element as HTMLInputElement).value).toBe("from b");
    } finally {
      stop();
    }
  });
});
