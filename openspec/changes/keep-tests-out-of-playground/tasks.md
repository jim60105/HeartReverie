# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/keep-tests-out-of-playground/design.md
}
```

Run the backend suite only in your worktree. Its `playground/` holds nothing but the tracked `.gitignore` files.

## 1. Guard

- [ ] 1.1 Apply the patch `guard`. Verify that `bun test --no-env-file --isolate tests/writer/lib/playground-guard_test.ts` passes 3 tests, and that `bun run test:backend` fails in exactly one test, "config.ts – defaults when no env vars set".

## 2. Tests

- [ ] 2.1 Apply the patch `tests`. Run `git clean -fdxq playground` in the worktree, then `bun run test:backend`. Verify 0 failures, and that `git status --short --ignored playground` prints nothing.

## 3. Documentation

- [ ] 3.1 Apply the patch `docs`.

## 4. Acceptance

- [ ] 4.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
