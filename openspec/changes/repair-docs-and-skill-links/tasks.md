# Tasks

Start after the three changes named under "Batch" in `proposal.md` are merged. Use the texts in `design.md`. Run commands from the repository root. Commit each group with a Conventional Commit message (`git commit -s`), including its ticked boxes. Never read or write `playground/` or `.env` of the original checkout.

## 1. Links

- [ ] 1.1 Correct the links and headings of the skill and the comment in `writer/routes/templates-path.ts`. Verify that `git grep -n 'docs/plugin-system\|docs/prompt-template' -- .agents writer` prints nothing, that `test -f` succeeds for each new target resolved from the directory of its file, and that `grep -n '^## Security' .agents/skills/heartreverie-create-plugin/references/*.md` prints one heading per file.
- [ ] 1.2 Correct `docs/contributing/openspec.md`. Verify that `git grep -n 'openspec/AGENTS\|openspec-agents' -- docs` prints nothing and that `.github/skills` and `openspec/config.yaml` exist.

## 2. Statements

- [ ] 2.1 Correct the default in `AGENTS.md`. Verify that `grep -c 'defaults to `"xhigh"`' AGENTS.md` prints `0` and that `writer/lib/config.ts` still uses `effortEnv("LLM_REASONING_EFFORT", "medium")`.
- [ ] 2.2 Correct the tree and the sentence below it in `docs/plugin-dev/overview.md`. Verify that each file in the tree exists under `plugins/` and that `ls plugins/*/plugin.json | wc -l` prints `8`.
- [ ] 2.3 Replace 映像. Verify that `git grep -nP '映像(?!檔)' -- docs README.md` prints nothing.
- [ ] 2.4 Add the "Fixed" section to `CHANGELOG.md`. Compare each entry with the merged change it describes, and verify that `git diff CHANGELOG.md` only adds lines.

## 3. Acceptance

- [ ] 3.1 `bun install --frozen-lockfile && bun run typecheck && bun run fmt:check && bun run lint` passes.
- [ ] 3.2 Serve the pages with `python3 -m http.server 18946 --bind 127.0.0.1 --directory docs` and open `http://127.0.0.1:18946/#/plugin-dev/overview` and `http://127.0.0.1:18946/#/contributing/openspec` in a browser; docsify is loaded from the network. Both trees are shown as code blocks and the new link opens the skills directory on GitHub. Stop the server.

## Workflow follow-up

- Before the push, the maintainer reads the Chinese wording and the changelog named under "Review" in `design.md`.
