# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/fix-settings-pages/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Run `bun run test:frontend`. Verify that exactly three tests fail: "does not pass a new value of a write-only field to the plugins", "/settings/lore stays open" and "/tools/new-character stays open".

## 2. Code

- [x] 2.1 Apply the patches `code` and `docs`. Verify that `bun run test:frontend` has 0 failures, and that `git grep -n 插件 -- reader-src/src` prints nothing.
- [x] 2.2 In `CHANGELOG.md` below `## [Unreleased]`, find the entry "**BREAKING: `GET /api/plugins` masks write-only settings.**" in `### Changed` and add this sentence at its end:

  ```markdown
  `getSettings()` in the frontend returns `null` for such a field, too, even right after you have saved a new value.
  ```

- [x] 2.3 Add at the end of `### Fixed` below `## [Unreleased]`:

  ```markdown
  - **A settings page stays open when you load another story.** Loading a story from the header could throw you out of the settings or the tools and into a chapter.
  ```

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass. The lint command prints warnings that were there before; only its exit code counts.
