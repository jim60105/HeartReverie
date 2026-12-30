// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
//
// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { pendingResponse } from "@/__tests__/setup";
import App from "@/App.vue";
import AppHeader from "@/components/AppHeader.vue";
import { usePromptEditor } from "@/composables/usePromptEditor";
import { usePromptStatus } from "@/composables/usePromptStatus";

const authenticated = ref(false);
const passphrase = ref("test");
const load = vi.fn();
vi.mock("@/composables/useAuth", () => ({
  useAuth: () => ({
    passphrase,
    isAuthenticated: authenticated,
    getAuthHeaders: () => ({ "X-Passphrase": passphrase.value }),
    verify: async () => authenticated.value,
  }),
}));
vi.mock("vue-router", async (original) => ({
  ...(await original<typeof import("vue-router")>()),
  useRouter: () => ({}),
  useRoute: () => ({ path: "/s/n", params: { series: "s", story: "n" } }),
}));
vi.mock("@/composables/usePlugins", () => ({ usePlugins: () => ({ initPlugins: vi.fn() }) }));
vi.mock("@/composables/useTheme", () => ({ useTheme: () => ({ applyOnMount: vi.fn() }) }));
vi.mock("@/composables/useChapterNav", () => ({
  useChapterNav: () => ({ loadFromBackend: load, totalChapters: ref(0) }),
}));
vi.mock("@/composables/useWebSocket", () => ({ useWebSocket: () => ({ connect: vi.fn() }) }));
vi.mock("@/composables/useStorySelector", () => ({
  useStorySelector: () => ({ selectedSeries: ref(""), selectedStory: ref("") }),
}));

const stored = {
  readerOnly: true,
  restrictedSyntax: true,
  source: "default",
  promptRemapped: true,
};
function open() {
  return mount(App, {
    global: {
      stubs: { RouterView: AppHeader, StorySelector: true, ToolsMenu: true, ToastContainer: true },
    },
  });
}

afterEach(() => {
  authenticated.value = false;
  load.mockClear();
  vi.unstubAllGlobals();
});

it("loads status only after unlock and keeps mode, remapping and fallback independent", async () => {
  const request = vi.fn(async () => Response.json(stored));
  vi.stubGlobal("fetch", request);
  const app = open();
  await flushPromises();
  expect(request).not.toHaveBeenCalled();
  authenticated.value = true;
  app.getComponent({ name: "PassphraseGate" }).vm.$emit("unlocked");
  await flushPromises();
  expect(request).toHaveBeenCalledWith(
    "/api/prompt-status",
    expect.objectContaining({ headers: expect.any(Headers) }),
  );
  const notice = app.get('[role="status"]').text();
  expect(notice).toContain("唯讀");
  expect(notice).toContain("內建");
  expect(notice).toContain("容器");
  expect(notice).toContain("Vento");
  expect(load).toHaveBeenCalled();
  app.unmount();
});

it("continues reading after status fails and ignores stale and previous session responses", async () => {
  authenticated.value = true;
  const pending = pendingResponse();
  const previous = pendingResponse();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(Response.json({ ...stored, source: "unavailable" }))
      .mockReturnValueOnce(previous.promise),
  );
  const app = open();
  await flushPromises();
  expect(load).toHaveBeenCalled();
  expect(app.text()).not.toContain("可編寫");
  expect(app.text()).toContain("仍可閱讀");
  const { refresh, status } = usePromptStatus();
  const first = refresh();
  await refresh();
  pending.resolve(Response.json(stored));
  await first;
  expect(app.text()).toContain("無法讀取");
  const last = refresh();
  authenticated.value = false;
  previous.resolve(Response.json(stored));
  await last;
  expect(status.value).toBeNull();
  app.unmount();
});

it("updates stored source on save and reset and retains the draft on a read failure", async () => {
  authenticated.value = true;
  let source = "default";
  let failRead = false;
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url.endsWith("/api/prompt-status"))
      return Response.json({ ...stored, readerOnly: false, source });
    if (url.endsWith("/api/template")) {
      if (options.method === "PUT") source = "custom";
      if (options.method === "DELETE") source = "default";
      if (failRead) return Response.json({ detail: "read failed" }, { status: 500 });
      return Response.json({ content: '{{ message "user" }}hello{{ /message }}', source });
    }
    return Response.json([]);
  });
  const app = open();
  const editor = usePromptEditor();
  await flushPromises();
  expect(app.text()).toContain("可編寫");
  editor.cards.value[0]!.body = "draft";
  failRead = true;
  await editor.loadTemplate();
  expect(editor.loadError.value).toBeTruthy();
  expect(editor.cards.value[0]!.body).toBe("draft");
  failRead = false;
  await editor.save();
  await flushPromises();
  expect(app.text()).toContain("伺服器使用：自訂");
  expect(app.text()).toContain("容器");
  await editor.resetTemplate();
  await flushPromises();
  expect(app.text()).toContain("內建");
  app.unmount();
});
