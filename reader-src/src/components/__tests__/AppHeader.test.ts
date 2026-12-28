import { ref } from "vue";
import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AppHeader from "@/components/AppHeader.vue";

const mockRouter = { push: vi.fn() };
const currentIndexRef = ref(0);
const totalChaptersRef = ref(3);
const chaptersRef = ref([
  { number: 1, content: "" },
  { number: 2, content: "" },
  { number: 3, content: "" },
]);
const isFirstRef = ref(true);
const isLastRef = ref(false);
const folderNameRef = ref("test-folder");
const backendContextRef = ref({
  series: "test-series" as string | null,
  story: "test-story" as string | null,
  isBackendMode: true,
});

const nextMock = vi.fn();
const previousMock = vi.fn();
const goToFirstMock = vi.fn();
const goToLastMock = vi.fn();
const reloadToLastMock = vi.fn().mockResolvedValue(undefined);

vi.mock("vue-router", () => ({
  useRouter: () => mockRouter,
  useRoute: () => ({ fullPath: "/", path: "/" }),
}));

vi.mock("@/router", () => ({
  toolsChildren: [],
  default: {},
}));

vi.mock("@/composables/useChapterNav", () => ({
  useChapterNav: () => ({
    currentIndex: currentIndexRef,
    chapters: chaptersRef,
    totalChapters: totalChaptersRef,
    isFirst: isFirstRef,
    isLast: isLastRef,
    folderName: folderNameRef,
    next: nextMock,
    previous: previousMock,
    goToFirst: goToFirstMock,
    goToLast: goToLastMock,
    reloadToLast: reloadToLastMock,
    getBackendContext: () => backendContextRef.value,
  }),
}));

vi.mock("@/components/StorySelector.vue", () => ({
  default: { template: "<div class='story-selector-stub'></div>" },
}));

