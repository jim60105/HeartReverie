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

import { serveStatic, upgradeWebSocket, websocket } from "@hono/hono/bun";
import type { HttpHandler, HttpRuntime, HttpServerHandle, HttpServerOptions } from "./types.ts";

interface BunServer {
  readonly port?: number;
  requestIP(req: Request): { address: string } | null;
  stop(closeActiveConnections: boolean): Promise<void>;
}

// Declares only what this file uses, so it compiles without Bun's own types.
declare const Bun: {
  serve(options: {
    port: number;
    hostname?: string;
    idleTimeout: number;
    development: boolean;
    websocket: unknown;
    fetch: (req: Request, server: BunServer) => Response | Promise<Response>;
  }): BunServer;
};

function serveHttp(handler: HttpHandler, options: HttpServerOptions): HttpServerHandle {
  const server = Bun.serve({
    port: options.port,
    ...(options.hostname === undefined ? {} : { hostname: options.hostname }),
    // By default Bun closes a connection that is silent for ten seconds, but a
    // chat request sends nothing until the model has finished.
    idleTimeout: 0,
    // Keeps stack traces out of error responses.
    development: false,
    websocket,
    fetch: (req, server) =>
      handler(req, {
        server,
        remoteAddr: { hostname: server.requestIP(req)?.address ?? "unknown" },
      }),
  });
  const port = server.port ?? options.port;
  options.onListen?.({ port });
  // Without `true`, Bun waits until every WebSocket client has disconnected.
  return { port, shutdown: () => server.stop(true) };
}

export const runtime: HttpRuntime = { serveHttp, serveStatic, upgradeWebSocket };
