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

import { ref } from "vue";
import { stubSessionStorage } from "@/__tests__/setup";

const wsConnected = ref(false);
const wsAuthenticated = ref(false);
const wsSend = vi.fn();
const wsHandlers: Record<string, (msg: Record<string, unknown>) => void> = {};
const wsOnMessage = vi.fn((type: string, handler: (msg: Record<string, unknown>) => void) => {
  wsHandlers[type] = handler;
  return vi.fn();
});

const usagePush = vi.fn();
const usageLoad = vi.fn(() => Promise.resolve());

vi.mock("@/composables/useWebSocket", () => ({
  useWebSocket: () => ({
    isConnected: wsConnected,
    isAuthenticated: wsAuthenticated,
    send: wsSend,
    onMessage: wsOnMessage,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

vi.mock("@/composables/useUsage", () => ({
  useUsage: () => ({
    records: ref([]),
    totals: ref({ promptTokens: 0, completionTokens: 0, totalTokens: 0, count: 0 }),
    currentKey: ref(""),
    load: usageLoad,
    pushRecord: usagePush,
    reset: vi.fn(),
  }),
}));

describe("useChatApi additional coverage", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    stubSessionStorage();
    wsConnected.value = false;
    wsAuthenticated.value = false;
    wsSend.mockClear();
    wsOnMessage.mockClear();
    usagePush.mockClear();
    usageLoad.mockClear();
    for (const key of Object.keys(wsHandlers)) delete wsHandlers[key];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function getApi() {
    const { useChatApi } = await import("@/composables/useChatApi");
    return useChatApi();
  }

  it("sendMessage WebSocket timeout aborts the server generation and resolves after chat:aborted", async () => {
    wsConnected.value = true;
    wsAuthenticated.value = true;

    const api = await getApi();
    const pending = api.sendMessage("s", "t", "m");
    const sent = wsSend.mock.calls[0]![0] as { id: string };

    await vi.advanceTimersByTimeAsync(900_000);
    expect(wsSend).toHaveBeenCalledWith({ type: "chat:abort", id: sent.id });

    wsHandlers["chat:aborted"]?.({ id: sent.id });
    expect(await pending).toBe(false);
    expect(api.errorMessage.value).toBe("請求逾時");
  });

  it("sendMessage WebSocket timeout gives up after the abort grace period", async () => {
    wsConnected.value = true;
    wsAuthenticated.value = true;

    const api = await getApi();
    const pending = api.sendMessage("s", "t", "m");

    await vi.advanceTimersByTimeAsync(900_000);
    expect(api.isLoading.value).toBe(true);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(await pending).toBe(false);
    expect(api.errorMessage.value).toBe("請求逾時");
    expect(api.isLoading.value).toBe(false);
  });

  it("resendMessage WebSocket handles delta + done and pushes usage", async () => {
    wsConnected.value = true;
    wsAuthenticated.value = true;

    const api = await getApi();
    const pending = api.resendMessage("s", "t", "msg");

    const sent = wsSend.mock.calls[0]![0] as { id: string };
    wsHandlers["chat:delta"]?.({ id: sent.id, content: "chunk" });
    expect(api.streamingContent.value).toBe("chunk");

    wsHandlers["chat:done"]?.({
      id: sent.id,
      usage: {
        chapter: 1,
        promptTokens: 1,
        completionTokens: 1,
        totalTokens: 2,
        model: "m",
        timestamp: "t",
      },
    });

    expect(await pending).toBe(true);
    expect(usagePush).toHaveBeenCalled();
  });

  it("resendMessage WebSocket handles error and aborted events", async () => {
    wsConnected.value = true;
    wsAuthenticated.value = true;

    const api = await getApi();
    const pendingError = api.resendMessage("s", "t", "msg");
    const sentError = wsSend.mock.calls[0]![0] as { id: string };
    wsHandlers["chat:error"]?.({ id: sentError.id });
    expect(await pendingError).toBe(false);
    expect(api.errorMessage.value).toBe("重送失敗");

    const pendingAbort = api.resendMessage("s", "t", "msg2");
    const sentAbort = wsSend.mock.calls[1]![0] as { id: string };
    wsHandlers["chat:aborted"]?.({ id: sentAbort.id });
    expect(await pendingAbort).toBe(false);
  });

  it("resendMessage HTTP handles post failure and json fallback load", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: () => Promise.resolve({}),
      headers: new Headers(),
    });
    vi.stubGlobal("fetch", fetchMock);

    const api = await getApi();
    expect(await api.resendMessage("s", "t", "m")).toBe(false);
    expect(api.errorMessage.value).toBe("重送失敗");

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.reject(new Error("bad json")),
      headers: new Headers(),
    });

    expect(await api.resendMessage("s", "t", "m")).toBe(true);
    expect(usageLoad).toHaveBeenCalledWith("s", "t");
  });

  it("resendMessage HTTP handles AbortError and generic errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new DOMException("aborted", "AbortError"))),
    );
    const api = await getApi();
    expect(await api.resendMessage("s", "t", "m")).toBe(false);

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("network"))),
    );
    expect(await api.resendMessage("s", "t", "m")).toBe(false);
    expect(api.errorMessage.value).toBe("重送失敗");
  });

  describe("reason of a failure", () => {
    const requests = {
      sendMessage: ["s", "t", "m"],
      resendMessage: ["s", "t", "m"],
      continueLastChapter: ["s", "t"],
    } as const;
    const names = Object.keys(requests) as (keyof typeof requests)[];
    const request = (api: Awaited<ReturnType<typeof getApi>>, name: keyof typeof requests) =>
      (api[name] as (...args: string[]) => Promise<boolean>)(...requests[name]);

    it.each(names)("%s shows the detail of the WebSocket message", async (name) => {
      wsConnected.value = true;
      wsAuthenticated.value = true;
      const api = await getApi();
      const pending = request(api, name);
      const { id } = wsSend.mock.calls[0]![0] as { id: string };
      wsHandlers["chat:error"]?.({ id, detail: "the reason" });
      expect(await pending).toBe(false);
      expect(api.errorMessage.value).toMatch(/.+：the reason$/);
    });

    it.each(names)("%s shows the detail of the HTTP response", async (name) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(Response.json({ detail: "the reason" }, { status: 422 }))),
      );
      const api = await getApi();
      expect(await request(api, name)).toBe(false);
      expect(api.errorMessage.value).toMatch(/.+：the reason$/);
    });

    it.each(names)("%s shows nothing when it is stopped while the body arrives", async (name) => {
      const res = new Response(null, { status: 502 });
      vi.spyOn(res, "json").mockRejectedValue(new DOMException("aborted", "AbortError"));
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(res)),
      );
      const api = await getApi();
      expect(await request(api, name)).toBe(false);
      expect(api.errorMessage.value).toBe("");
      expect(api.isLoading.value).toBe(false);
    });
  });

  describe("template errors", () => {
    const requests = {
      sendMessage: ["s", "t", "m"],
      resendMessage: ["s", "t", "m"],
      continueLastChapter: ["s", "t"],
    } as const;
    const names = Object.keys(requests) as (keyof typeof requests)[];
    type Api = Awaited<ReturnType<typeof getApi>>;
    const request = (api: Api, name: keyof typeof requests) =>
      (api[name] as (...args: string[]) => Promise<boolean>)(...requests[name]);

    const rejected = {
      type: "vento-error",
      title: "Template Validation Error",
      message: "unsafe",
      detail: "unsafe",
      expressions: ['{{ include "./x" }}'],
    };
    const syntaxError = {
      type: "vento-error",
      stage: "prompt-assembly",
      message: "Invalid tag on line 3",
      source: "system.md",
      line: 3,
      suggestion: null,
    };
    const noUser = {
      type: "multi-message:no-user-message",
      stage: "prompt-assembly",
      message: "no user message",
      source: "system.md",
      line: null,
      suggestion: "add one",
    };

    function respond(status: number, body: unknown) {
      const response = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s });
      vi.stubGlobal(
        "fetch",
        vi.fn((_url: string, init?: RequestInit) =>
          Promise.resolve(init?.method === "DELETE" ? response(200, {}) : response(status, body)),
        ),
      );
    }

    it.each(names)("%s keeps the reason that the WebSocket reports", async (name) => {
      wsConnected.value = true;
      wsAuthenticated.value = true;
      const api = await getApi();

      const pending = request(api, name);
      const { id } = wsSend.mock.calls[0]![0] as { id: string };
      wsHandlers["chat:error"]?.({ id, detail: "Template rendering error", ventoError: rejected });

      expect(await pending).toBe(false);
      expect(api.templateError.value).toEqual({
        message: "unsafe",
        expressions: ['{{ include "./x" }}'],
      });
      expect(api.errorMessage.value).not.toContain("Template rendering error");

      // The next request starts without the old reason.
      const next = request(api, name);
      expect(api.templateError.value).toBeNull();
      const { id: nextId } = wsSend.mock.calls[1]![0] as { id: string };
      wsHandlers["chat:error"]?.({ id: nextId, detail: "AI service request failed" });
      expect(await next).toBe(false);
      expect(api.templateError.value).toBeNull();
    });

    it.each(names)("%s keeps the reason that the HTTP response reports", async (name) => {
      respond(422, noUser);
      const api = await getApi();
      expect(await request(api, name)).toBe(false);
      expect(api.templateError.value).toEqual({
        message: "no user message",
        source: "system.md",
        suggestion: "add one",
      });
    });

    it("keeps the line, and a plugin action removes the reason", async () => {
      respond(422, syntaxError);
      const api = await getApi();
      await api.sendMessage("s", "t", "m");
      expect(api.templateError.value).toEqual({
        message: "Invalid tag on line 3",
        source: "system.md",
        line: 3,
      });

      const action = api.runPluginPrompt("plugin", "prompt.md");
      expect(api.templateError.value).toBeNull();
      await expect(action).rejects.toThrow();
      expect(api.templateError.value).toBeNull();
    });

    it("reports a 422 response that is not JSON like any other failure", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(new Response("<html>", { status: 422 }))),
      );
      const api = await getApi();
      expect(await api.sendMessage("s", "t", "m")).toBe(false);
      expect(api.templateError.value).toBeNull();
      expect(api.errorMessage.value).toBe("發送失敗");
    });

    it.each([
      ["another 422 response", 422, { type: "about:blank", title: "x", detail: "secret" }],
      ["a server error", 500, { type: "vento-error", message: "secret" }],
      ["a body that is no object", 422, null],
    ])("ignores %s", async (_label, status, body) => {
      respond(status, body);
      const api = await getApi();
      expect(await api.sendMessage("s", "t", "m")).toBe(false);
      expect(api.templateError.value).toBeNull();
      expect(api.errorMessage.value).not.toBe("");
    });
  });
});
