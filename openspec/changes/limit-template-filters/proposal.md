# Proposal

## Why

`validateTemplate()` promises an allow-list for prompt templates. This change completes the list: a template uses only documented filters, and it reads only its own data. A misspelt filter or an unusable name is reported when the template is checked, instead of failing or printing nothing while the prompt is rendered.

The check is also the condition for every use of a template. This change applies it to the template lint as well.

## What Changes

- **BREAKING**: a template may use only a fixed list of filters: the three that Vento registers (`empty`, `escape`, `unescape`) and five string methods (`trim`, `trimStart`, `trimEnd`, `toUpperCase`, `toLowerCase`). The error names the refused filter and the allowed ones.
- **BREAKING**: a template may use only names that can be variables. Reserved words, the names of globals such as `process`, the names on `Object.prototype`, the data variable `it` and the block tag `echo` are refused in every place for a name, also as a loop variable. The error names the refused name. `{{ if true }}`, `{{ if false }}`, `{{ break }}` and `{{ continue }}` stay allowed.
- A loop does not call a function that the template data contains. It produces no output.
- `{{ # text }}`, with a space before the `#`, no longer counts as a comment, and `{{ - name }}`, with a space before the `-`, no longer counts as a trim marker. The check now reads both as Vento does. `{{- name -}}` stays allowed.
- One constant holds the list. The check, the catalog of the template lint and the completion in the code editor use it, and `check:vento-helpers` compares the copy of the reader. The lint therefore no longer reports `trim` as an unknown variable.
- The template lint compiles only sources that pass the check. For a refused source it reports every refused tag, and the other diagnostics appear once these are corrected. The error for a refused role names the allowed ones.
- The general hint about named variables no longer follows an error that already states what is not allowed, and the code editor no longer shows it twice.
- The documentation names the filters and the rules about names.

The shipped `system.md`, the prompt files and the fragments of all plugins in both repositories contain no filter and no refused name, and no variable of the server or of these plugins has such a name. They keep working.

The new texts of the user interface and of `docs/` (Traditional Chinese) need a human review; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vento-prompt-template`: allowed pipe filters; names in tags; loops over functions; comment tags; trim markers; the lint compiles only sources that pass the check.
- `lore-vento-rendering`: the corpus uses allowed filters.
- `vento-error-handling`: a refused filter or name is a tag outside the allow-list.
- `vento-message-tag`: names that can be a role; roles that the check refuses.
- `template-editor`: the drift check covers the allowed filters; the lint compiles only sources that pass the check; the hint.
- `backend-tests`: tests of `validateTemplate()`.

## Impact

`writer/lib/vento-helpers.ts`, `template.ts`, `template-lint.ts`, `template-preview.ts`, `template-lint-catalog.ts`, a comment in `template-lint-check.ts`, `reader-src/src/lib/template.ts`, `cm-vento.ts`, `cm-vento-complete.ts`, `scripts/check-vento-helpers.ts`, six test files, five pages of the documentation and one line of `AGENTS.md`.

A saved custom template with another filter or a refused name fails with HTTP 422 until it is corrected. A stored lore passage with one goes into the prompt as plain text, as the render-time check of lore already does for every refused tag. A plugin whose fragment uses one does not load. A plugin that declares a variable with a refused name still loads, but no template can use this variable.

## Batch:

- depends-on: none

`preview-unsaved-template` edits another section of `docs/author/prompt-template.md`, `keep-built-in-plugin-on-refusal` edits other lines of `docs/plugin-dev/prompt-fragments.md` and `docs/plugin-dev/discovery-and-loading.md`, and `limit-public-theme-routes` and `restore-chapter-after-failed-resend` edit other lines of `AGENTS.md`. The changelog entries are part of `correct-error-and-passphrase-docs`.
