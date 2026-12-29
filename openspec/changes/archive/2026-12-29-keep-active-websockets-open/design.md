# Design

## Context

- `WsConnection.onMessage()` in `writer/routes/ws-connection.ts` calls `resetIdleTimer()` for every message of an authenticated client, before it handles the message. At that moment no generation and no subscription exists yet, so the timer is armed.
- `resetIdleTimer()` refuses to arm the timer while a generation or a subscription is active, but `startGeneration()` and `setSubscriptionInterval()` do not clear a timer that already runs.
- Measured before the change: the first `subscribe` was closed with 4002 after 60 seconds, and a chat without a subscription was cut off after 60 seconds. The reader connects again after a close, so users saw this as an interruption.
- `dispose()` aborts every running generation when the connection closes. `streaming-cancellation` describes this correctly; only `websocket-connection` said the opposite. No page of the documentation repeats the wrong claim.
- Bun answers for dead peers. Measured with a paused idle timer: Bun sent a ping after about 104 seconds without traffic and closed a peer that did not answer after 120 seconds. A subscription sends only when a chapter changes, so an abandoned subscription ends that way.
- Bun reports a broken connection only as `close`. Hono calls `onError` only through its event interface, so the test calls the handlers directly.

## Goals / Non-Goals

**Goals:** a connection that is in use stays open; an unused one still closes after 60 seconds.

**Non-Goals:**

- Other times for the idle timer or the auth deadline, or pings of the application.
- The frontend, `writer/runtime/http-bun.ts`, and the polling of a subscription.
- The abort of generations on disconnect. It stays as it is.

## Decisions

**One private method clears the timer.** `#clearIdleTimer()` is called where a generation or a subscription starts, in `resetIdleTimer()` and in `dispose()`. Moving the call of `resetIdleTimer()` behind the handler was rejected: `onMessage()` starts generations without waiting for them, and the order of events would decide whether the timer runs.

**Restart needs no new code.** `endGeneration()` already calls `resetIdleTimer()`, which arms the timer only when nothing is active. A subscription ends only when another one replaces it at once, or with the connection.

### Patch: tests

````diff
diff --git a/tests/writer/routes/ws_connection_test.ts b/tests/writer/routes/ws_connection_test.ts
new file mode 100644
index 0000000..2cc0d18
--- /dev/null
+++ b/tests/writer/routes/ws_connection_test.ts
@@ -0,0 +1,103 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// This program is free software: you can redistribute it and/or modify
+// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
+// the Free Software Foundation, either version 3 of the License, or
+// (at your option) any later version.
+//
+// This program is distributed in the hope that it will be useful,
+// but WITHOUT ANY WARRANTY; without even the implied warranty of
+// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
+// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
+//
+// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
+// along with this program.  If not, see <https://www.gnu.org/licenses/>.
+
+import process from "node:process";
+import { assertEquals } from "@std/assert";
+import { FakeTime } from "@std/testing/time";
+import type { WSContext } from "@hono/hono/ws";
+import { test } from "../../_support/harness.ts";
+import { createSafePath } from "../../../writer/lib/middleware.ts";
+import { WsConnection } from "../../../writer/routes/ws-connection.ts";
+import type { AppDeps } from "../../../writer/types.ts";
+
+test("WebSocket idle timer", async (t) => {
+  process.env.PASSPHRASE = "test-pass";
+
+  /** Runs `use` with an authenticated connection and a clock that only `tick()` moves. */
+  const withConnection = async (
+    use: (
+      conn: WsConnection,
+      ws: WSContext,
+      send: (message: unknown) => Promise<void>,
+      tick: (seconds: number) => void,
+      closed: number[],
+    ) => Promise<void>,
+  ) => {
+    const time = new FakeTime();
+    const conn = new WsConnection({ safePath: createSafePath("/nonexistent") } as AppDeps);
+    const closed: number[] = [];
+    const ws = {
+      readyState: 1,
+      send: () => {},
+      close: (code: number) => closed.push(code),
+    } as unknown as WSContext;
+    const send = (message: unknown) =>
+      conn.onMessage(ws, new MessageEvent("message", { data: JSON.stringify(message) }));
+    try {
+      await send({ type: "auth", passphrase: "test-pass" });
+      await use(conn, ws, send, (seconds) => time.tick(seconds * 1000), closed);
+    } finally {
+      conn.dispose();
+      time.restore();
+    }
+  };
+
+  await t.step("closes an idle connection after 60 seconds", () =>
+    withConnection(async (_conn, _ws, send, tick, closed) => {
+      tick(59);
+      await send({ type: "unknown" });
+      tick(59);
+      assertEquals(closed, []);
+      tick(1);
+      assertEquals(closed, [4002]);
+    }),
+  );
+
+  await t.step("does not run while a subscription is active", () =>
+    withConnection(async (_conn, _ws, send, tick, closed) => {
+      await send({ type: "subscribe", series: "s", story: "a" });
+      tick(300);
+      await send({ type: "subscribe", series: "s", story: "b" });
+      tick(300);
+      assertEquals(closed, []);
+    }),
+  );
+
+  await t.step("runs again when the last generation has ended", () =>
+    withConnection(async (conn, ws, _send, tick, closed) => {
+      conn.startGeneration("a");
+      conn.startGeneration("b");
+      tick(300);
+      conn.endGeneration("a", ws);
+      tick(300);
+      assertEquals(closed, []);
+      conn.endGeneration("b", ws);
+      tick(59);
+      assertEquals(closed, []);
+      tick(1);
+      assertEquals(closed, [4002]);
+    }),
+  );
+
+  await t.step("does not start when a generation ends during a subscription", () =>
+    withConnection(async (conn, ws, send, tick, closed) => {
+      await send({ type: "subscribe", series: "s", story: "a" });
+      conn.startGeneration("a");
+      conn.endGeneration("a", ws);
+      tick(300);
+      assertEquals(closed, []);
+    }),
+  );
+});
diff --git a/tests/writer/routes/ws_test.ts b/tests/writer/routes/ws_test.ts
index 5961313..d66a4df 100644
--- a/tests/writer/routes/ws_test.ts
+++ b/tests/writer/routes/ws_test.ts
@@ -18,6 +18,7 @@ import { connect } from "node:net";
 import { join } from "node:path";
 import process from "node:process";
 import { assertEquals, assertExists } from "@std/assert";
