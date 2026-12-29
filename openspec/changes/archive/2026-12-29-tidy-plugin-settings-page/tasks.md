# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/tidy-plugin-settings-page/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. In `reader-src/`, verify that `bun --bun x --no-install vitest run src/components/__tests__/PluginSettingsPage.test.ts src/components/__tests__/widgets/dynamic-widgets.test.ts src/styles/__tests__/theme-properties.test.ts` fails in the added tests about failed saves, the reset, the repeated fetch of options and the custom properties, and that all other tests pass.

## 2. Code

- [x] 2.1 Apply the patch `reader`. Verify that the command of 1.1 passes.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:frontend` and `bun run build:reader` pass.
- [x] 3.2 Look at the page in a browser. Start the server with an empty directory `$T/pg` outside the repository: `PLAYGROUND_DIR="$T/pg" PASSPHRASE=p PORT=18963 bun --no-env-file writer/server.ts & SERVER=$!`. With `agent-browser` (its own headless Chromium), open `http://127.0.0.1:18963/settings/plugins/dialogue-colorize`, enter the passphrase `p`, and change a field. Run `kill "$SERVER"`, then click the save button. An error notification with "對話著色" appears, and the form still shows the changed value. Run `agent-browser close`.

## Workflow follow-up

- `ship-only-runtime-files` adds the changelog entry.
