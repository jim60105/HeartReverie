# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/report-settings-load-failures/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Verify that `cd reader-src && bun --bun x --no-install vitest run PluginSettingsPage.test dynamic-widgets widget-registry` fails in exactly six tests: the two "reports a reset when the server …", the two "shows no form when the server …" and the two below "a saved value that is not among the fetched options".

## 2. Reader and documentation

- [x] 2.1 Apply the patch `code`. Verify that the command of 1.1 passes.
- [x] 2.2 Verify that each JSON example with `x-options-url` in `docs/plugin-dev/settings.md` and in `.agents/skills/heartreverie-create-plugin/` has the keyword inside `items` when the field is an array.
- [x] 2.3 Make the additions that `design.md` lists under "Additions to the patches", with a test for each of the first two.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:frontend` and `bun run build:reader` pass.
