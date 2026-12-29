# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/show-template-errors-in-chat/design.md
}
```

## 1. Regression tests

- [ ] 1.1 Apply the patch `tests`. Verify that `cd reader-src && bun --bun x --no-install vitest run ChatInput.test VentoErrorCard useChatApi-coverage` fails in exactly 11 tests: "shows why the template did not render below the generic message" of `ChatInput`, "lists the rejected expressions as text" of `VentoErrorCard`, and nine tests below "template errors" of `useChatApi`.

## 2. Reader

- [ ] 2.1 Apply the patch `code`. Verify that the command of 1.1 passes.

## 3. Acceptance

- [ ] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass.
