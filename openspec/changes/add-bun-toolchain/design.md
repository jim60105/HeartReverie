# Design

## Context

Trial results with Bun 1.4.4 on a scratch clone: the server started with all 24 plugins, a chat whose upstream waited 12 seconds completed, WebSocket authentication worked, `SIGTERM` exited 0, and all 1,019 frontend tests passed with the versions from `deno.lock`. Three defaults of Bun differ from what the server needs:

1. `Bun.serve` closes a connection that sends nothing for 10 seconds. `POST .../chat` sends nothing until the model finishes.
2. Bun loads `.env`, `.env.local` and mode-specific variants by itself.
3. Bun does not resolve `jsr:` specifiers, or `npm:` specifiers with a version. The first-party plugins use both.

## Goals / Non-Goals

**Goals:** `bun run typecheck`, `bun run build:reader` and `bun run test:coverage` pass; all Deno tasks still pass.

**Non-Goals:** the Containerfile, `scripts/serve.sh`, removal of any Deno file, formatter or linter changes, and a `Deno` global shim for third-party plugins, which is deliberately not provided.

## Decisions

### Manifest

`package.json`:

```json
{
  "name": "heartreverie",
  "version": "0.14.0",
  "private": true,
  "type": "module",
  "license": "AGPL-3.0-or-later",
  "scripts": {
    "start": "bun --no-env-file writer/server.ts",
    "typecheck": "tsc -p tsconfig.json",
    "dev:reader": "cd reader-src && bun --bun x vite",
    "build:reader": "cd reader-src && bun x vue-tsc --noEmit && bun --bun x vite build --outDir ../reader-dist",
    "test": "bun run test:backend && bun run test:frontend",
    "test:backend": "bun test --no-env-file --isolate ./tests/writer ./tests/plugins ./tests/themes ./scripts/__tests__",
    "test:backend:coverage": "bun test --no-env-file --isolate --coverage --coverage-reporter=lcov --coverage-dir=coverage/backend ./tests/writer ./tests/plugins ./tests/themes ./scripts/__tests__",
    "test:frontend": "cd reader-src && bun --bun x vitest run",
    "test:frontend:coverage": "cd reader-src && bun --bun x vitest run --coverage",
    "coverage:clean": "rm -rf coverage/backend coverage/frontend coverage.lcov",
    "coverage:merge": "bun scripts/coverage.ts merge coverage/backend/lcov.info coverage/frontend/lcov.info coverage.lcov",
    "coverage:summary": "bun scripts/coverage.ts summary coverage.lcov",
    "coverage:threshold": "bun scripts/coverage.ts gate coverage.lcov 85",
    "test:coverage": "bun run coverage:clean && bun run test:backend:coverage && bun run test:frontend:coverage && bun run coverage:merge && bun run coverage:summary && bun run coverage:threshold",
    "introspect:hooks": "bun --no-env-file scripts/introspect-hooks.ts",
    "check:vento-helpers": "bun --no-env-file scripts/check-vento-helpers.ts",
    "fmt": "deno fmt",
    "fmt:check": "deno fmt --check",
    "lint": "deno lint"
  },
  "dependencies": {
    "@hono/hono": "npm:hono@4.12.14",
    "@std/toml": "npm:@jsr/std__toml@1.0.11",
    "@std/yaml": "npm:@jsr/std__yaml@1.0.12",
    "ventojs": "2.3.1"
  },
  "devDependencies": {
    "@codemirror/autocomplete": "6.20.2",
    "@codemirror/commands": "6.10.3",
    "@codemirror/language": "6.12.3",
    "@codemirror/lint": "6.9.6",
    "@codemirror/state": "6.6.0",
    "@codemirror/view": "6.42.1",
    "@lezer/highlight": "1.2.3",
    "@std/assert": "npm:@jsr/std__assert@1.0.19",
    "@std/testing": "npm:@jsr/std__testing@1.0.17",
    "@tailwindcss/postcss": "4.2.2",
    "@types/bun": "1.4.4",
    "@vitejs/plugin-vue": "6.0.6",
    "@vitest/coverage-v8": "4.1.4",
    "@vue/test-utils": "2.4.6",
    "@vueuse/core": "12.8.2",
    "diff": "7.0.0",
    "dompurify": "3.4.0",
    "happy-dom": "20.9.0",
    "marked": "18.0.0",
    "postcss": "8.5.10",
    "tailwindcss": "4.2.2",
    "typescript": "6.0.2",
    "vite": "8.0.8",
    "vitest": "4.1.4",
    "vue": "3.5.32",
    "vue-router": "5.0.4",
    "vue-tsc": "3.2.6"
  }
}
```

