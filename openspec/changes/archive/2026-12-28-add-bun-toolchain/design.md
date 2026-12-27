# Design

## Context

Trial results with Bun 1.4.4 on a scratch clone: the server started with all 24 plugins, a chat whose upstream waited 12 seconds completed, WebSocket authentication worked, `SIGTERM` exited 0, and all 1,019 frontend tests passed with the versions from `deno.lock`. Four defaults of Bun differ from what the server needs:

1. `Bun.serve` closes a connection that sends nothing for 10 seconds. `POST .../chat` sends nothing until the model finishes.
2. Bun loads `.env`, `.env.local` and mode-specific variants by itself.
3. Bun does not resolve `jsr:` specifiers, or `npm:` specifiers with a version. The first-party plugins use both.
4. Bun's `fetch` ends a request that receives nothing for five minutes. A reasoning model can be silent for longer.

## Goals / Non-Goals

**Goals:** `bun run typecheck`, `bun run build:reader` and `bun run test:coverage` pass; all Deno tasks still pass.

**Non-Goals:** a Bun container image, `scripts/serve.sh`, removal of any Deno file, formatter or linter changes, and a `Deno` global shim for third-party plugins, which is deliberately not provided.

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
    "start": "bun --no-install --no-env-file writer/server.ts",
    "typecheck": "tsc -p tsconfig.json",
    "dev:reader": "cd reader-src && bun --bun x --no-install vite",
    "build:reader": "cd reader-src && bun x --no-install vue-tsc --noEmit && bun --bun x --no-install vite build --outDir ../reader-dist",
    "test": "bun run test:backend && bun run test:frontend",
    "test:backend": "bun test --no-env-file --isolate ./tests/writer ./tests/plugins ./tests/themes ./scripts/__tests__",
    "test:backend:coverage": "bun test --no-env-file --isolate --coverage --coverage-reporter=lcov --coverage-dir=coverage/backend ./tests/writer ./tests/plugins ./tests/themes ./scripts/__tests__",
    "test:frontend": "cd reader-src && bun --bun x --no-install vitest run",
    "test:frontend:coverage": "cd reader-src && bun --bun x --no-install vitest run --coverage",
    "coverage:clean": "rm -rf coverage/backend coverage/frontend coverage.lcov",
    "coverage:merge": "bun scripts/coverage.ts merge coverage/backend/lcov.info coverage/frontend/lcov.info coverage.lcov",
    "coverage:summary": "bun scripts/coverage.ts summary coverage.lcov",
    "coverage:threshold": "bun scripts/coverage.ts gate coverage.lcov 85",
    "test:coverage": "bun run coverage:clean && bun run test:backend:coverage && bun run test:frontend:coverage && bun run coverage:merge && bun run coverage:summary && bun run coverage:threshold",
    "introspect:hooks": "bun --no-install --no-env-file scripts/introspect-hooks.ts",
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
[install]
# Never download a missing package while running code.
auto = "disable"

[test]
coverageSkipTestFiles = true
coveragePathIgnorePatterns = ["tests/**", "../**", "**/node_modules/**"]
```

`bun x` ignores `auto`, so the scripts pass `--no-install` to it.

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
    "noImplicitAny": true,
    "strictNullChecks": true,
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

`tsc` showed these errors. Fix them without `any` and without `@ts-ignore`:

| Location | Fix |
| --- | --- |
| `template-lint-check.ts:31`, `template-lint.ts:31`, `template-preview.ts:18`, `template.ts:19`, `writer/types/story.ts:168` | import types from `ventojs/core/environment.js`, the form `vento-message-tag.ts` already uses |
| the default export of `ventojs` lacks `filters`, `use` and the rest of `Environment` | delete `writer/vendor/ventojs.d.ts`; it hides the types that the package ships |
| `chat-stream.ts:243` | annotate the chunk with the return type of `reader.read()` |
| 17 `globalThis.fetch` stubs in `tests/writer/routes/` lack Bun's `fetch.preconnect` | cast them with `as typeof fetch`, as `ws_test.ts` already does |

`http-deno.ts` declares the part of `Deno.serve` it uses with a module-scoped `declare const Deno: { ... }`, so it compiles without Deno's types.

### Bun HTTP adapter

Add `readonly server?: unknown` to `HttpEnv`; Hono's Bun helper finds the server in `c.env.server`. `writer/runtime/http-bun.ts`:

```ts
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
```

`development: false` keeps stack traces out of error responses. The WebSocket idle timeout keeps Bun's default, which pings live peers. The module-scoped `declare const Bun` is required because `deno test` type-checks literal dynamic imports; without it Deno reports `Cannot find name 'Bun'`. `legacy-specifiers.ts` declares the members it uses in the same way.

`http.ts` becomes:

```ts
import type { HttpRuntime } from "./types.ts";

