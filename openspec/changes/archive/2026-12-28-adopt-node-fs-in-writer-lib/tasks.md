# Tasks

Use the mapping table, file list and symbols in `design.md`. Run commands from the core repository root.

## 1. Error helpers and lint positions

- [x] 1.1 Add `errorCode`, `isNotFound` and `isAlreadyExists` to `writer/lib/errors.ts` as given in design, with tests in `tests/writer/lib/errors_test.ts` covering a real `ENOENT` from `fs.readFile`, a real `EEXIST` from `fs.mkdir`, a plain `Error`, and a non-error value. Verify with `deno test --allow-read --allow-write --allow-env tests/writer/lib/errors_test.ts`.
- [x] 1.2 Change `positionFromError` and its test as described in "Lint positions". Verify with `deno test --allow-read --allow-write --allow-env tests/writer/lib/template-lint-branches_test.ts tests/writer/lib/template-lint_test.ts`.

## 2. Library conversion

- [x] 2.1 Convert the logging files (`logger.ts`, `logger-console.ts`, `logger-file-sink.ts`) and their four stubbed tests plus `llm_logger_test.ts`. Verify with `deno test -A tests/writer/lib/logger_test.ts tests/writer/lib/llm_logger_test.ts`.
- [x] 2.2 Convert the chapter streaming files (`chat-chapter-io.ts`, `chat-chapter-finalize.ts`, `chat-stream.ts`, `chat-stream-and-persist.ts`, `chat-shared.ts`, `chat-llm-fetch.ts`). Verify with `deno test -A tests/writer/lib/chat_*_test.ts`.
- [x] 2.3 Convert the remaining files in the design list and the `story-config` and `usage` stubs, and change the three route conditions named in design. Verify that both commands print nothing:

  ```sh
  git grep -nE '\bDeno\.|@std/path|@std/crypto' -- writer/lib
  git grep -nE '\.(isFile|isDirectory|isSymbolicLink)\b([^(]|$)|\.isSymlink' -- writer/lib
  ```

## 3. Integration

- [x] 3.1 Run `deno task fmt:check && deno task lint && deno task test:backend`. All pass, with no test removed or ignored.
- [x] 3.2 Run the workspace's mandatory container check: `scripts/podman-build-run.sh`, then `podman logs heartreverie 2>&1 | grep -iE "error|warn"` prints nothing new compared with the same command on the base commit. The registries used by the Containerfile must be reachable and trusted from the host; if a pull fails on TLS trust, stop and report it, do not disable verification. Then create a story, send one chat message, and confirm with `podman exec heartreverie stat -c '%a' <chapter file>` that the new chapter has mode `664`.
