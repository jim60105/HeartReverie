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

import type { Hono } from "@hono/hono";
import type { WSContext } from "@hono/hono/ws";
import type { AppDeps } from "../types.ts";
import { createLogger } from "../lib/logger.ts";
import { upgradeWebSocket } from "../runtime/http.ts";
import { WsConnection } from "./ws-connection.ts";
import { getMaxWsConnections } from "./ws-auth.ts";

const log = createLogger("ws");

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

/**
 * Register the WebSocket upgrade route at `/api/ws`.
 * Must be called BEFORE body-limit and auth middleware to bypass them.
 */
export function registerWebSocketRoutes(app: Hono, deps: AppDeps): void {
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
}