+import type { WSContext, WSEvents } from "@hono/hono/ws";
 import { stub } from "@std/testing/mock";
 import { makeTempDir, test } from "../../_support/harness.ts";
 import {
@@ -919,3 +920,29 @@ test({
     }
   },
 });
+
+test("ws slot is released once when an error comes before the close", async () => {
+  // Bun reports a broken connection only as a close, so call the handlers directly.
+  const opened: WSEvents[] = [];
+  const server = {
+    upgrade: (_req: Request, options: { data: { events: WSEvents } }) =>
+      opened.push(options.data.events),
+  };
+  const app = makeWsApp("/nonexistent");
+  const ws = { readyState: 1, send: () => {}, close: () => {} } as unknown as WSContext;
+  for (let i = 0; i < 2; i++) {
+    await app.fetch(new Request("http://localhost/api/ws"), { server });
+    opened[i]!.onOpen!(new Event("open"), ws);
+  }
+  assertEquals(getLiveWsConnectionCount(), 2);
+
+  opened[0]!.onError!(new Event("error"), ws);
+  assertEquals(getLiveWsConnectionCount(), 1);
+  opened[0]!.onClose!(new CloseEvent("close"), ws);
+  assertEquals(getLiveWsConnectionCount(), 1);
+
+  opened[1]!.onClose!(new CloseEvent("close"), ws);
+  assertEquals(getLiveWsConnectionCount(), 0);
+  opened[1]!.onError!(new Event("error"), ws);
+  assertEquals(getLiveWsConnectionCount(), 0);
+});
````

### Patch: server

````diff
diff --git a/writer/routes/ws-connection.ts b/writer/routes/ws-connection.ts
index 80f8d6d..bc0bd2b 100644
--- a/writer/routes/ws-connection.ts
+++ b/writer/routes/ws-connection.ts
@@ -96,10 +96,17 @@ export class WsConnection {
     }
   }
 
+  #clearIdleTimer(): void {
+    if (this.#idleTimer !== null) {
+      clearTimeout(this.#idleTimer);
+      this.#idleTimer = null;
+    }
+  }
+
   /** Reset idle timer. Suppressed during active generations or subscriptions. */
   resetIdleTimer(ws: WSContext): void {
     if (this.#disposed) return;
-    if (this.#idleTimer !== null) clearTimeout(this.#idleTimer);
+    this.#clearIdleTimer();
     if (this.#activeGenerations > 0 || this.#subscriptionIntervalId !== null) return;
     this.#idleTimer = setTimeout(() => {
       this.wsSend(ws, { type: "error", detail: "Idle timeout" });
@@ -120,6 +127,8 @@ export class WsConnection {
       return;
     }
     this.#subscriptionIntervalId = id;
+    // The message that started this has just armed the timer.
+    this.#clearIdleTimer();
   }
 
   /** Begin tracking a generation: install an AbortController, bump counter. */
@@ -131,6 +140,8 @@ export class WsConnection {
       return controller.signal;
     }
     this.#activeGenerations++;
+    // The message that started this has just armed the timer.
+    this.#clearIdleTimer();
     const controller = new AbortController();
     this.#abortControllers.set(id, controller);
     return controller.signal;
@@ -156,10 +167,7 @@ export class WsConnection {
     this.#disposed = true;
     this.clearSubscription();
     this.#clearAuthDeadline();
-    if (this.#idleTimer !== null) {
-      clearTimeout(this.#idleTimer);
-      this.#idleTimer = null;
-    }
+    this.#clearIdleTimer();
     // Abort all active generations on disconnect to save tokens.
     // The same abortControllers map holds entries for chat:send, chat:continue,
     // and plugin-action:run, so this loop cancels every in-flight flow.
````

### Patch: agents

````diff
diff --git a/AGENTS.md b/AGENTS.md
index 53464b6..349e853 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -439,7 +439,7 @@ The server exposes a WebSocket endpoint at `GET /api/ws` for real-time streaming
 - **Story subscription** — `subscribe` message starts 1-second server-side polling of a story's chapter directory; pushes `chapters:updated` on count change and `chapters:content` on last-chapter content change
 - **Frontend composable** — `useWebSocket.ts` singleton manages connection, auth handshake, and exponential backoff reconnection (1s → 30s cap)
 - **Graceful degradation** — `useChatApi.ts` uses WebSocket when connected, falls back to HTTP POST; `useChapterNav.ts` disables polling when WebSocket is active, resumes on disconnect
-- **Idle timeout** — 60-second inactivity closes connection with code 4002
+- **Idle timeout** — an authenticated connection that sends nothing for 60 seconds is closed with code 4002; the timer does not run while a generation or a story subscription is active
 
 Key files:
 - `writer/routes/ws.ts` — WebSocket upgrade handler and message dispatching
````


## Risks / Trade-offs

- [A generation that never ends keeps its connection open] → accepted: the server deliberately sets no time limit for an LLM request (`server-runtime`). The reader aborts its own request after 15 minutes, and Bun closes a connection whose peer is gone, which aborts the generation.
