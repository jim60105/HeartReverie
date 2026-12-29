# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/quiet-template-lint/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate ./tests/writer/lib/template-lint-branches_test.ts` fails in exactly two tests: "buildVariableCatalog: chapter_number exists only in a plugin fragment" and "checkUnknownVariables: names that may be absent are not reported".

## 2. Lint

- [x] 2.1 Apply the patch `code`. Verify that the command of 1.1 passes and that `bun test --no-env-file --isolate ./tests/writer/lib/misspelled-variables_test.ts` passes without a change to that test.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
