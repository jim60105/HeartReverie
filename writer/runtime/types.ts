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

import type { MiddlewareHandler } from "@hono/hono";
import type { UpgradeWebSocket } from "@hono/hono/ws";

/** Per-request bindings, available to routes as `c.env`. */
export interface HttpEnv {
  /** Peer address of the connection; the rate limiter counts per hostname. */
  readonly remoteAddr: { readonly hostname: string };
  /** The Bun server; Hono's WebSocket helper looks it up. Absent on Deno. */
  readonly server?: unknown;
}

export type HttpHandler = (req: Request, env: HttpEnv) => Response | Promise<Response>;

export interface HttpServerOptions {
  /** Port to bind; `0` picks a free one, reported by the returned handle. */
  readonly port: number;
  readonly hostname?: string;
  readonly onListen?: (addr: { readonly port: number }) => void;
}

export interface HttpServerHandle {
  readonly port: number;
  /**
   * Stop accepting connections. Deno then waits for in-flight requests, while
   * Bun closes them. Only tests stop a server this way.
   */
  shutdown(): Promise<void>;
}

export interface StaticOptions {
  readonly root?: string;
  readonly path?: string;
  readonly rewriteRequestPath?: (path: string) => string;
}

/** What the backend needs from the runtime it runs on. */
export interface HttpRuntime {
  serveHttp(handler: HttpHandler, options: HttpServerOptions): HttpServerHandle;
  serveStatic(options: StaticOptions): MiddlewareHandler;
  readonly upgradeWebSocket: UpgradeWebSocket;
}
