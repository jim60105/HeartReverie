# Tasks

Start after the five changes named under "Batch" in `proposal.md` are merged. Use the texts in `design.md`. Run commands from the repository root. Commit each group with a Conventional Commit message (`git commit -s`), including its ticked boxes. Never read or write `playground/` or `.env` of the original checkout.

## 1. Links

- [x] 1.1 Correct the links and headings of the skill and the comment in `writer/routes/templates-path.ts`. Verify that `git grep -n 'docs/plugin-system\|docs/prompt-template' -- .agents writer` prints nothing, that `test -f` succeeds for each new target resolved from the directory of its file, and that `grep -n '^## Security' .agents/skills/heartreverie-create-plugin/references/*.md` prints one heading per file.
- [x] 1.2 Correct `docs/contributing/openspec.md`. Verify that `git grep -n 'openspec/AGENTS\|openspec-agents' -- docs` prints nothing and that `.github/skills` and `openspec/config.yaml` exist.

## 2. Statements

- [x] 2.1 Correct the default in `AGENTS.md`. Verify that `grep -c 'defaults to `"xhigh"`' AGENTS.md` prints `0` and that `writer/lib/config.ts` still uses `effortEnv("LLM_REASONING_EFFORT", "medium")`.
- [x] 2.2 Correct the tree and the sentence below it in `docs/plugin-dev/overview.md`. Verify that each file in the tree exists under `plugins/` and that `ls plugins/*/plugin.json | wc -l` prints `8`.
- [x] 2.3 Replace 映像 and 鏡像. Verify that `git grep -nP '映像(?!檔)|鏡像' -- docs README.md` prints nothing.
- [x] 2.4 Correct the texts about `--userns`. Verify that `git grep -nE '請移除|drop --userns' -- docs README.md AGENTS.md` prints nothing and that `git grep -lF -e '--user "$(id -u):0"' -- docs README.md AGENTS.md` lists five files.
- [x] 2.5 Add the sections "Fixed" and "Security" to `CHANGELOG.md`. Compare each entry with the merged change it describes, and verify that `git diff CHANGELOG.md` only adds lines.

## 3. Acceptance

- [x] 3.1 `bun install --frozen-lockfile && bun run typecheck && bun run fmt:check && bun run lint` passes.
- [x] 3.2 Check the new option with a directory that the container user does not own: `podman build -t f1-docs:latest .`, `mkdir -m 755 "$T/pg"` in an empty directory `$T` outside the repository, then `podman run -d --name f1-docs --user 0:0 -p 127.0.0.1:18947:8080 -e PASSPHRASE=p -v "$T/pg:/app/playground:z" f1-docs:latest`. In rootless Podman your own user is UID 0 of the container, so `0:0` stands for `"$(id -u):0"`. `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18947/` prints `200`. Run `podman rm -f f1-docs`. The same command without `--user 0:0` ends with `EACCES` in `podman logs f1-docs`. Remove the containers, the image and `$T`.
- [x] 3.3 Serve the pages with `python3 -m http.server 18946 --bind 127.0.0.1 --directory docs` and open `http://127.0.0.1:18946/#/plugin-dev/overview` and `http://127.0.0.1:18946/#/contributing/openspec` in a browser; docsify is loaded from the network. Both trees are shown as code blocks and the new link opens the skills directory on GitHub. Stop the server.

## Workflow follow-up

- Before the push, the maintainer reads the Chinese wording and the changelog named under "Review" in `design.md`.
