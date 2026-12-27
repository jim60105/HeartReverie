# Tasks

Follow `design.md`. Run commands from the core repository root.

## 1. Documentation

- [ ] 1.1 Update `README.md`, `docs/self-host/` and `docs/author/`. Verify by running every changed command block from a clean clone in a temporary directory.
- [ ] 1.2 Update `docs/plugin-dev/` with the migration section, `docs/contributing/`, and the skill files. Verify by writing the plugin from the section's example into a temporary `PLUGIN_DIR` and starting the server; the log lists it as loaded.
- [ ] 1.3 Update `AGENTS.md`: runtime, commands, project tree (`writer/runtime/`, `tests/_support/`), container description, and code conventions for `node:` imports. Verify that every path it names exists.

## 2. Acceptance

- [ ] 2.1 `git grep -niE '\bdeno\b' -- '*.md' docs .agents ':!openspec' ':!CHANGELOG.md'` lists only the formatter and linter commands, and the sentences in the plugin migration section that say the `Deno` global is gone.
- [ ] 2.2 Complete the human review described in `design.md` and record the reviewer's result in the pull request or commit body.

## Workflow follow-up

- After both repositories are done, release the batch as 0.15.0 with the `bump-version` workflow. The release is a separate maintainer action.
