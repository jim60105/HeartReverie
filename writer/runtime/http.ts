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

// The only module that knows which HTTP runtime is in use. Everything else
// imports the server, static files and WebSocket upgrade from here.

import type { HttpRuntime } from "./types.ts";

const { runtime }: { runtime: HttpRuntime } = "Bun" in globalThis
  ? await import("./http-bun.ts")
  : await import("./http-deno.ts");

export const { serveHttp, serveStatic, upgradeWebSocket } = runtime;