describe("AppHeader", () => {
  beforeEach(() => {
    currentIndexRef.value = 0;
    totalChaptersRef.value = 3;
    isFirstRef.value = true;
    isLastRef.value = false;
    folderNameRef.value = "test-folder";
    backendContextRef.value = {
      series: "test-series",
      story: "test-story",
      isBackendMode: true,
    };
    mockRouter.push.mockReset();
    nextMock.mockReset();
    previousMock.mockReset();
    goToFirstMock.mockReset();
    goToLastMock.mockReset();
    reloadToLastMock.mockReset();
  });

  it("does NOT render any 選擇資料夾 / folder-picker button", () => {
    const wrapper = mount(AppHeader);
    expect(wrapper.text()).not.toContain("選擇資料夾");
    expect(wrapper.text()).not.toContain("📂");
  });

  it("shows controls and navigates to settings in backend mode", async () => {
    const wrapper = mount(AppHeader);
    expect(wrapper.text()).toContain("1 / 3");

    const settingsBtn = wrapper.findAll("button").find((b) => b.text() === "⚙️");
    expect(settingsBtn).toBeTruthy();
    await settingsBtn!.trigger("click");
    expect(mockRouter.push).toHaveBeenCalledWith({ name: "settings-prompt-editor" });
  });

  it("reload button calls reloadToLast", async () => {
    const wrapper = mount(AppHeader);
    const reloadBtn = wrapper.findAll("button").find((b) => b.text() === "🔄");
    expect(reloadBtn).toBeTruthy();

    await reloadBtn!.trigger("click");
    expect(reloadToLastMock).toHaveBeenCalledTimes(1);
  });

  it("hides nav cluster when no chapters are loaded", () => {
    totalChaptersRef.value = 0;
    backendContextRef.value = { series: null, story: null, isBackendMode: false };

    const wrapper = mount(AppHeader);
    expect(wrapper.findAll("button").find((b) => b.text() === "🔄")).toBeUndefined();
    expect(wrapper.text()).not.toContain("上一章");
    expect(wrapper.text()).not.toContain("下一章");
    expect(wrapper.text()).not.toContain("⇇");
    expect(wrapper.text()).not.toContain("⇉");
  });

  it("renders ⇇ and ⇉ jump buttons with correct tooltips and aria-labels", () => {
    isFirstRef.value = false;
    isLastRef.value = false;
    const wrapper = mount(AppHeader);

    const firstBtn = wrapper.findAll("button").find((b) => b.text() === "⇇");
    const lastBtn = wrapper.findAll("button").find((b) => b.text() === "⇉");
    expect(firstBtn).toBeTruthy();
    expect(lastBtn).toBeTruthy();
    expect(firstBtn!.attributes("title")).toBe("第一章");
    expect(firstBtn!.attributes("aria-label")).toBe("第一章");
    expect(lastBtn!.attributes("title")).toBe("最後一章");
    expect(lastBtn!.attributes("aria-label")).toBe("最後一章");
  });

  it("invokes goToFirst when ⇇ is clicked and goToLast when ⇉ is clicked", async () => {
    isFirstRef.value = false;
    isLastRef.value = false;
    const wrapper = mount(AppHeader);

    await wrapper
      .findAll("button")
      .find((b) => b.text() === "⇇")!
      .trigger("click");
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "⇉")!
      .trigger("click");

    expect(goToFirstMock).toHaveBeenCalledTimes(1);
    expect(goToLastMock).toHaveBeenCalledTimes(1);
  });

  it("disables ⇇ when isFirst is true and ⇉ when isLast is true", async () => {
    isFirstRef.value = true;
    isLastRef.value = false;
    let wrapper = mount(AppHeader);
    const firstBtn = wrapper.findAll("button").find((b) => b.text() === "⇇");
    expect(firstBtn!.attributes("disabled")).toBeDefined();
    await firstBtn!.trigger("click");
    expect(goToFirstMock).not.toHaveBeenCalled();

    isFirstRef.value = false;
    isLastRef.value = true;
    wrapper = mount(AppHeader);
    const lastBtn = wrapper.findAll("button").find((b) => b.text() === "⇉");
    expect(lastBtn!.attributes("disabled")).toBeDefined();
    await lastBtn!.trigger("click");
    expect(goToLastMock).not.toHaveBeenCalled();
  });

  it("renders both ⇇ and ⇉ disabled when story has exactly 1 chapter", () => {
    totalChaptersRef.value = 1;
    currentIndexRef.value = 0;
    isFirstRef.value = true;
    isLastRef.value = true;
    const wrapper = mount(AppHeader);
    const firstBtn = wrapper.findAll("button").find((b) => b.text() === "⇇");
    const lastBtn = wrapper.findAll("button").find((b) => b.text() === "⇉");
    expect(firstBtn).toBeTruthy();
    expect(lastBtn).toBeTruthy();
    expect(firstBtn!.attributes("disabled")).toBeDefined();
    expect(lastBtn!.attributes("disabled")).toBeDefined();
  });

  it("renders the navigation cluster in fixed left-to-right order", () => {
    isFirstRef.value = false;
    isLastRef.value = false;
    const wrapper = mount(AppHeader);
    const navTexts = wrapper
      .findAll("button")
      .map((b) => b.text())
      .filter((t) => ["⇇", "← 上一章", "下一章 →", "⇉"].includes(t));
    expect(navTexts).toEqual(["⇇", "← 上一章", "下一章 →", "⇉"]);
  });

  it("triggers previous/next navigation buttons", async () => {
    isFirstRef.value = false;
    isLastRef.value = false;
    const wrapper = mount(AppHeader);

    await wrapper
      .findAll("button")
      .find((b) => b.text().includes("上一章"))!
      .trigger("click");
    await wrapper
      .findAll("button")
      .find((b) => b.text().includes("下一章"))!
      .trigger("click");

    expect(previousMock).toHaveBeenCalledTimes(1);
    expect(nextMock).toHaveBeenCalledTimes(1);
  });

  // Mobile-responsive structural guardrails. Note: jsdom does NOT evaluate
  // scoped CSS media queries / flex layout, so these tests assert structure
  // (DOM presence, class hooks, source-text rules) — not real responsive
  // behaviour. Authoritative responsive verification lives in agent-browser
  // smoke tests (see openspec change `mobile-responsive-layout`, tasks 5.4–5.5).
  describe("mobile-responsive guardrails", () => {
    it("does NOT render the deleted ☰ hamburger button", () => {
      const wrapper = mount(AppHeader);
      expect(wrapper.find(".hamburger-btn").exists()).toBe(false);
      const hamburger = wrapper.findAll("button").find((b) => b.text().trim() === "☰");
      expect(hamburger).toBeUndefined();
    });

    it("renders the folder-name breadcrumb on default (desktop) viewport", () => {
      folderNameRef.value = "my-folder";
      const wrapper = mount(AppHeader);
      const folder = wrapper.find(".folder-name");
      expect(folder.exists()).toBe(true);
      expect(folder.text()).toBe("my-folder");
    });

    it("tags ⇇ and ⇉ buttons with the header-btn--boundary class hook", () => {
      isFirstRef.value = false;
      isLastRef.value = false;
      const wrapper = mount(AppHeader);
      const firstBtn = wrapper.findAll("button").find((b) => b.text() === "⇇");
      const lastBtn = wrapper.findAll("button").find((b) => b.text() === "⇉");
      expect(firstBtn!.classes()).toContain("header-btn--boundary");
      expect(lastBtn!.classes()).toContain("header-btn--boundary");

      // Sanity check: 🔄 and ⚙️ are NOT tagged with the boundary hook so
      // they stay visible at mobile widths.
      const reloadBtn = wrapper.findAll("button").find((b) => b.text() === "🔄");
      const settingsBtn = wrapper.findAll("button").find((b) => b.text() === "⚙️");
      expect(reloadBtn!.classes()).not.toContain("header-btn--boundary");
      expect(settingsBtn!.classes()).not.toContain("header-btn--boundary");
    });

    // regression: do not delete — guards the mobile media-query body.
    it("declares the @media (max-width: 767px) rule with all three required selectors", () => {
      // Resolve from this test file location. Node ≥ 22 exposes
      // `import.meta.filename`; for older runtimes, fall back to
      // `fileURLToPath(import.meta.url)` (more robust than `.pathname`
      // for URL-encoded characters and non-POSIX paths).
      const testFilePath =
        (import.meta as { filename?: string }).filename ?? fileURLToPath(import.meta.url);
      const sfcPath = resolve(dirname(testFilePath), "..", "AppHeader.vue");
      const source = readFileSync(sfcPath, "utf8");
      const mobileBlockMatch = source.match(
        /@media\s*\(\s*max-width:\s*767px\s*\)\s*\{([\s\S]*?)\n\}/,
      );
      expect(mobileBlockMatch).not.toBeNull();
      const body = mobileBlockMatch![1]!;
      expect(body).toMatch(/\.header-row\s*\{[^}]*flex-wrap:\s*nowrap/);
      expect(body).toMatch(/\.folder-name\s*\{[^}]*display:\s*none/);
      expect(body).toMatch(/\.header-btn--boundary\s*\{[^}]*display:\s*none/);
    });

    // regression: do not delete — guards the always-on white-space:nowrap
    // rule that prevents chapter button labels and the progress text from
    // wrapping internally when flex-shrink compresses them under
    // `flex-wrap: nowrap` at narrow viewports (see openspec change
    // `mobile-responsive-layout`, task 2.4).
    it("pins white-space: nowrap on .header-btn and .chapter-progress", () => {
      const testFilePath =
        (import.meta as { filename?: string }).filename ?? fileURLToPath(import.meta.url);
      const sfcPath = resolve(dirname(testFilePath), "..", "AppHeader.vue");
      const source = readFileSync(sfcPath, "utf8");
      // Match a top-level (non-media-nested) `.header-btn { ... white-space: nowrap ... }` rule.
      expect(source).toMatch(/\n\.header-btn\s*\{[^}]*white-space:\s*nowrap/);
      expect(source).toMatch(/\n\.chapter-progress\s*\{[^}]*white-space:\s*nowrap/);
    });
  });

  describe("chapter-list data attributes", () => {
    it("wraps chapter navigation in a <nav data-chapter-list> when chapters exist", () => {
      const wrapper = mount(AppHeader);
      const nav = wrapper.find("[data-chapter-list]");
      expect(nav.exists()).toBe(true);
      expect(nav.element.tagName).toBe("NAV");
    });

    it("does not render [data-chapter-list] when no chapters exist", () => {
      totalChaptersRef.value = 0;
      const wrapper = mount(AppHeader);
      expect(wrapper.find("[data-chapter-list]").exists()).toBe(false);
    });

    it("sets correct data-chapter-number on all 5 navigation elements at chapter 1 of 3", () => {
      currentIndexRef.value = 0;
      totalChaptersRef.value = 3;
      isFirstRef.value = true;
      isLastRef.value = false;
      const wrapper = mount(AppHeader);

      const firstBtn = wrapper.findAll("button").find((b) => b.text() === "⇇");
      const prevBtn = wrapper.findAll("button").find((b) => b.text().includes("上一章"));
      const progress = wrapper.find(".chapter-progress");
      const nextBtn = wrapper.findAll("button").find((b) => b.text().includes("下一章"));
      const lastBtn = wrapper.findAll("button").find((b) => b.text() === "⇉");

      expect(firstBtn!.attributes("data-chapter-number")).toBe("1");
      expect(prevBtn!.attributes("data-chapter-number")).toBe("1");
      expect(progress.attributes("data-chapter-number")).toBe("1");
      expect(nextBtn!.attributes("data-chapter-number")).toBe("2");
      expect(lastBtn!.attributes("data-chapter-number")).toBe("3");
    });

    it("sets correct data-chapter-number at chapter 2 of 3 (middle)", () => {
      currentIndexRef.value = 1;
      totalChaptersRef.value = 3;
      isFirstRef.value = false;
      isLastRef.value = false;
      const wrapper = mount(AppHeader);

      const firstBtn = wrapper.findAll("button").find((b) => b.text() === "⇇");
      const prevBtn = wrapper.findAll("button").find((b) => b.text().includes("上一章"));
      const progress = wrapper.find(".chapter-progress");
      const nextBtn = wrapper.findAll("button").find((b) => b.text().includes("下一章"));
      const lastBtn = wrapper.findAll("button").find((b) => b.text() === "⇉");

      expect(firstBtn!.attributes("data-chapter-number")).toBe("1");
      expect(prevBtn!.attributes("data-chapter-number")).toBe("1");
      expect(progress.attributes("data-chapter-number")).toBe("2");
      expect(nextBtn!.attributes("data-chapter-number")).toBe("3");
      expect(lastBtn!.attributes("data-chapter-number")).toBe("3");
    });

    it("sets correct data-chapter-number at last chapter (3 of 3)", () => {
      currentIndexRef.value = 2;
      totalChaptersRef.value = 3;
      isFirstRef.value = false;
      isLastRef.value = true;
      const wrapper = mount(AppHeader);

      const progress = wrapper.find(".chapter-progress");
      const prevBtn = wrapper.findAll("button").find((b) => b.text().includes("上一章"));
      const nextBtn = wrapper.findAll("button").find((b) => b.text().includes("下一章"));

      expect(progress.attributes("data-chapter-number")).toBe("3");
      expect(prevBtn!.attributes("data-chapter-number")).toBe("2");
      expect(nextBtn!.attributes("data-chapter-number")).toBe("3");
    });

    it("uses display: contents on [data-chapter-list] so nav children remain flex participants", () => {
      const testFilePath =
        (import.meta as { filename?: string }).filename ?? fileURLToPath(import.meta.url);
      const sfcPath = resolve(dirname(testFilePath), "..", "AppHeader.vue");
      const source = readFileSync(sfcPath, "utf8");
      expect(source).toMatch(/\[data-chapter-list\]\s*\{[^}]*display:\s*contents/);
    });
  });
});