The aliases keep every existing import specifier valid. `.npmrc` contains `@jsr:registry=https://npm.jsr.io`. Create `bun.lock` with `bun install` and commit it. If a package has no version with the listed number on npm, stop and report it instead of choosing another.

`bunfig.toml`:

```toml
[test]
coverageSkipTestFiles = true
coveragePathIgnorePatterns = ["tests/**", "../**", "**/node_modules/**"]
```

Bun and Deno both write `node_modules/` with different layouts. Contributors delete it when they alternate between the two; CI uses separate jobs.

### Type checking

Root `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "Preserve",
    "moduleResolution": "bundler",
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "types": ["bun"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["writer/**/*.ts", "plugins/**/*.ts", "scripts/**/*.ts", "tests/**/*.ts"]
}
```

A trial run over `writer`, `plugins` and `scripts` showed these errors besides the missing `Deno` global. Fix them without `any` and without `@ts-ignore`:

| Location | Fix |
| --- | --- |
| `template-lint-check.ts:31`, `template-lint.ts:31`, `template-preview.ts:18`, `template.ts:19`, `writer/types/story.ts:168` | import types from `ventojs/core/environment.js`, the form `vento-message-tag.ts` already uses |
| `chat-stream.ts:243` | annotate the chunk with the return type of `reader.read()` |
| `routes/plugin-actions-execute.ts:137` | handle `null` before passing the value to a `string` parameter |
| `routes/ws.ts:46` | `onMessage` returns `void`; discard the promise with `void conn.onMessage(ws, evt)` after confirming that `onMessage` handles its own rejections |
| `scripts/check-vento-helpers.ts:14` | declare `filters` in `writer/vendor/ventojs.d.ts` |
| `scripts/coverage.ts:46` | `printUsage` ends in `process.exit`, typed `never` |

Tests were not part of that trial. Fix what `tsc` reports there under the same rule. `http-deno.ts` declares the part of `Deno.serve` it uses with a module-scoped `declare const Deno: { ... }`, so it compiles without Deno's types.

### Bun HTTP adapter

`writer/runtime/http-bun.ts` implements the contract in `writer/runtime/types.ts`:

```ts
const server = Bun.serve({
  port: options.port,
  hostname: options.hostname,
  idleTimeout: 0,
  development: false,
  websocket,
  fetch: (req, srv) =>
    handler(req, {
      server: srv,
      remoteAddr: { hostname: srv.requestIP(req)?.address ?? "unknown" },
    }),
});
```

`websocket`, `upgradeWebSocket` and `serveStatic` come from `@hono/hono/bun`; that `upgradeWebSocket` finds the server in `c.env.server`. Extend `HttpEnv` with `readonly server?: unknown`. `development: false` keeps stack traces out of error responses. The WebSocket idle timeout keeps Bun's default, which pings live peers. `shutdown()` calls `server.stop(true)`.

`http.ts` becomes:

```ts
const impl = "Bun" in globalThis
  ? await import("./http-bun.ts")
  : await import("./http-deno.ts");
export const { serveHttp, serveStatic, upgradeWebSocket } = impl;
```

### Legacy plugin specifiers

`writer/runtime/legacy-specifiers.ts` exports `installLegacySpecifiers(coreRoot: string): void`. `server.ts` and `scripts/introspect-hooks.ts` call it before `pluginManager.init()`; it returns immediately when `Bun` is not defined. It registers a `Bun.plugin` with `onResolve({ filter: /.*/, namespace })` for the namespaces `jsr` and `npm`. A filter of `/^jsr:/` in the default namespace does not match; this was tested.

Resolution strips the version (`@std/path@^1.1.4` becomes `@std/path`, `sharp@0.34` becomes `sharp`) and keeps any subpath. It then calls `Bun.resolveSync` from the importing file's directory, and from `coreRoot` if that fails. If both fail, the thrown message names the specifier and says to run `bun install` in the plugin directory. Nothing is downloaded at run time, unlike Deno. `installLegacySpecifiers` is safe to call twice.

### CI

Add job `bun` to `.github/workflows/ci.yaml` with `actions/checkout@v6`, `oven-sh/setup-bun@v2` (`bun-version: "1.4.4"`), `bun install --frozen-lockfile`, `bun run typecheck`, `bun run build:reader` and `bun run test:coverage`. Do not upload its coverage; the Deno job still owns Codecov.

## Risks / Trade-offs

- [Bun counts covered lines differently from Deno] → a trial measured 91.5% for the backend and 86.4% for the frontend, both above the gate. If the combined figure is still not above 85, stop and report the number. Do not lower the gate or exclude production files.
- [Two manifests drift] → they coexist only until the next change.
- [`idleTimeout: 0` leaves dead HTTP connections to TCP] → same as the current Deno server; a reverse proxy may impose its own limit.
