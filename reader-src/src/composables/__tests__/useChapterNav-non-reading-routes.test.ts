// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { nextTick, reactive, ref } from "vue";
import { useChapterNav } from "@/composables/useChapterNav";

const mocks = vi.hoisted(() => ({ path: "/", name: "", replace: vi.fn() }));

const route = reactive<{ params: Record<string, string> }>({ params: {} });

vi.mock("vue-router", () => ({ useRoute: () => route }));
vi.mock("@/router", () => ({
  default: {
    currentRoute: {
      get value() {
        return { path: mocks.path, name: mocks.name };
      },
    },
    replace: mocks.replace,
  },
}));
vi.mock("@/composables/useWebSocket", () => ({
  useWebSocket: () => ({
    isConnected: ref(true),
    isAuthenticated: ref(true),
    send: vi.fn(),
    onMessage: vi.fn(() => vi.fn()),
  }),
}));

const chapters = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ number: i + 1, content: `chapter ${i + 1}` }));

describe("useChapterNav on a page that is no reading page", () => {
  it.each(["/settings/lore", "/tools/new-series"])("%s stays open", async (path) => {
    const respond = (count: number) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(Response.json(chapters(count)))),
      );
    const nav = useChapterNav();
    mocks.path = "/series/long/chapter/1";
    respond(5);
    await nav.loadFromBackend("series", "long");
    nav.goToLast();
    await nextTick();
    expect(mocks.replace).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: { series: "series", story: "long", chapter: "5" } }),
    );

    mocks.path = path;
    mocks.replace.mockClear();
    respond(2);
    await nav.loadFromBackend("series", "short", undefined, { syncRoute: false });
    await nextTick();
    expect(nav.folderName.value).toBe("series / short");
    expect(nav.currentIndex.value).toBe(0);

    // The server announces new chapters while the page is open.
    await nav.reloadToLast();
    await nextTick();
    expect(nav.currentIndex.value).toBe(1);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it.each([2, 6])(
    "returns to the last page after loading a story of %i chapters",
    async (count) => {
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string) =>
          Promise.resolve(Response.json(chapters(url.includes("/other/") ? count : 5))),
        ),
      );
      const nav = useChapterNav();
      const params = { series: "series", story: "read", chapter: "5" };
      mocks.path = "/series/read/chapter/5";
      route.params = params;
      await vi.waitFor(() => expect(nav.currentContent.value).toBe("chapter 5"));

      mocks.path = "/settings/lore";
      route.params = {};
      await nav.loadFromBackend("series", "other", undefined, { syncRoute: false });
      await nextTick();
      expect(nav.folderName.value).toBe("series / other");

      mocks.replace.mockClear();
      mocks.path = "/series/read/chapter/5";
      route.params = { ...params };
      await vi.waitFor(() => expect(nav.chapters.value).toHaveLength(5));
      await nextTick();
      expect(nav.folderName.value).toBe("series / read");
      expect(nav.currentIndex.value).toBe(4);
      for (const [target] of mocks.replace.mock.calls) expect(target.params).toEqual(params);
    },
  );

  it.each(["settings", "tools"])(
    "still follows the chapters of a series named %s",
    async (name) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(Response.json(chapters(3)))),
      );
      const nav = useChapterNav();
      mocks.path = `/${name}/story/chapter/1`;
      mocks.name = "chapter";
      await nav.loadFromBackend(name, "story");
      mocks.replace.mockClear();
      nav.next();
      await nextTick();
      mocks.name = "";
      expect(mocks.replace).toHaveBeenCalledWith(
        expect.objectContaining({ params: { series: name, story: "story", chapter: "2" } }),
      );
    },
  );
});
