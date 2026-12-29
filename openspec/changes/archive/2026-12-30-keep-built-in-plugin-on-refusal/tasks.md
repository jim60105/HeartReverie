# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/keep-built-in-plugin-on-refusal/design.md
}
```

## 1. Regression test

- [x] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate tests/writer/lib/plugin-manager_refusal_test.ts` fails, because no plugin named `same` is loaded.

## 2. Code and documentation

- [x] 2.1 Apply the patch `code`. Verify that the command of 1.1 passes, and that `bun test --no-env-file --isolate tests/writer/lib tests/plugins` has 0 failures.
- [x] 2.2 Apply the patch `docs`. Verify that `grep -rn "validatePluginFragments" writer tests docs AGENTS.md` prints nothing.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
