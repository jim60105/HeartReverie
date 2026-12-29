# Proposal

## Why

The preview in the prompt editor shows the saved template, not the text in the editor. A user who edits, opens the preview and sees the old text cannot check an edit without saving it. The specs `prompt-preview` and `prompt-editor` already demand the text of the editor and the message from the chat input; the page passes neither.

## What Changes

- The preview renders the current text of the editor, in cards mode and in raw-text mode, without saving it. The server checks it like every template override.
- It uses the text of the chat input for the current story as the message, or `(preview)` when that is empty.
- A button in the preview renders again after further edits.
- An empty template shows a message, because the server would render the default template for it.
- When the server refuses a tag, the preview names it.
- A late answer to an older request no longer replaces a newer result.

The new texts of the user interface and of `docs/` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `prompt-preview`: content of the request, update after edits, empty template, order of answers.
- `prompt-editor`: the preview covers unsaved edits and saves nothing.

## Impact

`reader-src/src/components/PromptEditorPage.vue`, `PromptPreview.vue`, two test files and one section of `docs/author/prompt-template.md`. The API does not change.

## Batch:

- depends-on: none

`limit-template-filters` edits other sections of `docs/author/prompt-template.md`. The changelog entries are part of `correct-error-and-passphrase-docs`.
