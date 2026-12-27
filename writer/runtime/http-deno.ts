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

import { serveStatic, upgradeWebSocket } from "@hono/hono/deno";
import type { HttpHandler, HttpRuntime, HttpServerHandle, HttpServerOptions } from "./types.ts";

interface DenoServer {
  readonly addr: { readonly port: number };
  shutdown(): Promise<void>;
}

// Declares only what this file uses, so it compiles without Deno's own types.
declare const Deno: {
  serve(
    options: { port: number; hostname?: string; onListen: (addr: { port: number }) => void },
    handler: (
      req: Request,
      info: { remoteAddr: { hostname: string } },
    ) => Response | Promise<Response>,
  ): DenoServer;
};

function serveHttp(handler: HttpHandler, options: HttpServerOptions): HttpServerHandle {
  const server = Deno.serve(
    {
      port: options.port,
      ...(options.hostname === undefined ? {} : { hostname: options.hostname }),
      onListen: (addr) => options.onListen?.({ port: addr.port }),
    },
    (req, info) => handler(req, { remoteAddr: { hostname: info.remoteAddr.hostname } }),
  );
  return { port: server.addr.port, shutdown: () => server.shutdown() };
}

export const runtime: HttpRuntime = { serveHttp, serveStatic, upgradeWebSocket };
