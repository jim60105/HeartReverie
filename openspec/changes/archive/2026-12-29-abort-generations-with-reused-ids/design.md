# Design

## Context

- `WsConnection` holds `#abortControllers`, keyed by `id`, and the counter `#activeGenerations`. `endGeneration(id)` deletes the entry, whichever generation it belongs to.
- The generation lock works per story. A second request with the same `id` for another story therefore runs in parallel.
- `chat:continue` and `plugin-action:run` use the same methods.
- The idle timer does not run while a generation or a subscription is active, so an idle timeout cannot meet a running generation.
- When the connection closes, `dispose()` aborts all generations. The requirement "Dual-write file and WebSocket" said that they continue.

## Goals / Non-Goals

**Goals:** every running generation can be aborted.

**Non-Goals:**

- Refusing an `id` that is in use. Clients that do so work today, except for aborting.
- Any change of the reader.

## Decisions

**Key the map by signal.** `startGeneration()` returns the signal and the handlers have it at hand in `finally`. No second identifier is needed, and the size of the map replaces the counter.

**Abort all generations with the `id`.** The client cannot tell them apart, and a generation that goes on costs money.

**Beyond the patches.** The implementation differs from the patches below in two places: `writer/types.ts` also exports `WsChatContinueMessage`, and the last step of `ws_connection_test.ts` became three steps that cover both orders of ending, `chat:abort` for the generation that is left, and closing the connection.

### Patch: tests

