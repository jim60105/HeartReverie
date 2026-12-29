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

import process from "node:process";
import { assertEquals } from "@std/assert";
import { FakeTime } from "@std/testing/time";
import type { WSContext } from "@hono/hono/ws";
import { test } from "../../_support/harness.ts";
import { createSafePath } from "../../../writer/lib/middleware.ts";
import { WsConnection } from "../../../writer/routes/ws-connection.ts";
import type { AppDeps } from "../../../writer/types.ts";

test("WebSocket idle timer", async (t) => {
  process.env.PASSPHRASE = "test-pass";

  /** Runs `use` with an authenticated connection and a clock that only `tick()` moves. */
  const withConnection = async (
    use: (
      conn: WsConnection,
      ws: WSContext,
      send: (message: unknown) => Promise<void>,
      tick: (seconds: number) => void,
      closed: number[],
    ) => Promise<void>,
  ) => {
    const time = new FakeTime();
    const conn = new WsConnection({ safePath: createSafePath("/nonexistent") } as AppDeps);
    const closed: number[] = [];
    const ws = {
      readyState: 1,
      send: () => {},
      close: (code: number) => closed.push(code),
    } as unknown as WSContext;
    const send = (message: unknown) =>
      conn.onMessage(ws, new MessageEvent("message", { data: JSON.stringify(message) }));
    try {
      await send({ type: "auth", passphrase: "test-pass" });
      await use(conn, ws, send, (seconds) => time.tick(seconds * 1000), closed);
    } finally {
      conn.dispose();
      time.restore();
    }
  };

  await t.step("closes an idle connection after 60 seconds", () =>
    withConnection(async (_conn, _ws, send, tick, closed) => {
      tick(59);
      await send({ type: "unknown" });
      tick(59);
      assertEquals(closed, []);
      tick(1);
      assertEquals(closed, [4002]);
    }),
  );

  await t.step("does not run while a subscription is active", () =>
    withConnection(async (_conn, _ws, send, tick, closed) => {
      await send({ type: "subscribe", series: "s", story: "a" });
      tick(300);
      await send({ type: "subscribe", series: "s", story: "b" });
      tick(300);
      assertEquals(closed, []);
    }),
  );

  await t.step("runs again when the last generation has ended", () =>
    withConnection(async (conn, ws, _send, tick, closed) => {
      const a = conn.startGeneration("a");
      const b = conn.startGeneration("b");
      tick(300);
      conn.endGeneration(a, ws);
      tick(300);
      assertEquals(closed, []);
      conn.endGeneration(b, ws);
      tick(59);
      assertEquals(closed, []);
      tick(1);
      assertEquals(closed, [4002]);
    }),
  );

  await t.step("does not start when a generation ends during a subscription", () =>
    withConnection(async (conn, ws, send, tick, closed) => {
      await send({ type: "subscribe", series: "s", story: "a" });
      conn.endGeneration(conn.startGeneration("a"), ws);
      tick(300);
      assertEquals(closed, []);
    }),
  );

  for (const order of ["first", "second"]) {
    await t.step(`tracks generations with the same id apart when the ${order} one ends first`, () =>
      withConnection(async (conn, ws, _send, tick, closed) => {
        const first = conn.startGeneration("a");
        const second = conn.startGeneration("a");
        const [ended, running] = order === "first" ? [first, second] : [second, first];
        conn.endGeneration(ended, ws);
        tick(300);
        assertEquals(closed, []);
        conn.abortGeneration("a");
        assertEquals([ended.aborted, running.aborted], [false, true]);
        conn.endGeneration(running, ws);
        tick(60);
        assertEquals(closed, [4002]);
      }),
    );
  }

  await t.step("closing the connection aborts every generation with the same id", () =>
    withConnection(async (conn, ws) => {
      const signals = ["a", "a", "a"].map((id) => conn.startGeneration(id));
      conn.endGeneration(signals[1]!, ws);
      conn.dispose();
      assertEquals(
        signals.map((signal) => signal.aborted),
        [true, false, true],
      );
    }),
  );
});
