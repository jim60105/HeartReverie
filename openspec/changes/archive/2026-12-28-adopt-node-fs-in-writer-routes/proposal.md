# Proposal

## Why

`adopt-node-fs-in-writer-lib` moved the library layer to `node:` modules. The route handlers, the built-in plugins and the maintenance scripts still call `Deno.*`, which Bun does not provide.

## What Changes

- Replace `Deno.*`, `@std/path` and `@std/crypto` in 27 files under `writer/routes/`, `plugins/` and `scripts/`.
- `GET` story images reads the file asynchronously. Today it blocks the event loop with a synchronous read.
- Follow each file write that carries a mode with `chmod`, because `fs.writeFile` lets the umask filter the mode and `Deno.writeTextFile` did not.
- No change to routes, status codes, response bodies, file modes or plugin manifests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-editing`, `error-handling-conventions`, `plugin-action-buttons`, `plugin-asset-allowlist`, `plugin-css-injection`, `reading-progress`, `template-editor`, `websocket-chat-streaming`: restate existing behaviour without Deno API names.
- `container-file-permissions`: state that route writes give mode `0o664` regardless of the umask, which is the existing behaviour.

## Impact

Route handlers, `plugins/context-compaction`, `plugins/reading-progress`, `plugins/thinking`, the three TypeScript scripts, and the tests that stub `Deno` for them.

## Batch:

- depends-on: adopt-node-fs-in-writer-lib

`isolate-http-runtime-adapter` follows. It owns `writer/app.ts`, `writer/server.ts` and `writer/routes/ws.ts`, so this change leaves those three files alone.
