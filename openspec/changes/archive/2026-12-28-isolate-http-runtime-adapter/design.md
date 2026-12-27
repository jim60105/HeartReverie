# Design

## Context

- `writer/server.ts:87-108` builds `Deno.ServeTcpOptions`, calls `Deno.serve`, and registers two signal listeners.
- `writer/app.ts:20,216,230` imports `serveStatic` from `@hono/hono/deno` and computes roots relative to `Deno.cwd()`.
- `writer/app.ts:83` reads `c.env?.remoteAddr?.hostname || "unknown"`. If a runtime does not supply `remoteAddr`, every client silently shares the `"unknown"` bucket.
- `writer/app.ts:21` imports `join` and `relative` from `@std/path`; the SPA fallback at `:271-274` uses `Deno.readTextFile` and `Deno.errors.NotFound`.
- `writer/routes/ws.ts:16` imports `upgradeWebSocket` from `@hono/hono/deno`.

## Goals / Non-Goals

**Goals:** `Deno.` and `@hono/hono/deno` appear only in `writer/runtime/http-deno.ts`, and no `@std/path`, `@std/crypto` or `@std/dotenv` import remains in `writer/`.

**Non-Goals:** any Bun implementation (that is `add-bun-toolchain`), changes to routes, limits, timeouts or the WebSocket protocol.

## Decisions

### Adapter contract

The code below was run on Deno and Bun against a small Hono app (client address, WebSocket echo, 11-second handler, shutdown), and passes `deno check` and `tsc`.

`writer/runtime/types.ts`:

```ts
import type { MiddlewareHandler } from "@hono/hono";
import type { UpgradeWebSocket } from "@hono/hono/ws";
export interface HttpEnv { readonly remoteAddr: { readonly hostname: string } }
export type HttpHandler = (req: Request, env: HttpEnv) => Response | Promise<Response>;
export interface HttpServerOptions { readonly port: number; readonly hostname?: string; readonly onListen?: (addr: { readonly port: number }) => void }
export interface HttpServerHandle { readonly port: number; shutdown(): Promise<void> }
export interface HttpRuntime {
  serveHttp(handler: HttpHandler, options: HttpServerOptions): HttpServerHandle;
  serveStatic(options: { root?: string; path?: string; rewriteRequestPath?: (path: string) => string }): MiddlewareHandler;
  readonly upgradeWebSocket: UpgradeWebSocket;
}
```

`writer/runtime/http-deno.ts`:

```ts
import { serveStatic, upgradeWebSocket } from "@hono/hono/deno";
import type { HttpHandler, HttpRuntime, HttpServerHandle, HttpServerOptions } from "./types.ts";
interface DenoServer { readonly addr: { readonly port: number }; shutdown(): Promise<void> }
declare const Deno: { serve(options: { port: number; hostname?: string; onListen: (addr: { port: number }) => void }, handler: (req: Request, info: { remoteAddr: { hostname: string } }) => Response | Promise<Response>): DenoServer };
function serveHttp(handler: HttpHandler, options: HttpServerOptions): HttpServerHandle {
  const server = Deno.serve(
    { port: options.port, ...(options.hostname === undefined ? {} : { hostname: options.hostname }), onListen: (addr) => options.onListen?.({ port: addr.port }) },
    (req, info) => handler(req, { remoteAddr: { hostname: info.remoteAddr.hostname } }),
  );
  return { port: server.addr.port, shutdown: () => server.shutdown() };
}
export const runtime: HttpRuntime = { serveHttp, serveStatic, upgradeWebSocket };
```

`rewriteRequestPath` is part of the contract because the `/assets/*` route uses it.

The module-scoped `declare const Deno` lets this file compile without Deno's types later. `port: 0` returns the bound port, which the tests use. `writer/runtime/http.ts` contains `import { runtime } from "./http-deno.ts";` and `export const { serveHttp, serveStatic, upgradeWebSocket } = runtime;`. Everything else imports from `./runtime/http.ts`.