````diff
diff --git a/tests/writer/routes/ws_connection_test.ts b/tests/writer/routes/ws_connection_test.ts
index 2cc0d18..6fd072f 100644
--- a/tests/writer/routes/ws_connection_test.ts
+++ b/tests/writer/routes/ws_connection_test.ts
@@ -77,13 +77,13 @@ test("WebSocket idle timer", async (t) => {
 
   await t.step("runs again when the last generation has ended", () =>
     withConnection(async (conn, ws, _send, tick, closed) => {
-      conn.startGeneration("a");
-      conn.startGeneration("b");
+      const a = conn.startGeneration("a");
+      const b = conn.startGeneration("b");
       tick(300);
-      conn.endGeneration("a", ws);
+      conn.endGeneration(a, ws);
       tick(300);
       assertEquals(closed, []);
-      conn.endGeneration("b", ws);
+      conn.endGeneration(b, ws);
       tick(59);
       assertEquals(closed, []);
       tick(1);
@@ -94,10 +94,22 @@ test("WebSocket idle timer", async (t) => {
   await t.step("does not start when a generation ends during a subscription", () =>
     withConnection(async (conn, ws, send, tick, closed) => {
       await send({ type: "subscribe", series: "s", story: "a" });
-      conn.startGeneration("a");
-      conn.endGeneration("a", ws);
+      conn.endGeneration(conn.startGeneration("a"), ws);
       tick(300);
       assertEquals(closed, []);
     }),
   );
+
+  await t.step("runs again after generations with the same id have ended", () =>
+    withConnection(async (conn, ws, _send, tick, closed) => {
+      const first = conn.startGeneration("a");
+      const second = conn.startGeneration("a");
+      conn.endGeneration(second, ws);
+      tick(300);
+      assertEquals(closed, []);
+      conn.endGeneration(first, ws);
+      tick(60);
+      assertEquals(closed, [4002]);
+    }),
+  );
 });
diff --git a/tests/writer/routes/ws_test.ts b/tests/writer/routes/ws_test.ts
index d66a4df..f0bf564 100644
--- a/tests/writer/routes/ws_test.ts
+++ b/tests/writer/routes/ws_test.ts
@@ -639,6 +639,65 @@ test({
         },
       );
 
+      await t.step("chat:abort works for a generation whose id was used again", async () => {
+        // The upstream request only ends when its signal aborts.
+        const originalFetch = globalThis.fetch;
+        const signals: AbortSignal[] = [];
+        globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
+          if (typeof url !== "string" || !url.includes("nonexistent")) {
+            return originalFetch(url as string, init);
+          }
+          const signal = init!.signal!;
+          signals.push(signal);
+          return new Promise<Response>((_resolve, reject) => {
+            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
+          });
+        }) as typeof fetch;
+        const untilUpstream = async (count: number) => {
+          for (let i = 0; i < 100 && signals.length < count; i++) {
+            await new Promise((r) => setTimeout(r, 10));
+          }
+          assertEquals(signals.length, count);
+        };
+        await fs.mkdir(join(tmpDir, "same-id", "a"), { recursive: true });
+        await fs.mkdir(join(tmpDir, "same-id", "b"), { recursive: true });
+        const ws = await openWs(port);
+        try {
+          await authenticate(ws);
+          const send = (story: string) =>
+            ws.send(
+              JSON.stringify({
+                type: "chat:send",
+                id: "x",
+                series: "same-id",
+                story,
+                message: "hi",
+              }),
+            );
+
+          send("a");
+          await untilUpstream(1);
+          // Refused, because story `a` already has a generation.
+          send("a");
+          await readUntilType(ws, "chat:error");
+          // Runs beside the first one, because it belongs to another story.
+          send("b");
+          await untilUpstream(2);
+
+          ws.send(JSON.stringify({ type: "chat:abort", id: "x" }));
+          await readUntilType(ws, "chat:aborted");
+          await readUntilType(ws, "chat:aborted");
+          assertEquals(
+            signals.map((signal) => signal.aborted),
+            [true, true],
+          );
+        } finally {
+          ws.close();
+          await waitForClose(ws);
+          globalThis.fetch = originalFetch;
+        }
+      });
+
       // ── 8.6: Connection lifecycle ──
 
       await t.step("connection closes cleanly", async () => {
````

### Patch: code

````diff
diff --git a/writer/routes/ws-chat.ts b/writer/routes/ws-chat.ts
index ea0ed9a..f53de85 100644
--- a/writer/routes/ws-chat.ts
+++ b/writer/routes/ws-chat.ts
@@ -121,7 +121,7 @@ export async function handleChatSend(
       t.kind === "unexpected" ? "Chat request failed (unexpected)" : "Chat request failed";
     sendChatError(conn, ws, id, t, logMessage, { series, story });
   } finally {
-    conn.endGeneration(id, ws);
+    conn.endGeneration(signal, ws);
   }
 }
 
@@ -144,8 +144,7 @@ export async function handleChatContinue(
     return;
   }
 
-  // Reuse the same abortControllers map keyed by `id` so a single chat:abort
-  // (and the connection-close cleanup loop) cancels chat:send and chat:continue alike.
+  // Tracked like chat:send, so chat:abort and the connection-close cleanup cancel both alike.
   const signal = conn.startGeneration(id);
   try {
     const { config, safePath, hookDispatcher, buildContinuePromptFromStory } = conn.deps;
@@ -168,7 +167,7 @@ export async function handleChatContinue(
       t.kind === "unexpected" ? "Continue request failed (unexpected)" : "Continue request failed";
     sendChatError(conn, ws, id, t, logMessage, { series, story });
   } finally {
-    conn.endGeneration(id, ws);
+    conn.endGeneration(signal, ws);
   }
 }
 
diff --git a/writer/routes/ws-connection.ts b/writer/routes/ws-connection.ts
index bc0bd2b..38b96d8 100644
--- a/writer/routes/ws-connection.ts
+++ b/writer/routes/ws-connection.ts
@@ -37,11 +37,11 @@ const authLog = createLogger("auth");
 /**
  * Per-connection state and helpers for a single `/api/ws` WebSocket session.
  *
- * Owns the idle timer, abort-controller map, active-generation counter, and
- * subscription interval. Handler modules import this class as a type only and
- * mutate state exclusively through its public methods, which makes the
- * disposal flag (`#disposed`) the single guard preventing post-close timer
- * resurrection or sends on a closed socket.
+ * Owns the idle timer, the running generations, and the subscription interval.
+ * Handler modules import this class as a type only and mutate state
+ * exclusively through its public methods, which makes the disposal flag
+ * (`#disposed`) the single guard preventing post-close timer resurrection or
+ * sends on a closed socket.
  */
 export class WsConnection {
   readonly deps: AppDeps;
@@ -49,8 +49,11 @@ export class WsConnection {
   #subscriptionIntervalId: ReturnType<typeof setInterval> | null = null;
   #idleTimer: ReturnType<typeof setTimeout> | null = null;
   #authDeadlineTimer: ReturnType<typeof setTimeout> | null = null;
-  #activeGenerations = 0;
-  readonly #abortControllers = new Map<string, AbortController>();
+  /** Keyed by signal, because a client may use the same id for several generations. */
+  readonly #generations = new Map<
+    AbortSignal,
+    { readonly id: string; readonly controller: AbortController }
+  >();
   #disposed = false;
 
   constructor(deps: AppDeps) {
@@ -107,7 +110,7 @@ export class WsConnection {
   resetIdleTimer(ws: WSContext): void {
     if (this.#disposed) return;
     this.#clearIdleTimer();
-    if (this.#activeGenerations > 0 || this.#subscriptionIntervalId !== null) return;
+    if (this.#generations.size > 0 || this.#subscriptionIntervalId !== null) return;
     this.#idleTimer = setTimeout(() => {
       this.wsSend(ws, { type: "error", detail: "Idle timeout" });
       ws.close(4002, "Idle timeout");
@@ -131,35 +134,31 @@ export class WsConnection {
     this.#clearIdleTimer();
   }
 
-  /** Begin tracking a generation: install an AbortController, bump counter. */
+  /** Begin tracking a generation. The returned signal identifies it in {@link endGeneration}. */
   startGeneration(id: string): AbortSignal {
+    const controller = new AbortController();
     if (this.#disposed) {
       // Return a pre-aborted signal so any post-dispose start unwinds immediately.
-      const controller = new AbortController();
       controller.abort();
       return controller.signal;
     }
-    this.#activeGenerations++;
     // The message that started this has just armed the timer.
     this.#clearIdleTimer();
-    const controller = new AbortController();
-    this.#abortControllers.set(id, controller);
+    this.#generations.set(controller.signal, { id, controller });
     return controller.signal;
   }
 
-  /** End a tracked generation: drop controller, decrement counter, refresh idle timer. */
-  endGeneration(id: string, ws: WSContext): void {
-    this.#abortControllers.delete(id);
-    // Guard against double-decrement when dispose() raced ahead of a handler's `finally`.
-    this.#activeGenerations = Math.max(0, this.#activeGenerations - 1);
+  /** End a tracked generation and refresh the idle timer. */
+  endGeneration(signal: AbortSignal, ws: WSContext): void {
+    this.#generations.delete(signal);
     this.resetIdleTimer(ws);
   }
 
-  /** Abort an in-flight generation by id. No-op if unknown. */
+  /** Abort every in-flight generation with this id. No-op if unknown. */
   abortGeneration(id: string): void {
-    const controller = this.#abortControllers.get(id);
-    if (!controller) return;
-    controller.abort();
+    for (const generation of this.#generations.values()) {
+      if (generation.id === id) generation.controller.abort();
+    }
   }
 
   dispose(): void {
@@ -169,13 +168,12 @@ export class WsConnection {
     this.#clearAuthDeadline();
     this.#clearIdleTimer();
     // Abort all active generations on disconnect to save tokens.
-    // The same abortControllers map holds entries for chat:send, chat:continue,
-    // and plugin-action:run, so this loop cancels every in-flight flow.
-    for (const controller of this.#abortControllers.values()) {
+    // The map holds entries for chat:send, chat:continue, and
+    // plugin-action:run, so this loop cancels every in-flight flow.
+    for (const { controller } of this.#generations.values()) {
       controller.abort();
     }
-    this.#abortControllers.clear();
-    this.#activeGenerations = 0;
+    this.#generations.clear();
   }
 
   /** Dispatch an incoming WebSocket message: auth gate, then by type. */
diff --git a/writer/routes/ws-plugin-action.ts b/writer/routes/ws-plugin-action.ts
index 8aaebcb..f3d8567 100644
--- a/writer/routes/ws-plugin-action.ts
+++ b/writer/routes/ws-plugin-action.ts
@@ -119,7 +119,7 @@ export async function handlePluginActionRun(
       problem: problemJson("Internal Server Error", 500, detail),
     });
   } finally {
-    conn.endGeneration(correlationId, ws);
+    conn.endGeneration(signal, ws);
   }
 }
 
diff --git a/writer/types/ws.ts b/writer/types/ws.ts
index b966ba0..ccb35f9 100644
--- a/writer/types/ws.ts
+++ b/writer/types/ws.ts
@@ -43,6 +43,14 @@ export interface WsChatResendMessage {
   readonly message: string;
 }
 
+/** Client-to-server: continue the last chapter without a new user message. */
+export interface WsChatContinueMessage {
+  readonly type: "chat:continue";
+  readonly id: string;
+  readonly series: string;
+  readonly story: string;
+}
+
 /** Client-to-server: subscribe to chapter updates for a story. */
 export interface WsSubscribeMessage {
   readonly type: "subscribe";
@@ -82,6 +90,7 @@ export type WsClientMessage =
   | WsAuthMessage
   | WsChatSendMessage
   | WsChatResendMessage
+  | WsChatContinueMessage
   | WsChatAbortMessage
   | WsSubscribeMessage
   | WsPluginActionRunMessage
````
