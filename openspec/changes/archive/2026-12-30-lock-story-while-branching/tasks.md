# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/lock-story-while-branching/design.md
}
```

## 1. Regression test

- [x] 1.1 Apply the patch `tests`. Run `bun test --no-env-file --isolate tests/writer/routes/branch_test.ts`. Verify that exactly two steps fail: "a generation in the source story refuses the branch" and "the copy holds the generation lock of the source story".

## 2. Code

- [x] 2.1 Apply the patch `code`. Verify that `bun test --no-env-file --isolate tests/writer/routes/branch_test.ts tests/writer/routes/branch_coverage_test.ts` has 0 failures.
- [x] 2.2 Add to `CHANGELOG.md`, at the end of `### Fixed` below `## [Unreleased]`:

  ```markdown
  - **A branch no longer contains a half-written chapter.** While a story is being generated, "從此分支" is refused with a message, like editing. While the copy runs, that story refuses new generations, changes to its chapters and a second branch.
  ```

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
