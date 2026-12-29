# Proposal

## Why

`validateTemplate()` promises an allow-list for prompt templates, but it accepts every name after `|>`. The Vento engine looks up an unknown filter as a global function or as a method of the value, so the check is wider than its documentation says. A misspelt filter also passes the check and fails only while the prompt is rendered.

## What Changes

- **BREAKING**: a template may use only a fixed list of filters: the three that Vento registers (`empty`, `escape`, `unescape`) and five string methods (`trim`, `trimStart`, `trimEnd`, `toUpperCase`, `toLowerCase`). The error names the refused filter and the allowed ones.
- `{{ # text }}`, with a space before the `#`, no longer counts as a comment. Vento compiles it.
- One constant holds the list. The check, the catalog of the template lint and the completion in the code editor use it, and `check:vento-helpers` compares the copy of the reader. The lint therefore no longer reports `trim` as an unknown variable.
- The documentation names the filters.

The shipped `system.md` and the fragments of all plugins in both repositories contain no filter, so they keep working.

The new texts of the user interface and of `docs/` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vento-prompt-template`: allowed pipe filters; comment tags.
- `lore-vento-rendering`: the corpus uses allowed filters.
- `vento-error-handling`: a refused filter is a tag outside the allow-list.
- `template-editor`: the drift check covers the allowed filters.
- `backend-tests`: tests of `validateTemplate()`.

## Impact

`writer/lib/vento-helpers.ts`, `template.ts`, `template-lint-catalog.ts`, a comment in `template-lint-check.ts`, `reader-src/src/lib/template.ts`, `cm-vento-complete.ts`, `scripts/check-vento-helpers.ts`, three test files, two pages of the documentation and one line of `AGENTS.md`.

A saved custom template with another filter fails with HTTP 422 until it is corrected. A stored lore passage with one goes into the prompt as plain text, as the render-time check of lore already does for every refused tag. A plugin whose fragment uses one does not load.

## Batch:

- depends-on: none

`preview-unsaved-template` edits another section of `docs/author/prompt-template.md`, and `limit-public-theme-routes` and `restore-chapter-after-failed-resend` edit other lines of `AGENTS.md`. The changelog entries are part of `correct-error-and-passphrase-docs`.