In `app.ts`, take `join` and `relative` from `node:path`, and use `fs.readFile(indexPath, "utf8")` with `isNotFound(err)` in the SPA fallback; the 404 and 500 responses stay as they are.

`server.ts` calls `serveHttp((req, env) => app.fetch(req, env), { port: config.PORT, hostname: "::", onListen })` with the existing log line. The rate limiter keeps its current expression; the typed `HttpEnv` makes a missing address a compile error in every adapter.

### Signals

`process.on("SIGINT", shutdown)` and `process.on("SIGTERM", shutdown)`. `shutdown` guards against a second signal with a module-level boolean, flushes the log and calls `process.exit(0)`.

### `.env` loading

`writer/runtime/load-env.ts` runs on import. It reads `.env` in `process.cwd()` with `readFileSync`, parses it with `parseEnv` from `node:util` (present in Deno 2.9 and Bun 1.4.4), and assigns only keys not already in `process.env`. A missing file is ignored; any other read error is rethrown. It stays the first import in `server.ts` and `scripts/introspect-hooks.ts`, because `writer/lib/config.ts` reads the environment while it loads.

`parseEnv` was compared with the locked `@std/dotenv` 0.225.6 on Deno 2.9. They agree on comments, `export`, quotes, `\n` in double quotes, `#` in unquoted values, CRLF between lines, empty values and malformed lines. They differ as follows:

- `@std/dotenv` expands `$VAR` and `${VAR}` in unquoted values; `parseEnv` keeps them literally. `.env.example` uses none.
- `@std/dotenv` turns `\t` and `\r` in double quotes into control characters; `parseEnv` keeps them as written (on Bun it still converts `\r`).
- `@std/dotenv` cuts a double-quoted value at `\"`; `parseEnv` keeps the whole value including the backslash.
- `@std/dotenv` drops one line break directly after the opening and before the closing quote; `parseEnv` keeps both, and turns CRLF inside quotes into LF.
- `parseEnv` strips backticks around a value and accepts names that `@std/dotenv` rejected with a warning (`a-b`, `a.b`, `1a`).
- On Deno and Node, `parseEnv` keeps a leading byte-order mark as part of the first name. `load-env.ts` removes it, so that the first variable of such a file still loads.

Record these under Unreleased in `CHANGELOG.md` as a behaviour change, except the rejected names and the byte-order mark.

### Dependencies

Remove `@std/dotenv` and `@std/crypto` from `deno.json`. The earlier changes ended the use of `@std/crypto` but left its entry, and no later change names it. `deno install` also adds the missing `@std/async` dependency of `@std/testing` to `deno.lock`; it does the same on the base commit.

### Tests

In `tests/writer/routes/ws_test.ts`, `ws_coverage_test.ts` and `ws_chat_error_test.ts`, replace `Deno.serve({ port: 0, ... }, app.fetch)` with `serveHttp((req, env) => app.fetch(req, env), { port: 0 })`, and read `server.port` instead of casting `server.addr`.

New tests:

- `tests/writer/runtime/http_test.ts`: a request over a real socket on `::` receives `127.0.0.1` or `::ffff:127.0.0.1` in `env.remoteAddr.hostname`, and `rateLimiter` counts that address and another one separately; `shutdown()` resolves and the port stops accepting connections; a client disconnect aborts the request signal.
- `tests/writer/runtime/load_env_test.ts`: run a child script in a temporary directory whose `.env` defines two keys, one of which is already set in the child's environment. The set key wins, also when it is set to an empty string, the other is loaded, and `.env.local` is ignored. Further runs cover a byte-order mark, a missing `.env` (succeeds) and an unreadable one (fails).
- `tests/writer/routes/spa_fallback_test.ts` gains steps for `/assets/*` and for a missing `index.html`.

## Risks / Trade-offs

- [`HttpEnv` differs from Deno's `ServeHandlerInfo`] → no code reads other members; `git grep -n 'c\.env'` lists the single use.
- [Rollback] → revert the commits.
