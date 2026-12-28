# Tasks

Follow the code in `design.md`. Run commands from the repository root after `bun install --frozen-lockfile`. `$T` is a new, empty directory outside the repository. Commit each group with a Conventional Commit message (`git commit -s`), including its ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and never run `scripts/podman-build-run.sh`.

## 1. Pages

- [ ] 1.1 Add the two tests to `PluginSettingsPage.test.ts` and see both fail. Then change `PluginSettingsPage.vue`. Verify with `bun run test:frontend src/components/__tests__/PluginSettingsPage.test.ts`.
- [ ] 1.2 Add the test to `TemplateEditorPage.test.ts` and see it fail. Then change `TemplateEditorPage.vue`. Verify with `bun run test:frontend src/components/__tests__/TemplateEditorPage.test.ts`.

## 2. Acceptance

- [ ] 2.1 `bun run typecheck && bun run build:reader && bun run test:coverage && bun run fmt:check && bun run lint` passes.
- [ ] 2.2 Check in a container and a real browser:
  1. `podman build -t f1-timers:latest .` and `mkdir -p "$T/pg"`.
  2. `podman run -d --name f1-timers --userns=keep-id:uid=1000,gid=1000 -p 127.0.0.1:18944:8080 -e PASSPHRASE=p -v "$T/pg:/app/playground:z" f1-timers:latest`
  3. With `export AGENT_BROWSER_SESSION=f1-timers`, open `http://127.0.0.1:18944/settings/plugins/context-compaction` in `agent-browser`, enter the passphrase `p`, and run `agent-browser eval "$(cat "$T/leave.js")"`. The result matches the expected one in `design.md`.
  4. `podman logs f1-timers` shows no `ERROR`. Close the browser session, then remove the container and the image.

## Workflow follow-up

- `repair-docs-and-skill-links` adds the changelog entry for this change.
