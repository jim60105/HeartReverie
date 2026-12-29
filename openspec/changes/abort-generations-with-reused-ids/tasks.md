# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/abort-generations-with-reused-ids/design.md
}
```

## 1. Regression tests

- [ ] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate ./tests/writer/routes/ws_test.ts` fails in the step "chat:abort works for a generation whose id was used again" with "Timeout waiting for message". The type check fails until 2.1, because the test passes a signal to `endGeneration()`.

## 2. Server

- [ ] 2.1 Apply the patch `code`. Verify that `bun test --no-env-file --isolate ./tests/writer/routes/ws_test.ts ./tests/writer/routes/ws_connection_test.ts` passes.

## 3. Acceptance

- [ ] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
