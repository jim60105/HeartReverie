// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import type { DetachedWindowAPI } from "happy-dom";

describe("no-network guard", () => {
  it("answers an unmocked request locally and reports it once", async () => {
    // Importing the guard installs it, so first check that `setupFiles` did.
    const { happyDOM } = window as unknown as { happyDOM: DetachedWindowAPI };
    expect(happyDOM.settings.fetch.interceptor).toBeTruthy();
    const { failOnUnmockedRequests } = await import("@/__tests__/no-network");

    const response = await fetch("/api/unmocked", { method: "POST" });

    expect(response.status).toBe(503);
    expect(failOnUnmockedRequests).toThrow(
      "Unmocked network request: POST http://localhost:3000/api/unmocked",
    );
    expect(failOnUnmockedRequests).not.toThrow();
  });
});
