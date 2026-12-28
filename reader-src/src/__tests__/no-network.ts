// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import type { DetachedWindowAPI } from "happy-dom";
import { enableAutoUnmount } from "@vue/test-utils";

const unmockedRequests: string[] = [];

const { happyDOM } = window as unknown as { happyDOM: DetachedWindowAPI };
happyDOM.settings.fetch.interceptor = {
  beforeAsyncRequest({ request, window }) {
    unmockedRequests.push(`${request.method} ${request.url}`);
    return Promise.resolve(new window.Response(null, { status: 503 }));
  },
};

export function failOnUnmockedRequests(): void {
  const requests = unmockedRequests.splice(0);
  if (requests.length > 0) {
    throw new Error(`Unmocked network request: ${requests.join(", ")}`);
  }
}

afterEach(failOnUnmockedRequests);
// Hooks run in reverse order: components are unmounted before the check above.
enableAutoUnmount(afterEach);
afterAll(failOnUnmockedRequests);