const { runtime }: { runtime: HttpRuntime } = "Bun" in globalThis
  ? await import("./http-bun.ts")
  : await import("./http-deno.ts");

export const { serveHttp, serveStatic, upgradeWebSocket } = runtime;
```

The limit of ten seconds takes effect after twelve, so the test waits 15 seconds. `shutdown()` differs between the adapters: Deno waits for in-flight requests, Bun closes them, because `stop()` without `true` waits for every WebSocket client. Only tests call it, and its comment in `types.ts` says so.

### Silent models

`performLlmFetch` passes `timeout: false`, an option of Bun's `fetch` that other runtimes ignore. A trial with the default limit failed after 361 seconds of silence. The test runs a child process with `BUN_CONFIG_HTTP_IDLE_TIMEOUT=1` and ten seconds of silence, once before the headers and once inside the body.

### Container image

Deno reads `package.json` and records its entries in `deno.lock`. When Deno finds such a lockfile without the `package.json`, it resolves every package again: a trial build used vite 8.4.6 instead of 8.0.8. The image therefore copies `package.json` and `.npmrc` next to `deno.json` and `deno.lock` in all three Deno stages. The final stage needs them too, because Deno checks the lockfile when the server starts.

### Legacy plugin specifiers

`writer/runtime/legacy-specifiers.ts` exports `installLegacySpecifiers(coreRoot: string): void`. `server.ts` and `scripts/introspect-hooks.ts` call it before `pluginManager.init()`; it returns immediately when `Bun` is not defined. It registers a `Bun.plugin` with `onResolve({ filter: /.*/, namespace })` for the namespaces `jsr` and `npm`. A filter of `/^jsr:/` in the default namespace does not match; this was tested.

Resolution strips the version (`@std/path@^1.1.4` becomes `@std/path`, `sharp@0.34` becomes `sharp`) and keeps any subpath. It then calls `Bun.resolveSync` from the importing file's directory, and from `coreRoot` if that fails. If both fail, the thrown message names the specifier, contains the resolver's own error, and says to run `bun install` in the plugin directory. Nothing is downloaded at run time, unlike Deno. `installLegacySpecifiers` is safe to call twice.

Bun installs missing packages by itself when no `node_modules` directory exists above the importing file. `auto = "disable"` in `bunfig.toml` prevents that. The scripts that load plugins also pass `--no-install`, because `bunfig.toml` is only read from the working directory.

### Core test that loads the sibling plugins

`tests/writer/lib/plugin-manager-schema-load.test.ts:338` loads every plugin of `../HeartReverie_Plugins` and expects each one with a settings schema to be registered. The loader drops a plugin whose backend import fails. Call `installLegacySpecifiers` with the core root before `pm.init()`. The test keeps its skip for a missing sibling directory. When the directory exists without installed packages it fails, and the message must say to run `bun install` there.

### CI

Add job `bun` to `.github/workflows/ci.yaml` with `actions/checkout@v6`, `oven-sh/setup-bun@v2` (`bun-version: "1.4.4"`), `bun install --frozen-lockfile`, `bun run typecheck`, `bun run build:reader` and `bun run test:coverage`. Do not upload its coverage; the Deno job still owns Codecov.

## Risks / Trade-offs

- [Bun counts covered lines differently from Deno] → a trial measured 91.5% for the backend and 86.4% for the frontend, both above the gate. If the combined figure is still not above 85, stop and report the number. Do not lower the gate or exclude production files.
- [`vue-tsc` checks nothing when Bun executes it] → a type error planted in a `.vue` file gave exit code 0 on Bun and 2 on Node. `bun x` runs `vue-tsc` on Node when Node is installed, as on the CI runner. The next change has to provide Node, or another check, in the image stage that builds the frontend.
- [Two manifests drift] → they coexist only until the next change.
- [`idleTimeout: 0` leaves dead HTTP connections to TCP] → same as the current Deno server; a reverse proxy may impose its own limit.
