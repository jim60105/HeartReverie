import { stubSessionStorage } from "@/__tests__/setup";
import { chapter, forDisplay, sharedTags } from "@/__tests__/strip-tags";

function mockFetch(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(body),
        headers: new Headers(),
      }),
    ),
  );
}

describe("usePlugins", () => {
  beforeEach(() => {
    vi.resetModules();
    stubSessionStorage();
    mockFetch([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function getPlugins() {
    const mod = await import("@/composables/usePlugins");
    return mod.usePlugins();
  }

  it("initial state: not settled, empty plugins", async () => {
    const p = await getPlugins();
    expect(p.pluginsReady.value).toBe(false);
    expect(p.pluginsSettled.value).toBe(false);
    expect(p.plugins.value).toEqual([]);
  });

  it("initPlugins fetches plugin list", async () => {
    mockFetch([{ name: "test-plugin", hasFrontendModule: false }]);
    const p = await getPlugins();
    await p.initPlugins();
    expect(fetch).toHaveBeenCalled();
    expect(p.plugins.value).toHaveLength(1);
    expect(p.pluginsReady.value).toBe(true);
    expect(p.pluginsSettled.value).toBe(true);
  });

  it("reports the plugins whose saved settings cannot be read", async () => {
    const notify = vi.fn();
    vi.doMock("@/composables/useNotification", () => ({ useNotification: () => ({ notify }) }));
    try {
      const plugin = (name: string, settingsUnreadable: boolean) => ({
        name,
        displayName: `外掛 ${name}`,
        hasSettings: true,
        settings: {},
        settingsUnreadable,
      });
      mockFetch([plugin("a", true), plugin("b", false)]);
      await (await getPlugins()).initPlugins();
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify.mock.calls[0]![0].level).toBe("warning");
      expect(notify.mock.calls[0]![0].body).toContain("外掛 a");
      expect(notify.mock.calls[0]![0].body).not.toContain("外掛 b");
    } finally {
      vi.doUnmock("@/composables/useNotification");
    }
  });

  it("initPlugins only runs once", async () => {
    mockFetch([]);
    const p = await getPlugins();
    await p.initPlugins();
    await p.initPlugins();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("applyDisplayStrip returns text unchanged when no patterns", async () => {
    const p = await getPlugins();
    expect(p.applyDisplayStrip("hello world")).toBe("hello world");
  });

  it("applyDisplayStrip removes matching tags after init", async () => {
    mockFetch([
      {
        name: "strip-test",
        hasFrontendModule: false,
        displayStripTags: ["custom"],
      },
    ]);
    const p = await getPlugins();
    await p.initPlugins();
    const result = p.applyDisplayStrip("before <custom>inner</custom> after");
    expect(result).toBe("before  after");
  });

  it("displayStripTags handles regex patterns", async () => {
    mockFetch([
      {
        name: "regex-test",
        hasFrontendModule: false,
        displayStripTags: ["/<test>[\\s\\S]*?<\\/test>/"],
      },
    ]);
    const p = await getPlugins();
    await p.initPlugins();
    const result = p.applyDisplayStrip("before <test>data</test> after");
    expect(result).toBe("before  after");
  });

  it("strips every display match and keeps prompt-only text beside an invalid rule", async () => {
    mockFetch([
      {
        name: "flags",
        hasFrontendModule: false,
        promptStripTags: [...sharedTags, "prompt"],
        displayStripTags: [...sharedTags, "/keep|\\k<missing>/", "screen"],
      },
    ]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const p = await getPlugins();
      await p.initPlugins();
      expect(p.applyDisplayStrip(chapter)).toBe(forDisplay);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("applies the flags of each displayStripTags entry to that entry only", async () => {
    mockFetch([
      {
        name: "flags",
        hasFrontendModule: false,
        displayStripTags: [
          "plain",
          "/exact/g",
          "/loose/i",
          "/^line$/gm",
          "/dot.all/s",
          "/V\\\\1/",
          "/W[\\1-]/",
          "/X\\d\\x31\\u0031[\\]\\1]\\0?/",
        ],
      },
    ]);
    const p = await getPlugins();
    await p.initPlugins();
    expect(p.applyDisplayStrip("<PLAIN>x</plain>-exact-Exact-exact")).toBe("--Exact-");
    expect(p.applyDisplayStrip("loose-LOOSE")).toBe("-");
    expect(p.applyDisplayStrip("a\nline\nLINE")).toBe("a\n\nLINE");
    expect(p.applyDisplayStrip("dot\nall Dot\nall")).toBe(" Dot\nall");
    // Escaped backslashes, character classes and other escapes are no numbered back-references.
    expect(p.applyDisplayStrip("V\\1 W- X511]")).toBe("  ");
  });

  it.each([
    ["an empty pattern", "//g"],
    ["a pattern without an end", "/kept"],
    ["an invalid pattern", "/[kept/"],
    ["an unsupported flag", "/kept/u"],
    ["a repeated flag", "/kept/gg"],
    ["a named back-reference without its group", "/kept|\\k<missing>/"],
    ["a numbered back-reference", "/(kep)t|(x)\\2/"],
    ["a pattern that takes too long", "/(a+)+(b+)+c|kept/"],
  ])("skips %s in displayStripTags with a warning", async (_kind, tag) => {
    mockFetch([{ name: "bad", hasFrontendModule: false, displayStripTags: [tag, "good"] }]);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = await getPlugins();
    await p.initPlugins();
    expect(p.applyDisplayStrip("kept<good>x</good>")).toBe("kept");
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("handles plugins with no displayStripTags", async () => {
    mockFetch([{ name: "no-strip", hasFrontendModule: false }]);
    const p = await getPlugins();
    await p.initPlugins();
    expect(p.applyDisplayStrip("unchanged")).toBe("unchanged");
  });

  it("exports FrontendHookDispatcher class", async () => {
    const mod = await import("@/composables/usePlugins");
    expect(mod.FrontendHookDispatcher).toBeDefined();
  });

  it("warns but does not throw on fetch errors during initPlugins", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("network"))),
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = await getPlugins();
    // Should not throw
    await p.initPlugins();
    expect(p.plugins.value).toEqual([]);
    expect(p.pluginsReady.value).toBe(false);
    expect(p.pluginsSettled.value).toBe(true);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  // Regression: a plugin-settings:changed event for a plugin with rendering
  // contribution must trigger notifyRenderInvalidated() (renderEpoch-only
  // bump) and NOT forceTokenRemount() (which would remount the v-html DOM
  // and snap the reader's scroll position).
  it("plugin-settings:changed triggers notifyRenderInvalidated, NOT forceTokenRemount", async () => {
    vi.useFakeTimers();
    const notifySpy = vi.fn();
    const forceSpy = vi.fn();
    vi.doMock("@/composables/useChapterNav", () => ({
      useChapterNav: () => ({
        notifyRenderInvalidated: notifySpy,
        forceTokenRemount: forceSpy,
      }),
    }));

    mockFetch([{ name: "render-plugin", hasFrontendModule: true }]);
    const p = await getPlugins();
    await p.initPlugins();

    const { emitEvent } = await import("@/lib/event-bus");
    emitEvent("plugin-settings:changed", {
      name: "render-plugin",
      settings: { foo: "bar" },
    });

    // Advance past the 50ms debounce, then flush microtasks for the dynamic
    // import to resolve.
    await vi.advanceTimersByTimeAsync(60);
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    // Allow the dynamically-imported module's promise chain to resolve.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(forceSpy).not.toHaveBeenCalled();

    vi.doUnmock("@/composables/useChapterNav");
  });
});

describe("usePlugins - CSS injection", () => {
  beforeEach(() => {
    vi.resetModules();
    stubSessionStorage();
    document.head.querySelectorAll("link[data-plugin]").forEach((el) => {
      el.remove();
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.head.querySelectorAll("link[data-plugin]").forEach((el) => {
      el.remove();
    });
  });

  async function getPlugins() {
    const mod = await import("@/composables/usePlugins");
    return mod.usePlugins();
  }

  it("injects link elements for plugins with frontendStyles", async () => {
    mockFetch([
      {
        name: "styled",
        hasFrontendModule: false,
        frontendStyles: ["/plugins/styled/styles.css"],
      },
    ]);
    const p = await getPlugins();
    await p.initPlugins();
    const link = document.head.querySelector<HTMLLinkElement>(
      'link[href="/plugins/styled/styles.css"]',
    );
    expect(link).not.toBeNull();
    expect(link?.rel).toBe("stylesheet");
  });

  it("sets data-plugin attribute on injected links", async () => {
    mockFetch([
      {
        name: "my-plugin",
        hasFrontendModule: false,
        frontendStyles: ["/plugins/my-plugin/a.css"],
      },
    ]);
    const p = await getPlugins();
    await p.initPlugins();
    const link = document.head.querySelector<HTMLLinkElement>(
      'link[href="/plugins/my-plugin/a.css"]',
    );
    expect(link?.dataset.plugin).toBe("my-plugin");
  });

  it("deduplicates identical hrefs across plugins", async () => {
    mockFetch([
      {
        name: "p1",
        hasFrontendModule: false,
        frontendStyles: ["/plugins/shared/s.css", "/plugins/shared/s.css"],
      },
      {
        name: "p2",
        hasFrontendModule: false,
        frontendStyles: ["/plugins/shared/s.css"],
      },
    ]);
    const p = await getPlugins();
    await p.initPlugins();
    const links = document.head.querySelectorAll('link[href="/plugins/shared/s.css"]');
    expect(links.length).toBe(1);
  });

  it("onerror handler removes the link element", async () => {
    mockFetch([
      {
        name: "broken",
        hasFrontendModule: false,
        frontendStyles: ["/plugins/broken/missing.css"],
      },
    ]);
    const p = await getPlugins();
    await p.initPlugins();
    const link = document.head.querySelector<HTMLLinkElement>(
      'link[href="/plugins/broken/missing.css"]',
    );
    expect(link).not.toBeNull();
    link?.onerror?.(new Event("error"));
    expect(document.head.querySelector('link[href="/plugins/broken/missing.css"]')).toBeNull();
  });

  it("skips plugins without frontendStyles", async () => {
    mockFetch([{ name: "no-styles", hasFrontendModule: false }]);
    const p = await getPlugins();
    await p.initPlugins();
    expect(document.head.querySelectorAll('link[data-plugin="no-styles"]').length).toBe(0);
  });
});
