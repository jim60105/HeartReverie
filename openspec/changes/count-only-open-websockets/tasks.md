# Tasks

Use the code in `design.md` verbatim. Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`.

## 1. Regression test

- [x] 1.1 Append the test "ws slots" to `tests/writer/routes/ws_test.ts`. Verify that `bun test --no-env-file --isolate ./tests/writer/routes/ws_test.ts` reports "ws slots" as failed and all other tests of the file as passed.

## 2. Server

- [x] 2.1 Change `writer/routes/ws.ts` and `writer/routes/ws-connection.ts`. Verify that `grep -n liveConnections writer/routes/ws.ts` prints nothing. The steps "a message above 1 MiB closes the connection" and "a client that does not read the answers is disconnected" still fail.
- [x] 2.2 Change `writer/runtime/http-bun.ts`. Verify that the command of 1.1 passes completely.

## 3. Acceptance

- [ ] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
- [ ] 3.2 Build an image with `podman build -t f1-ws:latest .` and run the container check of `design.md` with `IMG=f1-ws:latest`. The output is the expected one. Remove the image and `$T`.

## Workflow follow-up

- `repair-docs-and-skill-links` adds the changelog entry.
