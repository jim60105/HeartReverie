# Proposal

## Why

Vento renders a variable that does not exist as empty text. An author who writes `{{ user_inptu }}` gets a prompt without the user's message and no hint. The editor marks unknown variables, but not in raw-text mode, not in the preview, and not for a file that was edited elsewhere.

The specs describe the opposite: an error for a missing variable. They also describe the response of the prompt preview in two contradictory ways, and neither is right.

## What Changes

- The prompt preview names variables that do not exist and nearly match an existing one, with the name that was probably meant. The server logs the same as a warning when it renders a prompt. The prompt does not change and no request is blocked.
- A variable without a similar name causes no hint, because its plugin may just not be installed. Neither does a variable that the template tests with `if`.
- The response of `POST /api/stories/:series/:name/preview-prompt` gets the list `misspelledVariables`. The always empty `errors` and the placeholder `variables.scenario` go; nothing reads them.
- `PUT /api/templates` accepts a `PROMPT_FILE` whose name contains a backslash. It answered 400, although `PUT /api/template` could save the same file.
- One spec, `prompt-preview`, describes the preview. `vento-error-handling` describes the errors that exist.
- The documentation lists every case in which a template is not saved, and describes the hint.
- The page about the lore codex puts character passages into `_lore/character/` instead of `_lore/characters/`, and says why. The shipped `system.md` reads `lore_character`, so a reader who followed the page lost these passages in the default prompt.

The texts in `docs/author/prompt-template.md` and the sentence about `lore_character` in `docs/author/lore-codex.md` (Traditional Chinese) and the hint in the preview are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `prompt-preview`: response, hint for misspelt variables, display.
- `writer-backend`: the second description of the preview endpoint is removed.
- `vento-error-handling`: the errors and fields that exist.
- `vento-prompt-template`: suggestions of `buildVentoError()`.
- `template-editor`: backslash in the name of the prompt file, and the names of rotated backups.

## Impact

A new module `writer/lib/misspelled-variables.ts`; changes in the template engine, the preview route, the path helper of the templates routes, `PromptPreview.vue` and the types on both sides; two pages of the documentation.

## Batch:

- depends-on: none

No file overlaps with another change of the batch. `correct-stale-specs` changes other requirements of `writer-backend` and `vento-prompt-template`; its text for `RenderResult` in `typescript-type-system` allows the new field. `ship-only-runtime-files` adds the changelog entry.
