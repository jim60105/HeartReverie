# Design

## Context

- `writer/server.ts:87-108` builds `Deno.ServeTcpOptions`, calls `Deno.serve`, and registers two signal listeners.
- `writer/app.ts:20,216,230` imports `serveStatic` from `@hono/hono/deno` and computes roots relative to `Deno.cwd()`.
- `writer/app.ts:83` reads `c.env?.remoteAddr?.hostname || "unknown"`. If a runtime does not supply `remoteAddr`, every client silently shares the `"unknown"` bucket.
- `writer/routes/ws.ts:16` imports `upgradeWebSocket` from `@hono/hono/deno`.

## Goals / Non-Goals

**Goals:** `Deno.` and `@hono/hono/deno` appear only in `writer/runtime/http-deno.ts`.

**Non-Goals:** any Bun implementation (that is `add-bun-toolchain`), changes to routes, limits, timeouts or the WebSocket protocol.

## Decisions

### Adapter contract

`writer/runtime/types.ts`:

```ts
export interface HttpEnv {
  readonly remoteAddr: { readonly hostname: string };
}
export type HttpHandler = (req: Request, env: HttpEnv) => Response | Promise<Response>;
export interface HttpServerOptions {
  readonly port: number;
  readonly hostname?: string;
  readonly onListen?: (addr: { readonly port: number }) => void;
}
export interface HttpServerHandle {
  readonly port: number;
  shutdown(): Promise<void>;
}
```

`writer/runtime/http-deno.ts` exports `serveHttp(handler, options): HttpServerHandle`, and re-exports `serveStatic` and `upgradeWebSocket` from `@hono/hono/deno`. `serveHttp` calls `Deno.serve`, passes `{ remoteAddr: { hostname: info.remoteAddr.hostname } }` as the second handler argument, and returns the bound port, so `port: 0` works in tests. `writer/runtime/http.ts` re-exports all three from `./http-deno.ts`. Everything else imports from `./runtime/http.ts`.

`server.ts` calls `serveHttp((req, env) => app.fetch(req, env), { port: config.PORT, hostname: "::", onListen })` with the existing log line. The rate limiter keeps its current expression; the typed `HttpEnv` makes a missing address a compile error in every adapter.

### Signals

`process.on("SIGINT", shutdown)` and `process.on("SIGTERM", shutdown)`. `shutdown` guards against a second signal with a module-level boolean, flushes the log and calls `process.exit(0)`.

### `.env` loading

`writer/runtime/load-env.ts` runs on import. It reads `.env` in `process.cwd()` with `readFileSync`, parses it with `parseEnv` from `node:util` (present in Deno 2.9 and Bun 1.4.4), and assigns only keys not already in `process.env`. A missing file is ignored; any other read error is rethrown. It stays the first import in `server.ts` and `scripts/introspect-hooks.ts`, because `writer/lib/config.ts` reads the environment while it loads.

`@std/dotenv` also expands `${VAR}` references; `parseEnv` does not. `.env.example` uses none. Record this in `CHANGELOG.md` under Unreleased as a behaviour change.

### Tests

In `tests/writer/routes/ws_test.ts`, `ws_coverage_test.ts` and `ws_chat_error_test.ts`, replace `Deno.serve({ port: 0, ... }, app.fetch)` with `serveHttp((req, env) => app.fetch(req, env), { port: 0 })`, and read `server.port` instead of casting `server.addr`.

New tests:

- `tests/writer/runtime/http_test.ts`: a request over a real socket receives `127.0.0.1` or `::ffff:127.0.0.1` in `env.remoteAddr.hostname`; `shutdown()` resolves and the port stops accepting connections; two apps wrapped in `rateLimiter` count two different `env` addresses separately.
- `tests/writer/runtime/load_env_test.ts`: run a child script in a temporary directory whose `.env` defines two keys, one of which is already set in the child's environment. The set key wins, the other is loaded. A second run without `.env` succeeds.

## Risks / Trade-offs

- [`HttpEnv` differs from Deno's `ServeHandlerInfo`] → no code reads other members; `git grep -n 'c\.env'` lists the single use.
- [Rollback] → revert the commits.
