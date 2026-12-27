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

import net from "node:net";
import { assert, assertEquals } from "@std/assert";
import { Hono } from "@hono/hono";
import { test } from "../../_support/harness.ts";
import { rateLimiter } from "../../../writer/app.ts";
import { serveHttp } from "../../../writer/runtime/http.ts";

/** Resolves to "open", or to the error code of the failed connection attempt. */
function tryConnect(port: number): Promise<string> {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve("open");
    });
    socket.once("error", (err) => resolve("code" in err ? String(err.code) : err.message));
  });
}

test({
  name: "HTTP runtime adapter",
  // rateLimiter keeps a cleanup interval for the lifetime of the process.
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async (t) => {
    await t.step("rate limits are counted per connection peer address", async () => {
      const seen: string[] = [];
      const app = new Hono();
      app.use("*", rateLimiter({ windowMs: 60_000, limit: 1 }));
      app.get("/", (c) => c.text("ok"));
      const server = serveHttp((req, env) => {
        seen.push(env.remoteAddr.hostname);
        return app.fetch(req, env);
      }, { port: 0, hostname: "::" });
      const overSocket = async () => {
        const res = await fetch(`http://127.0.0.1:${server.port}/`);
        await res.body?.cancel();
        return res.status;
      };
      const from = async (hostname: string) =>
        (await app.fetch(new Request("http://localhost/"), { remoteAddr: { hostname } })).status;

      try {
        assertEquals([await overSocket(), await overSocket()], [200, 429]);
        const peer = seen[0]!;
        assert(["127.0.0.1", "::ffff:127.0.0.1"].includes(peer), `unexpected peer ${peer}`);
        assertEquals(await from(peer), 429, "the counter belongs to the peer address");
        assertEquals(await from("10.0.0.2"), 200, "another address has its own counter");
      } finally {
        await server.shutdown();
      }
    });

    await t.step("a handler may stay silent for longer than ten seconds", async () => {
      const server = serveHttp(async () => {
        // Bun's default limit of ten seconds only takes effect after twelve.
        await new Promise((resolve) => setTimeout(resolve, 15_000));
        return new Response("finished");
      }, { port: 0 });
      try {
        const res = await fetch(`http://127.0.0.1:${server.port}/`);
        assertEquals([res.status, await res.text()], [200, "finished"]);
      } finally {
        await server.shutdown();
      }
    });

    await t.step("shutdown() stops accepting connections", async () => {
      const listening = Promise.withResolvers<number>();
      const server = serveHttp(() => new Response("ok"), {
        port: 0,
        onListen: ({ port }) => listening.resolve(port),
      });
      assertEquals(await listening.promise, server.port);
      assertEquals(await tryConnect(server.port), "open");
      await server.shutdown();
      assertEquals(await tryConnect(server.port), "ECONNREFUSED");
    });

    await t.step("a client disconnect aborts the request signal", async () => {
      const received = Promise.withResolvers<AbortSignal>();
      const aborted = Promise.withResolvers<void>();
      const server = serveHttp(async (req) => {
        req.signal.addEventListener("abort", () => aborted.resolve());
        received.resolve(req.signal);
        await aborted.promise;
        return new Response("too late");
      }, { port: 0 });
      const socket = net.connect(server.port, "127.0.0.1");
      const timer = setTimeout(
        () => aborted.reject(new Error("request signal was not aborted")),
        5000,
      );
      try {
        socket.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
        assertEquals((await received.promise).aborted, false);
        socket.destroy();
        await aborted.promise;
      } finally {
        clearTimeout(timer);
        socket.destroy();
        await server.shutdown();
      }
    });
  },
});
