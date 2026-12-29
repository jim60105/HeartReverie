# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/tighten-plugin-loading/design.md
}
```

## 1. Regression tests

- [ ] 1.1 Apply the patch `tests`. Verify that `bun run test:backend` fails in exactly three tests: "PluginManager" (step "applies the flags of each entry to that entry only"), "settings follow the manifest that is loaded, not one that it replaces" (three steps) and "the plugin system creates directories with mode 0o775". The type check can fail until 2.1.
- [ ] 1.2 Verify that `cd reader-src && bun --bun x --no-install vitest run usePlugins.test` fails only in "skips a numbered back-reference in displayStripTags with a warning".

## 2. Server, reader and documentation

- [ ] 2.1 Apply the patch `code`. Verify that the commands of 1.1 and 1.2 pass.
- [ ] 2.2 Verify that `grep -rn "schemaVersionWarned\|#settingsAudit" writer` and `grep -rni "t-task" .agents docs` print nothing.

## 3. Acceptance

- [ ] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:frontend` and `bun run build:reader` pass.
