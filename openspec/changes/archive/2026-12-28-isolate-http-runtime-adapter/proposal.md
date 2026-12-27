# Proposal

## Why

After the filesystem work, the remaining Deno dependencies in `writer/` are the HTTP server, the WebSocket upgrade, static files, the client address used for rate limiting, signals, and `.env` loading. Each behaves differently on Bun. Collecting them behind one module makes the later runtime switch a one-file change.

## What Changes

- Add `writer/runtime/http.ts`, the only module that knows which HTTP runtime is in use, with a Deno implementation.
- Add `writer/runtime/load-env.ts`, which replaces `@std/dotenv/load`.
- `writer/server.ts`, `writer/app.ts` and `writer/routes/ws.ts` use the adapter. Signals and exit use `node:process`.
- Remove the import-map entries of `@std/dotenv` and `@std/crypto`. Nothing in the repository imports either package after this change.
- The seven `Deno.serve` calls in WebSocket tests use the adapter.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime`: add requirements for client-address rate limiting and `.env` loading.
- `websocket-connection`, `streaming-cancellation`, `theme-system`: drop the Deno-specific wording.

## Impact

Four `writer/` files (`errors.ts` only in a comment), the new `writer/runtime/` modules, `scripts/introspect-hooks.ts`, three WebSocket test files and the SPA fallback test, one line in `AGENTS.md`, and removal of `@std/dotenv` and `@std/crypto` from `deno.json` and `deno.lock`. An external plugin that imported either package by bare name through the core import map must use a full specifier.

## Batch:

- depends-on: adopt-node-fs-in-writer-routes
