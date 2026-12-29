# Proposal

## Why

The template editor reports variables as unknown although the template is correct: a `lore_*` variable whose tag the current story does not use, a name that the template tests with `if`, a loop variable after `{{- for`, and a name inside a comment that contains another tag. The author cannot resolve these warnings. The hint of the prompt preview, `writer/lib/misspelled-variables.ts`, already handles these cases.

In the other direction, the catalog offers `chapter_number` for every template, although the server sets it only for fragments of plugins. In `system.md` it renders as empty text without a warning.

## What Changes

- The lint reads the tested names, the loop variables and the comments with the functions of `misspelled-variables.ts`.
- A `lore_*` variable is reported only if its name nearly matches an existing one.
- The catalog contains `chapter_number` only for the kind `plugin-fragment`.

The new sentences in `docs/author/prompt-template.md` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `template-editor`: which variables the lint reports, and the catalog.
- `vento-prompt-template`: `chapter_number` in the catalog.
- `lore-editor-ui`: unknown lore variables in the editor of a passage.

## Impact

`writer/lib/misspelled-variables.ts`, `template-lint-check.ts`, `template-lint-catalog.ts`, one line of the documentation and one test file. The shape of the responses does not change.

## Batch:

- depends-on: none

`remove-unused-template-code` edits `writer/lib/errors.ts`, from which `misspelled-variables.ts` imports `levenshtein`; that function stays. The changelog entry is part of `pass-only-container-paths`.
