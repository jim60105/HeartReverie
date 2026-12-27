# Tasks

Follow the contract in `design.md`. Run commands from the core repository root.

## 1. Adapter

- [x] 1.1 Add `writer/runtime/types.ts`, `http-deno.ts` and `http.ts` with `tests/writer/runtime/http_test.ts`. Verify with `deno test -A tests/writer/runtime/http_test.ts`.
- [x] 1.2 Switch `writer/server.ts`, `writer/app.ts` and `writer/routes/ws.ts` to the adapter and `node:process`, and the three WebSocket test files to `serveHttp`. Verify with `deno test -A tests/writer/routes/`.

## 2. Environment file

- [x] 2.1 Add `writer/runtime/load-env.ts` with `tests/writer/runtime/load_env_test.ts`, use it in `writer/server.ts` and `scripts/introspect-hooks.ts`, remove `@std/dotenv` and the unused `@std/crypto` from `deno.json`, refresh `deno.lock` with `deno install`, and add the `CHANGELOG.md` entry. Verify with `deno test -A tests/writer/runtime/ scripts/__tests__/` and that `git grep -nE '@std/(dotenv|crypto)' -- ':!openspec' ':!CHANGELOG.md'` prints nothing.

## 3. Integration

- [x] 3.1 `git grep -lE '\bDeno\.|hono/deno' -- writer` prints only `writer/runtime/http-deno.ts`, and `git grep -nE '@std/(path|crypto|dotenv)' -- writer plugins scripts ':!scripts/__tests__'` prints nothing.
- [x] 3.2 Run `deno task fmt:check && deno task lint && deno task test:backend`. All pass, with no test removed or ignored.
- [x] 3.3 Run the workspace's mandatory container check with the build and run steps of `scripts/podman-build-run.sh`. In a worktree, or while another `heartreverie` container is in use, run them by hand with separate image tags, container name (below: `heartreverie`), port (below: 8080) and an empty playground. Then `podman logs heartreverie 2>&1 | grep -iE "error|warn"` prints nothing new compared with the same command on the base commit. The registries used by the Containerfile must be reachable and trusted from the host; if a pull fails on TLS trust, stop and report it, do not disable verification. Then load the reader at `http://localhost:8080`, confirm the live chapter view connects over WebSocket, and confirm `podman stop heartreverie` ends within 5 seconds with the shutdown line in the log.
