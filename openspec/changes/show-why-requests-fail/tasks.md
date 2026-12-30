# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/show-why-requests-fail/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Run `bun run test:frontend`. Verify that 11 tests fail: six about "the detail of", two in `useChatApi-continue.test.ts`, "keeps the edits when the server refuses the save or the reset", "shows why a save failed until the next save" and "shows why a reset failed, and the message can be closed".

## 2. Code

- [x] 2.1 Apply the patch `code`. Verify that `bun run test:frontend` has 0 failures.
- [x] 2.2 Add to `CHANGELOG.md`, at the end of `### Fixed` below `## [Unreleased]`:

  ```markdown
  - **Failed requests say why.** When sending, resending or continuing fails, the reason from the server follows the message, for example that the content filter of the provider cut off the answer.
  - **The prompt editor no longer hides a failed save.** It shows the reason and the refused expressions, and your edits stay. When restoring the default template fails, it says so as well and no longer drops your edits.
  ```

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass. The lint command prints warnings that were there before; only its exit code counts.
