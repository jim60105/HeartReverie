# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/align-specs-with-code/design.md
}
```

## 1. Test

- [ ] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate ./tests/writer/lib/plugin-loader-staging_test.ts` passes. In `writer/lib/plugin-loader-staging.ts`, change `parallel: (manifestDecl` to `parallel: opts.parallel ?? (manifestDecl`, verify that the test fails, and undo the change.

## 2. Comments and documentation

- [ ] 2.1 Apply the patch `code`. Verify that `git diff writer` changes comments only.
- [ ] 2.2 Verify that `grep -rn "serve.sh" docs/self-host` prints nothing.

## 3. Specs

- [ ] 3.1 Compare each delta in `specs/` with the code that the context in `design.md` names. Correct a delta that no longer fits, and run `openspec validate align-specs-with-code --strict`.

## 4. Acceptance

- [ ] 4.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
