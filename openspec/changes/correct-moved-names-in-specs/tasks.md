# Tasks

Run commands from the repository root. Edit nothing between `## Requirements` and the next `## ` heading of a main spec. Commit with a Conventional Commit message (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout.

## 1. Text outside requirements

- [x] 1.1 Replace the line under "Implementation Notes" in `openspec/specs/lore-editor-ui/spec.md` as `design.md` states. Verify that `git diff -U0 -- openspec/specs` shows one hunk with one line removed and one line added.

## 2. Acceptance

- [x] 2.1 Archive this change on trial in a scratch clone outside the repository that contains the edit of 1.1: `openspec archive correct-moved-names-in-specs --yes`, then `openspec validate --all --strict` passes there.
- [x] 2.2 In that clone, this command prints nothing:

  ```bash
  git grep -nE 'docs/(deployment|plugin-system|prompt-template)/|plugin-loader\.js|server\.js|state-patches|plugin_prompts|threshold-lord|`reader/`|src/views/|styles/plugins/|components/TemplateEditor\.vue|"effort": "xhigh"' -- openspec/specs ':!openspec/specs/docs-site' ':!openspec/specs/containerization' ':!openspec/specs/gitignore-config'
  ```

  Delete the clone.

## Workflow follow-up

- The archive applies the eleven delta specs.
- After `repair-docs-and-skill-links` is archived too, the `git grep` command in the `docs-site` scenario "grep 無殘留的舊路徑引用" prints nothing. Add `':!openspec/changes/'` to it while changes of this batch are still open.
