# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/honor-strip-tag-flags/design.md
}
```

## 1. Regression tests

- [ ] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate ./tests/writer/lib/plugin-manager_test.ts` and, in `reader-src/`, `bun --bun x --no-install vitest run src/composables/__tests__/usePlugins.test.ts` fail only in the tests that the patch adds or changes.

## 2. Code

- [ ] 2.1 Apply the patch `code`. Verify that both commands of 1.1 pass.

## 3. Documentation

- [ ] 3.1 Apply the patch `documentation`. Verify that `grep -c frontendImports .agents/skills/heartreverie-create-plugin/references/hook-api.md` prints `3` and that the texts agree with "The contract" in `design.md`.

## 4. Acceptance

- [ ] 4.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass.
- [ ] 4.2 `grep -rhE '"(prompt|display)StripTags"' -A6 plugins/*/plugin.json | grep '"/'` prints nothing: no built-in plugin declares a regular expression.

## Workflow follow-up

- `ship-only-runtime-files` adds the changelog entry.
- Plugins outside this repository that need the old behaviour change `/g` to `/gi`.
