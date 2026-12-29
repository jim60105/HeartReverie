# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/protect-plugin-settings/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate tests/writer/routes/plugin-settings-file_test.ts` fails, and that `cd reader-src && bun --bun x --no-install vitest run PluginSettingsPage.test usePlugins.test` fails in exactly seven tests: "reports the plugins whose saved settings cannot be read", the two "… cannot read the settings file …", "offers to set an unreadable settings file aside, and then shows the defaults", "keeps the page when the settings file cannot be set aside", "names a new failure instead of the unreadable file it has set aside" and "keeps the edits when the server refuses to overwrite an unreadable file".

## 2. Code and documentation

- [x] 2.1 Apply the patch `code`. Verify that both commands of 1.1 pass.
- [x] 2.2 Verify that `grep -rn "getPluginSettings(" writer/routes` prints two lines, one in the handler of `/api/plugins/action-buttons` and one in `plugin-actions-preflight.ts`. Both only decide with the settings and send none of them.
- [x] 2.3 Apply the patch `docs`. Verify that `docs/plugin-dev/settings.md`, `docs/reference/api.md` and `.agents/skills/heartreverie-create-plugin/references/manifest-schema.md` each name `set-aside`.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass.
