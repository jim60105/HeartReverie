# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/refuse-writes-in-reader-only-mode/design.md
}
```

Start only after `keep-tests-out-of-playground`, `survive-broken-plugins` and `show-why-requests-fail` are merged into the base of the worktree.

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate tests/writer/routes/reader_only_test.ts` fails because `writer/lib/reader-only.ts` does not exist, and that `bun run test:frontend` fails in exactly one test, "shows why a story was not created".

## 2. Code

- [x] 2.1 Apply the patch `code`. Verify that `bun test --no-env-file --isolate tests/writer/routes/reader_only_test.ts` passes 2 tests, and that `bun run test:frontend` has 0 failures.
- [x] 2.2 Check that the test finds a missing guard: remove the line `app.use("*", readerOnlyGuard);` from `writer/app.ts`, run the first command of 2.1, and verify that "refuses every route that is not listed as a check" fails. Undo the edit.

## 3. Documentation

- [x] 3.1 Apply the patch `docs`.
- [x] 3.2 Add to `CHANGELOG.md`, at the end of `### Changed` below `## [Unreleased]`:

  ```markdown
  - **BREAKING: `HEARTREVERIE_READER_ONLY=1` makes the server read-only.** It used to hide only the plugin settings. Now the server refuses every request that changes stories, settings, templates or lore, or that starts a generation or a plugin action, including requests to plugins, and the reader says why. Reading, exporting, the prompt preview and the template check still work. The server no longer saves the reading progress, and a position saved earlier stays as it is. If you set the variable and still want to write, remove it. Without the variable nothing changes.
  ```

## 4. Acceptance

- [x] 4.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass. The lint command prints warnings that were there before; only its exit code counts.
- [x] 4.2 Start the server with an empty directory of your own as data directory and as working directory, and a free port that is not 7860 or 8080. `<worktree>` and `<empty directory>` are absolute paths:

  ```bash
  cd <empty directory>
  env -i PATH="$PATH" HOME="$PWD" PORT=18473 PASSPHRASE=x HEARTREVERIE_READER_ONLY=1 \
    PLAYGROUND_DIR="$PWD/data" LOG_FILE= LLM_LOG_FILE= THEME_DIR=<worktree>/themes READER_DIR=<worktree>/reader-dist \
    bun --no-env-file <worktree>/writer/server.ts & server=$!
  sleep 3
  curl -s -w ' %{http_code}\n' -H 'X-Passphrase: x' -X POST http://localhost:18473/api/stories/a/b/init
  curl -s -o /dev/null -w '%{http_code}\n' -H 'X-Passphrase: x' http://localhost:18473/api/stories
  kill "$server"
  ```

  Verify that the first request prints a body with `"type":"reader-only"` and 403, and the second one 200. Verify that no process is left.
