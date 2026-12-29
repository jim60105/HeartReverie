# Design

## Context

- `registerWebSocketRoutes()` in `writer/routes/ws.ts` counts a connection in the callback of `upgradeWebSocket()`. Hono runs this callback for every GET and HEAD request to `/api/ws`, before it asks Bun for the upgrade. If `server.upgrade()` returns false, neither `onOpen` nor `onClose` nor `onError` runs, and nothing releases the slot. Measured with a cap of 3: after 4 plain GET requests, or 4 requests with a wrong `Sec-WebSocket-Key`, the server closes a real client with 1013 until it restarts. The default cap is 256.
- A client that breaks off after the upgrade causes a close event, so its slot returns. 400 such handshakes showed this. POST and OPTIONS do not reach the callback.
- A connection that does not authenticate is closed after 30 seconds. Measured with a cap of 3: three silent connections lock out a client that has the passphrase.
- Bun buffers a message until it is complete. The default limit is 16 MiB, and the checks in `WsConnection.onMessage()` run after that. Measured: 40 connections with an unfinished message of 15 MiB each raised the resident memory from 53 MB to 687 MB. With the change it is 57 MB.
- Bun also keeps up to 16 MiB of outgoing data for a client that does not read. Every malformed message before authentication and every ping causes an answer. Measured with 40 unauthenticated connections that never read: the memory rose to 749 MB with malformed JSON and to 839 MB with pings. The memory of a connection that the server closed at the deadline stayed in use for at least 15 more seconds, although its slot was free again. With the change it is 120 MB and 110 MB.
- `WsConnection` is created per request. Before `onOpen` it holds no timer, no subscription and no reference from outside, so nothing remains after a request that is not upgraded.

## Goals / Non-Goals

**Goals:** only open WebSockets count; clients without the passphrase can neither lock out others nor fill the memory through this route.

**Non-Goals:**

- A limit per address, a different default for `MAX_WS_CONNECTIONS`, or other times for the deadlines.
- The status codes of requests that are not upgraded. They stay at 404, or 426 for a wrong `Sec-WebSocket-Version`, which Bun sends itself.
- `idleTimeout: 0` in `http-bun.ts`, and the check of the first message in `WsConnection.onMessage()`.

## Decisions

**Count in `onOpen`.** This event only exists for a real WebSocket, and Bun runs the callbacks one after another, so checking the cap and taking the slot cannot interleave. Releasing means deleting from a map, which is idempotent.

**The oldest unauthenticated connection makes room.** The frontend sends its passphrase right after the connection opens, so a connection without it is either a moment old or not a client. A refusal per address was rejected, because all clients share one address behind a reverse proxy.

**1 MiB per message, and 1 MiB of unread outgoing data.** A chat message has at most 100,000 characters. In the longest JSON form (`\u0001`) this is 600,000 bytes. The largest message of the server is the text of one chapter, once per second. Bun checks the limit for outgoing data before it queues a message, so the message that passes the limit still goes out and the next one closes the connection.

**Close instead of dropping.** Without `closeOnBackpressureLimit`, Bun drops messages silently at the limit, and a slow client would miss parts of a chapter. The frontend connects again after a close. In one case Bun 1.4.4 delays the close until the deadline: when the message handler catches an exception, as for malformed JSON. The memory stays within the limit there too, so the protocol for malformed JSON does not change.

### `writer/routes/ws.ts`

Replace the comment block above `let liveConnections = 0;`, that line, the comment "Test-only accessor for the live-connection count." and the function `getLiveWsConnectionCount()` with:

```ts
/**
 * Open connections that occupy a slot of the cap, oldest first. A single-process
 * server owns exactly one of these. A request gets a slot only once its
 * WebSocket is open, so requests that are never upgraded hold none.
 */
const admitted = new Map<WsConnection, WSContext>();

/** Test-only accessor for the live-connection count. */
export function getLiveWsConnectionCount(): number {
  return admitted.size;
}

/** Give back the slot, if the connection has one, and close the socket. */
function turnAway(conn: WsConnection, ws: WSContext, event: string): void {
  log.warn("WebSocket connection closed — cap reached", { event, cap: getMaxWsConnections() });
  admitted.delete(conn);
  conn.dispose();
  ws.close(1013, "Too many connections");
}

/**
 * Give the connection a slot. At the cap the oldest connection that has not
 * authenticated makes room, so clients without the passphrase cannot lock out
 * those that have it.
 */
function admit(conn: WsConnection, ws: WSContext): boolean {
  if (admitted.size >= getMaxWsConnections()) {
    const oldest = [...admitted].find(([other]) => !other.authenticated);
    if (!oldest) return false;
    turnAway(...oldest, "unauthenticated-replaced");
  }
  admitted.set(conn, ws);
  return true;
}
```

