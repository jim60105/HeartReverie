# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/remove-unused-template-code/design.md
}
```

## 1. Tests

- [x] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate ./tests/writer/routes/plugin_actions_test.ts` fails only in the step "extraVariables may use the name of a variable that no core code sets". The other edits remove tests of code that 2.1 removes; the type check fails until then.

## 2. Code and documentation

- [x] 2.1 Apply the patch `code`. Verify that the command of 1.1 passes.
- [x] 2.2 Verify that each of these commands prints nothing: `grep -rnE "assertNoEmptyMessages|multi-message:empty|findClosestMatch" writer reader-src/src tests`, `grep -n "previewTemplate" reader-src/src/composables/usePromptEditor.ts` and `grep -rn "status_data" writer/routes .agents`.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass.
