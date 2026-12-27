# Tasks

Follow `design.md`. Run commands from the core repository root.

## 1. Documentation

- [x] 1.1 Update `docs/self-host/`, `docs/getting-started/` and `docs/author/`. `README.md` needs no change. Verify by running every changed command block from a clean clone in a temporary directory.
- [x] 1.2 Update `docs/plugin-dev/` with the migration section, `docs/contributing/`, and the skill files. Verify by writing the plugin from the section's example into a temporary `PLUGIN_DIR` and starting the server; the log lists it as loaded, and its hook runs after a chat against a mock LLM. Repeat the start in the container.
- [x] 1.3 Update `AGENTS.md`: runtime, commands, project tree (`writer/runtime/`, `tests/_support/`), container description, and code conventions for `node:` imports. Verify that every path it names exists.

## 2. Acceptance

- [x] 2.1 `git grep -niE '\bdeno\b' -- '*.md' docs .agents ':!openspec' ':!CHANGELOG.md'` lists only references to the Deno formatter and linter (commands, prerequisites, configuration, suppression comments), statements that the `Deno` global does not exist, and the plugin migration section with the link to it.
- [ ] 2.2 Complete the agent review described under "Review" in `design.md` and record the result in the commit body. This is not a human review.

## Workflow follow-up

- Before the push, the maintainer reads the changed pages, above all the Chinese wording and the plugin migration section. No human has reviewed them until then.
- After both repositories are done, release the batch as 0.15.0 with the `bump-version` workflow. The release is a separate maintainer action.