Replace the body of `registerWebSocketRoutes()` with:

```ts
  app.get(
    "/api/ws",
    // This callback also runs for requests that are not upgraded.
    upgradeWebSocket((_c) => {
      const conn = new WsConnection(deps);
      return {
        onOpen(_evt: Event, ws: WSContext) {
          if (!admit(conn, ws)) {
            turnAway(conn, ws, "cap-reached");
            return;
          }
          log.info("WebSocket connection established", {
            event: "connected",
            live: admitted.size,
          });
          // Arm the auth-deadline timer only (no idle timer pre-auth).
          conn.armAuthDeadline(ws);
        },
        onMessage(evt: MessageEvent, ws: WSContext) {
          return conn.onMessage(ws, evt);
        },
        onClose(_evt: CloseEvent) {
          log.info("WebSocket connection closed", { event: "closed" });
          conn.dispose();
          admitted.delete(conn);
        },
        onError(evt: Event) {
          log.error("WebSocket error", { event: "error", detail: String(evt) });
          conn.dispose();
          admitted.delete(conn);
        },
      };
    }),
  );
```

The imports stay as they are.

### `writer/routes/ws-connection.ts`

Add directly after the constructor of `WsConnection`:

```ts
  /** Whether the client has sent the right passphrase. */
  get authenticated(): boolean {
    return this.#authenticated;
  }
```

### `writer/runtime/http-bun.ts`

Add above `export function serveHttp`:

```ts
/**
 * Limit in bytes for one incoming WebSocket message, and for outgoing data that
 * the client has not read yet. Bun allows 16 MiB for each by default, and a
 * client needs no passphrase to use that up. A chat message has at most 100,000
 * characters, which is less than 1 MiB.
 */
const MAX_WS_BYTES = 1024 * 1024;
```

In the options of `Bun.serve()`, replace `websocket,` with:

```ts
    websocket: {
      ...websocket,
      maxPayloadLength: MAX_WS_BYTES,
      backpressureLimit: MAX_WS_BYTES,
      closeOnBackpressureLimit: true,
    },
```

### `tests/writer/routes/ws_test.ts`

Add `import { connect } from "node:net";` after the import of `node:fs/promises`, and append the test at the end of the file. The other imports and all helpers exist there.

