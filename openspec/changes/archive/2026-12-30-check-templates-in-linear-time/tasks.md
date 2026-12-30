# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/check-templates-in-linear-time/design.md
}
```

## 1. Code

- [x] 1.1 Apply the patches `code` and `tests` together, because the test imports the new function. Verify that `bun test --no-env-file --isolate tests/writer/lib/template_tags_test.ts tests/writer/lib/template_test.ts` has 0 failures.
- [x] 1.2 Check that the comparison works: in `templateTags()`, change `index + 2` in the second `indexOf()` to `position`, run `bun test --no-env-file --isolate tests/writer/lib/template_tags_test.ts`, and verify that "templateTags() finds the same tags as the pattern" fails. Undo the edit.
- [x] 1.3 Add to `CHANGELOG.md`, at the end of `### Fixed` below `## [Unreleased]`:

  ```markdown
  - **A template with many unclosed tags no longer blocks the server.** Checking a long text with thousands of `{{` and no `}}` took seconds, and nothing else was answered meanwhile. The check now needs a few milliseconds and accepts and refuses the same templates as before.
  ```

## 2. Acceptance

- [x] 2.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