```ts
test({
  name: "ws slots",
  fn: async (t) => {
    const tmpDir = await makeTempDir({ prefix: "ws-slots-" });
    process.env.PASSPHRASE = "test-pass";
    process.env.MAX_WS_CONNECTIONS = "2";
    const app = makeWsApp(tmpDir);
    const server = serveHttp((req, env) => app.fetch(req, env), { port: 0 });
    const { port } = server;
    const url = `http://localhost:${port}/api/ws`;
    const until = async (done: () => boolean) => {
      for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
    };
    const closeAll = async (...sockets: WebSocket[]) => {
      for (const ws of sockets) ws.close();
      await until(() => getLiveWsConnectionCount() === 0);
      assertEquals(getLiveWsConnectionCount(), 0);
    };

    try {
      await t.step("requests that are not upgraded hold no slot", async () => {
        const upgrade = { Connection: "Upgrade", Upgrade: "websocket" };
        for (const init of [{}, { method: "HEAD" }, { headers: upgrade }]) {
          for (let i = 0; i < 3; i++) {
            const res = await fetch(url, init);
            await res.body?.cancel();
            assertEquals(res.status, 404);
          }
        }
        assertEquals(getLiveWsConnectionCount(), 0);
        const ws = await openWs(port);
        await authenticate(ws);
        assertEquals(getLiveWsConnectionCount(), 1);
        await closeAll(ws);
      });

      await t.step("connections that open at the same time respect the cap", async () => {
        const sockets = await Promise.all(Array.from({ length: 8 }, () => openWs(port)));
        assertEquals(getLiveWsConnectionCount(), 2);
        await until(() => sockets.filter((ws) => ws.readyState === WebSocket.CLOSED).length === 6);
        assertEquals(sockets.filter((ws) => ws.readyState === WebSocket.OPEN).length, 2);
        for (const ws of sockets.filter((ws) => ws.readyState !== WebSocket.OPEN)) {
          assertEquals((await waitForClose(ws)).code, 1013);
        }
        await closeAll(...sockets);
      });

      await t.step("a new connection replaces the oldest unauthenticated one", async () => {
        const oldest = await openWs(port);
        const first = await openWs(port);
        const second = await openWs(port);
        assertEquals((await waitForClose(oldest)).code, 1013);
        await authenticate(first);
        const third = await openWs(port);
        assertEquals((await waitForClose(second)).code, 1013);
        await authenticate(third);

        const refused = await openWs(port);
        assertEquals((await waitForClose(refused)).code, 1013);
        assertEquals(first.readyState, WebSocket.OPEN);
        assertEquals(third.readyState, WebSocket.OPEN);
        assertEquals(getLiveWsConnectionCount(), 2);
        await closeAll(first, third);
      });

      await t.step("a message above 1 MiB closes the connection", async () => {
        const ws = await openWs(port);
        await authenticate(ws);
        // The longest chat message in its longest JSON form still arrives.
        ws.send(JSON.stringify({ type: "unknown", message: "\u0001".repeat(100_000) }));
        ws.send("no JSON");
        assertEquals((await readMessage(ws)).detail, "Invalid JSON");
        ws.send(" ".repeat(1024 * 1024));
        assertEquals((await readMessage(ws)).detail, "Invalid JSON");
        ws.send(new Uint8Array(1024 * 1024 + 1));
        assertEquals((await waitForClose(ws)).code, 1009);
        await closeAll(ws);
      });

      await t.step("a client that does not read the answers is disconnected", async () => {
        const key = "dGhlIHNhbXBsZSBub25jZQ==";
        const socket = connect(port, "localhost");
        socket.pause();
        socket.on("error", () => {});
        socket.write(
          "GET /api/ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
            `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${key}\r\n\r\n`,
        );
        await until(() => getLiveWsConnectionCount() === 1);
        assertEquals(getLiveWsConnectionCount(), 1);
        // Masked ping frames; the server answers each one with a pong of the same size.
        const ping = Buffer.concat([Buffer.from([0x89, 0xfd, 0, 0, 0, 0]), Buffer.alloc(125)]);
        for (let i = 0; i < 300 && getLiveWsConnectionCount() === 1; i++) {
          socket.write(Buffer.alloc(1000 * ping.length, ping));
          await new Promise((r) => setTimeout(r, 10));
        }
        assertEquals(getLiveWsConnectionCount(), 0);
        socket.destroy();
      });
    } finally {
      delete process.env.MAX_WS_CONNECTIONS;
      await server.shutdown();
      await fs.rm(tmpDir, { recursive: true }).catch(() => {});
    }
  },
});
```

On the code before the change, all five steps fail.

### Container check

`$T` is an empty directory outside the repository, `$IMG` the image to check.

```bash
mkdir -p "$T/pg"
podman run -d --name f1-ws --userns=keep-id:uid=1000,gid=1000 -p 127.0.0.1:18951:8080 -e PASSPHRASE=p -e MAX_WS_CONNECTIONS=2 -v "$T/pg:/app/playground:z" "$IMG" >/dev/null; sleep 3
U=http://127.0.0.1:18951/api/ws
for i in 1 2 3; do
  curl -s -o /dev/null -w '%{http_code} ' "$U"
  curl -s -o /dev/null -w '%{http_code} ' -I "$U"
  curl -s -o /dev/null -m 2 -w '%{http_code} ' -H 'Connection: Upgrade' -H 'Upgrade: websocket' "$U"
  curl -s -o /dev/null -m 2 -w '%{http_code}\n' -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: bad' "$U"
done
cat > "$T/client.ts" <<'TS'
const open = () => new Promise<WebSocket>((r) => { const w = new WebSocket("ws://127.0.0.1:18951/api/ws"); w.onopen = () => r(w); });
await open(); await open();
const ws = await open();
ws.onmessage = (e) => { console.log("client:", e.data); process.exit(0); };
ws.onclose = (e) => { console.log("client closed:", e.code); process.exit(1); };
ws.send(JSON.stringify({ type: "auth", passphrase: "p" }));
TS
bun "$T/client.ts"
podman rm -f f1-ws >/dev/null
```

Expected with the change: every line of status codes is `404 404 404 404`, then `client: {"type":"auth:ok"}`. An image of the code before the change prints `client closed: 1013`.

## Risks / Trade-offs

- [A client that keeps opening connections can replace a real one in the moment before it authenticates] → the frontend reconnects by itself, and an authenticated connection keeps its slot. Before, the same client locked out everybody.
- [A plugin sends `extraVariables` that make a message larger than 1 MiB] → only `polish` sends them, with an instruction that the user types. The connection closes with 1009.
- [An authenticated client that reads more slowly than a chat streams reaches the limit for outgoing data, and closing the connection aborts the generation] → this needs more than 1 MiB in the server on top of the buffers of the operating system. Before, Bun dropped messages at 16 MiB instead. The frontend connects again.
- [Bun keeps the unread data of a closed connection for 10 to 15 seconds, and such a connection holds no slot] → each one keeps little more than 1 MiB, and the client has to send about three bytes for each byte that stays. Measured with a cap of 16 and 200 connections one after another: the memory rose from 50 MB to about 250 MB and fell again. Terminating connections at the cap would not end this, because every other close leaves the same data.
